// The app signs in at Google as its own robot account, not as a person. For the sheet, and for the shared team calendar.
import { createSign } from 'node:crypto';
import type { Row } from './db.ts';
import type { House } from './house.ts';

const tokens = new Map<string, { key: string; until: number }>();
/** as: the shared calendar account that the robot may act for (set by the Google Workspace admin). */
export async function googleKey(h: House, scope: string, as?: string) {
  const id = `${scope} ${as ?? ''}`, had = tokens.get(id); if (had && had.until > h.now() + 60_000) return had.key;
  const k = JSON.parse(h.env.GOOGLE_KEY!), b = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url'), s = Math.floor(h.now() / 1000), head = `${b({ alg: 'RS256', typ: 'JWT' })}.${b({ iss: k.client_email, scope, aud: 'https://oauth2.googleapis.com/token', iat: s, exp: s + 3600, ...(as ? { sub: as } : {}) })}`;
  const r = await h.fetch('https://oauth2.googleapis.com/token', { method: 'POST', signal: AbortSignal.timeout(20_000), headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${createSign('RSA-SHA256').update(head).sign(k.private_key, 'base64url')}` }).toString() });
  if (!r.ok) throw new Error(`Google answered ${r.status}`); const t = (await r.json()) as Row; tokens.set(id, { key: t.access_token, until: h.now() + t.expires_in * 1000 }); return t.access_token as string;
}
