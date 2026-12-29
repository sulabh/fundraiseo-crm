// The phone buzzes for an urgent message. The words are locked for that one phone (RFC 8291), so Google or Apple in the middle cannot read them.
import type { FastifyInstance } from 'fastify';
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';
import { z } from 'zod';
import { HOUR, MINUTE } from '../shared/door.ts';
import { indiaDay, indiaTime } from '../shared/days.ts';
import { at, keep, setting, Stop, type House } from './house.ts';
import * as L from './locks.ts';
import { me } from './inside.ts';

const b64 = (b: Buffer | ArrayBuffer) => Buffer.from(b as Buffer).toString('base64url'), un = (s: string) => Buffer.from(s, 'base64url');
export function lockForPhone(text: string, theirKey: string, theirSecret: string, mine = createECDH('prime256v1'), salt = randomBytes(16)): Buffer {
  if (!(mine as any).ready) { try { mine.getPublicKey(); } catch { mine.generateKeys(); } }
  const pub = mine.getPublicKey(), them = un(theirKey), secret = mine.computeSecret(them), h = (ikm: Buffer, s: Buffer, info: Buffer, n: number) => Buffer.from(hkdfSync('sha256', ikm, s, info, n));
  const ikm = h(secret, un(theirSecret), Buffer.concat([Buffer.from('WebPush: info\0'), them, pub]), 32), key = h(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), nonce = h(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const c = createCipheriv('aes-128-gcm', key, nonce), body = Buffer.concat([c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]), size = Buffer.alloc(5); size.writeUInt32BE(4096); size[4] = pub.length;
  return Buffer.concat([salt, size, pub, body]);
}
/** The app's own key pair for this. Made one time, kept locked. */
async function ours(h: House) {
  let k = await setting<string>(h.db.q, 'buzz_key', ''); if (!k) { const e = createECDH('prime256v1'); e.generateKeys(); k = L.lock(JSON.stringify({ pub: b64(e.getPublicKey()), d: b64(Buffer.concat([Buffer.alloc(32), e.getPrivateKey()]).subarray(-32)) }), h.key); await keep(h, h.db.q, 'buzz_key', k); }
  return JSON.parse(L.unlock(k, h.key)) as { pub: string; d: string };
}
export function ticket(k: { pub: string; d: string }, origin: string, contact: string, now: number) { // tells the push service who is sending
  const p = un(k.pub), key = createPrivateKey({ key: { kty: 'EC', crv: 'P-256', x: b64(p.subarray(1, 33)), y: b64(p.subarray(33)), d: k.d }, format: 'jwk' }), j = (o: object) => b64(Buffer.from(JSON.stringify(o))), head = `${j({ typ: 'JWT', alg: 'ES256' })}.${j({ aud: origin, exp: Math.floor((now + 12 * HOUR) / 1000), sub: contact })}`;
  return `vapid t=${head}.${b64(sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' }))}, k=${k.pub}`;
}
const OK_HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)$/; // only the real push services: nobody can make our server call another address
export const goodAddress = (s: string) => { try { const u = new URL(s); return u.protocol === 'https:' && !u.port && OK_HOSTS.test(u.hostname); } catch { return false; } };

export function buzz(app: FastifyInstance, h: House) {
  app.get('/api/buzz', async (req) => { me(req); return { key: h.local ? null : (await ours(h)).pub }; }); // the practice app sends nothing out, so no buzz there
  app.post('/api/buzz', { config: { rateLimit: { max: 20, timeWindow: 10 * MINUTE } } }, async (req) => {
    const p = me(req), f = z.object({ endpoint: z.string().max(1000), keys: z.object({ p256dh: z.string().regex(/^[\w-]{87}=?$/), auth: z.string().regex(/^[\w-]{22}=*$/) }) }).parse(req.body); if (h.practice || !goodAddress(f.endpoint)) throw new Stop(400, 'This phone cannot buzz.');
    await h.db.q('insert into buzz (endpoint, person_id, their_key, their_secret, created_at) values ($1,$2,$3,$4,$5) on conflict (endpoint) do update set person_id = excluded.person_id, their_key = excluded.their_key, their_secret = excluded.their_secret', [f.endpoint, p.id, f.keys.p256dh, f.keys.auth, at(h.now())]); return { ok: true };
  });
  app.post('/api/buzz/off', async (req) => { const p = me(req), f = z.object({ endpoint: z.string().max(1000) }).parse(req.body); await h.db.q('delete from buzz where endpoint = $1 and person_id = $2', [f.endpoint, p.id]); return { ok: true }; });
}
type Words = { title: string; body: string; page: string };
async function pushTo(h: House, k: { pub: string; d: string }, to: number | null, words: Words) {
  const q = h.db.q;
  for (const b of await q("select b.* from buzz b join people p on p.id = b.person_id where p.status = 'active' and ($1::bigint is null and 'admin' = any(p.jobs) or p.id = $1)", [to])) try {
    const r = await h.fetch(b.endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000), headers: { ttl: '3600', urgency: 'high', 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', authorization: ticket(k, new URL(b.endpoint).origin, h.address, h.now()) }, body: new Uint8Array(lockForPhone(JSON.stringify(words), b.their_key, b.their_secret)) });
    if (r.status === 404 || r.status === 410) await q('delete from buzz where endpoint = $1', [b.endpoint]); // this phone does not want it any more
  } catch (e) { console.error(at(h.now()), 'A phone did not buzz:', (e as Error).message); }
}
/** Every urgent message that is new goes to the phones of that person (or of all Admins), one time. */
export async function sendBuzz(h: House) {
  if (h.local) return; const q = h.db.q, list = await q('select id, to_person, title, body, page from messages where urgent and buzzed_at is null and done_at is null and created_at > $1 order by id limit 50', [at(h.now() - HOUR)]); if (!list.length) return; const k = await ours(h);
  for (const m of list) { await q('update messages set buzzed_at = $1 where id = $2', [at(h.now()), m.id]); await pushTo(h, k, m.to_person, { title: m.title, body: m.body, page: m.page ?? '' }); }
}
/** At 10 in the morning: who to call today. */
export async function morningBuzz(h: House) {
  const t = indiaDay(h.now()), clock = indiaTime(h.now()); if (h.local || clock < '10:00' || clock > '10:45' || (await setting(h.db.q, 'morning', '')) === t) return; await keep(h, h.db.q, 'morning', t); const k = await ours(h);
  for (const p of await h.db.q("select l.owner_id as id, count(*)::int as n, (array_agg(l.name order by l.next_on, l.id))[1] as first, (array_agg(l.id order by l.next_on, l.id))[1] as lead from leads l join people p on p.id = l.owner_id where l.status = 'open' and l.next_on <= $1::date and not p.away group by 1", [t])) await pushTo(h, k, p.id, p.n === 1 ? { title: `Time to call ${p.first}`, body: 'Due today', page: `lead/${p.lead}` } : { title: `${p.n} people to call today`, body: `${p.first} first`, page: 'today' });
}
