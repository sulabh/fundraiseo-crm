// Things every part of the server uses: settings, errors, the security log, messages and letters.
import type { FastifyRequest } from 'fastify';
import type { Db, Q, Row } from './db.ts';
import type { Job } from '../shared/jobs.ts';
import type { Papers } from '../shared/papers.ts';

export type House = {
  db: Db;
  key: Buffer;            // locks the phone keys
  practice: boolean;      // true = invented people, on this computer only
  local: boolean;         // true = runs on this computer only, with invented or with real people: no letters go out, no pipes are open
  address: string;        // the address used in letters, like https://crm.fundraiseo.com
  now: () => number;
  build: string;
  env: Record<string, string | undefined>; // keys of LinkedIn, Meta, the platform... Empty in the practice app.
  fetch: typeof fetch;
};
export type Person = {
  id: number; name: string; email: string; phone: string | null; status: 'invited' | 'active' | 'stopped';
  jobs: Job[]; papers: Papers; night: boolean; password_hash: string | null; pin_hash: string | null;
  phone_key: string | null; phone_key_new: string | null; created_at: Date; last_in_at: Date | null;
};

/** A friendly "no". The words go to the screen; nothing else does. */
export class Stop extends Error {
  constructor(public status: number, message: string, public extra: Row = {}) { super(message); }
}

export const at = (ms: number) => new Date(ms).toISOString();

export function computerName(req: FastifyRequest) {
  const a = String(req.headers['user-agent'] ?? '');
  const on = /iPhone|iPad/.test(a) ? 'iPhone or iPad' : /Android/.test(a) ? 'Android phone' : /Mac/.test(a) ? 'Mac' : /Windows/.test(a) ? 'Windows' : /Linux/.test(a) ? 'Linux' : 'Unknown computer';
  const by = /Edg\//.test(a) ? 'Edge' : /Firefox\//.test(a) ? 'Firefox' : /Chrome\//.test(a) ? 'Chrome' : /Safari\//.test(a) ? 'Safari' : '';
  return by ? `${on}, ${by}` : on;
}

/** Downloads, sending to many, forgetting a person and changing rules: only on a computer (decided 24 Dec 2026). It stops slips and a lost phone; it is not a wall. */
export function onlyComputer(req: FastifyRequest) {
  if (req.headers['sec-ch-ua-mobile'] === '?1' || /iPhone|iPod|Android.*Mobile|Mobile.*Firefox/i.test(String(req.headers['user-agent'] ?? ''))) throw new Stop(403, 'Please do this on a computer, not on a phone.');
}

/** In the security log a person is written as {42}, their number. The page shows the name, until the person is forgotten. */
export async function note(h: House, q: Q, req: FastifyRequest | null, who: { id?: number | null; name: string }, what: string, look = false, kind: 'in' | 'paper' | 'change' = 'in') {
  await q('insert into security_log (at, person_id, who, what, look, address, computer, kind) values ($1,$2,$3,$4,$5,$6,$7,$8)',
    [at(h.now()), who.id ?? null, who.name, what, look, req?.ip ?? '', req ? computerName(req) : '', kind]);
}

export type NewMessage = { to: number | 'admins'; icon: string; tone?: 'red' | 'amber' | 'purple' | 'green' | 'teal'; title: string; body?: string; action?: string; page?: string; about?: string; byItself?: boolean; urgent?: boolean; kind?: 'action' | 'soon' | 'update' | 'done'; quiet?: boolean }; // quiet: on the page and in the panel, but no red number and no pop-up
export async function tell(h: House, q: Q, m: NewMessage) {
  await q(`insert into messages (to_person, urgent, icon, tone, title, body, action, page, about, by_itself, created_at, kind, quiet) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [m.to === 'admins' ? null : m.to, m.urgent ?? false, m.icon, m.tone ?? 'purple', m.title, m.body ?? '', m.action ?? 'OK', m.page ?? null, m.about ?? null, m.byItself ?? false, at(h.now()),
      m.kind ?? (m.urgent || m.byItself || m.about || m.tone === 'red' ? 'action' : m.tone === 'green' ? 'done' : 'update'), m.quiet ?? false]);
}
export const workDone = (h: House, q: Q, about: string, by: number | null) =>
  q('update messages set done_at = $1, done_by = $2 where about = $3 and done_at is null', [at(h.now()), by, about]);

/** Freeze: nothing moves until an Admin unfreezes. */
export async function moving(q: Q) {
  const f = (await q("select value from settings where name = 'frozen'"))[0]?.value;
  if (f?.on) throw new Stop(409, `Everything is frozen by ${f.by}. Nothing moves until it is unfrozen.`);
}
export const setting = async <T>(q: Q, name: string, normal: T): Promise<T> => { const v = (await q('select value from settings where name = $1', [name]))[0]?.value; return v === undefined ? normal : typeof normal === 'object' ? { ...normal, ...v } : v; };
export const keep = (h: House, q: Q, name: string, value: unknown) => q('insert into settings (name, value, changed_at) values ($1, $2::jsonb, $3) on conflict (name) do update set value = excluded.value, changed_at = excluded.changed_at', [name, JSON.stringify(value), at(h.now())]);

export type Letter = { title: string; hello: string; lines: string[]; button?: { words: string; link: string }; foot?: string; stop?: string };
/** Puts a letter in the queue. On this computer (local) it stays there, and nothing is ever sent. */
export async function post(h: House, q: Q, to: string, kind: string, letter: Letter) {
  await q('insert into mails (to_email, kind, subject, letter, status, created_at) values ($1,$2,$3,$4,$5,$6)',
    [to, kind, letter.title, letter, h.local ? 'practice' : 'waiting', at(h.now())]);
}
