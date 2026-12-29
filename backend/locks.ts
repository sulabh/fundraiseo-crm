// Passwords, phone codes, one-time links. Nothing here is home-made cryptography: argon2id, AES-GCM, SHA-256, RFC 6238.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { argon2id, argon2Verify } from 'hash-wasm';

export const newToken = () => randomBytes(32).toString('base64url');
export const fingerprint = (token: string) => createHash('sha256').update(token).digest('hex');

export const hashPassword = (password: string) =>
  argon2id({ password: password.normalize('NFKC'), salt: randomBytes(16), memorySize: 19456, iterations: 2, parallelism: 1, hashLength: 32, outputType: 'encoded' });
export const samePassword = (password: string, hash: string) => argon2Verify({ password: password.normalize('NFKC'), hash });

let dummy: Promise<string> | undefined;
/** Takes as long as a real check, so nobody can find out which emails exist. */
export const pretendCheck = async (password: string) => { await samePassword(password, await (dummy ??= hashPassword(newToken()))); return false; };

// The secret of the code app is locked before it goes into the database.
export function lock(text: string, key: Buffer) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), body.toString('base64url')].join('.');
}
export function unlock(locked: string, key: Buffer) {
  const [v, iv, tag, body] = locked.split('.');
  if (v !== 'v1' || !iv || !tag || !body) throw new Error('Cannot read this secret');
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'), { authTagLength: 16 });
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString('utf8');
}

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function toBase32(b: Buffer) {
  let bits = 0, v = 0, out = '';
  for (const x of b) { v = (v << 8) | x; bits += 8; while (bits >= 5) { out += ABC[(v >>> (bits - 5)) & 31]; bits -= 5; } v &= (1 << bits) - 1; }
  return bits ? out + ABC[(v << (5 - bits)) & 31] : out;
}
export function fromBase32(s: string) {
  let bits = 0, v = 0; const out: number[] = [];
  for (const ch of s) { const i = ABC.indexOf(ch); if (i < 0) throw new Error('bad key'); v = (v << 5) | i; bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } v &= (1 << bits) - 1; }
  return Buffer.from(out);
}
export const newPhoneKey = () => toBase32(randomBytes(20));
export const stepAt = (ms: number) => Math.floor(ms / 30_000);
export function codeFor(key: string, step: number) {
  const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', fromBase32(key)).update(n).digest();
  const o = h[19]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
/** Returns which half-minute the code belongs to, or null. One step early or late is fine (slow clocks). */
export function checkCode(key: string, code: string, ms: number): number | null {
  let hit: number | null = null;
  for (const d of [0, -1, 1]) {
    const s = stepAt(ms) + d;
    if (timingSafeEqual(Buffer.from(codeFor(key, s)), Buffer.from(code)) && hit === null) hit = s;
  }
  return hit;
}
export const phoneKeyLink = (key: string, email: string) =>
  `otpauth://totp/${encodeURIComponent('FundRaiseo CRM')}:${encodeURIComponent(email)}?secret=${key}&issuer=${encodeURIComponent('FundRaiseo CRM')}&algorithm=SHA1&digits=6&period=30`;
