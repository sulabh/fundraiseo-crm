// "Continue with Google": Google says who you are, instead of the password. The 6 numbers from the phone are still asked.
import type { FastifyInstance } from 'fastify';
import type { Row } from './db.ts';
import { MINUTE } from '../shared/door.ts';
import { cleanEmail } from '../shared/door.ts';
import { note, Stop, type House } from './house.ts';
import * as L from './locks.ts';
import { comeIn, findPerson, knownComputer, lockedMs, startSession } from './door.ts';

export const googleOn = (h: House) => !h.local && !!h.env.GOOGLE_SIGNIN_ID && !!h.env.GOOGLE_SIGNIN_SECRET;
export function google(app: FastifyInstance, h: House) {
  const back = `${h.address}/connect/google`, name = '__Host-google', slow = { config: { rateLimit: { max: 30, timeWindow: 10 * MINUTE } } };
  app.post('/api/google', slow, async (_req, reply) => { if (!googleOn(h)) throw new Stop(409, 'Google sign-in is not set up yet. Use your email and password.'); const word = L.newToken(); reply.setCookie(name, word, { path: '/', httpOnly: true, secure: true, sameSite: 'lax', maxAge: 600 }); return { go: `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: h.env.GOOGLE_SIGNIN_ID!, redirect_uri: back, response_type: 'code', scope: 'openid email', state: L.fingerprint(word), nonce: L.fingerprint(word + 'n'), prompt: 'select_account' })}` }; });
  app.get('/connect/google', slow, async (req, reply) => {
    const p = req.query as Row, word = req.cookies[name]; reply.clearCookie(name, { path: '/', secure: true }); const no = (why: string) => reply.redirect(`/sign-in#google-${why}`); if (!googleOn(h) || !word || p.state !== L.fingerprint(word) || !p.code) return no('again');
    const r = await h.fetch('https://oauth2.googleapis.com/token', { method: 'POST', signal: AbortSignal.timeout(15_000), headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code: String(p.code), redirect_uri: back, client_id: h.env.GOOGLE_SIGNIN_ID!, client_secret: h.env.GOOGLE_SIGNIN_SECRET! }).toString() }); if (!r.ok) return no('again');
    let who: Row; try { who = JSON.parse(Buffer.from(String(((await r.json()) as Row).id_token).split('.')[1]!, 'base64url').toString('utf8')); } catch { return no('again'); } // it came straight from Google over https, so it is Google's word
    if (who.aud !== h.env.GOOGLE_SIGNIN_ID || !['https://accounts.google.com', 'accounts.google.com'].includes(who.iss) || who.nonce !== L.fingerprint(word + 'n') || who.exp * 1000 < h.now() || who.email_verified !== true) return no('again');
    const email = cleanEmail(String(who.email)), person = await findPerson(h.db.q, email); if (!person || person.status === 'stopped') { await note(h, h.db.q, req, { name: email }, 'Google sign-in, but not in the team', true); return no('unknown'); } if (!person.phone_key) return no('letter'); if (await lockedMs(h, email)) return no('locked');
    if (await knownComputer(h, req, person.id)) await h.db.tx((q) => comeIn(h, q, req, reply, person, 'Came in with Google')); else await startSession(h, h.db.q, req, reply, person.id, 'code'); return reply.redirect('/');
  });
}
