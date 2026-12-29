import { expect } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { openLocal, openServer, setUp, type Db } from '../backend/db.ts';
import { build } from '../backend/app.ts';
import { fill, fillPractice, PRACTICE_PASSWORD } from '../backend/practice.ts';
import { fillLists } from '../backend/lists.ts';
import type { House } from '../backend/house.ts';
import * as L from '../backend/locks.ts';

export const HOME = 'http://localhost:4170';
export const T = { db: null as unknown as Db, h: null as unknown as House, app: null as unknown as FastifyInstance, clock: 0 };
export async function begin(leads: boolean) {
  T.clock = Date.UTC(2026, 11, 24, 6, 0, 0); // 24 December 2026, 11:30 in India
  T.db = process.env.TEST_DATABASE_URL ? await openServer(process.env.TEST_DATABASE_URL) : await openLocal();
  await T.db.script('drop schema public cascade; create schema public;'); await setUp(T.db);
  T.h = { db: T.db, key: Buffer.alloc(32, 7), practice: true, local: true, address: HOME, now: () => T.clock, build: 'test', env: {}, fetch };
  if (leads) await fillPractice(T.h); else { await T.db.tx((q) => fillLists(q)); await fill(T.h); }
  T.app = await build(T.h);
}
export const end = async () => { await T.app.close(); await T.db.close(); };
export class Browser {
  jar = new Map<string, string>();
  constructor(public ip = '10.0.0.1') {}
  async go(method: 'GET' | 'POST', url: string, body?: unknown, headers: Record<string, string> = {}) {
    const r = await T.app.inject({ method, url, remoteAddress: this.ip, headers: { host: 'localhost:4170', ...(method === 'POST' ? { origin: HOME } : {}), cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '), ...headers }, ...(method === 'POST' ? { payload: (body ?? {}) as object } : {}) });
    for (const c of r.cookies as any[]) c.value ? this.jar.set(c.name, c.value) : this.jar.delete(c.name);
    return { status: r.statusCode, body: r.headers['content-type']?.toString().includes('json') ? r.json() : (r.body as any), headers: r.headers, cookies: r.cookies as any[] };
  }
  get = (u: string) => this.go('GET', u);
  post = (u: string, b?: unknown) => this.go('POST', u, b);
  ok = async (u: string, b?: unknown) => { const r = b === undefined ? await this.get(u) : await this.post(u, b); expect(r.status, `${u}: ${JSON.stringify(r.body).slice(0, 200)}`).toBe(200); return r.body; };
}
export const codeOf = async (email: string, col = 'phone_key') => { const [p] = await T.db.q(`select ${col} as k from people where email = $1`, [email]); return L.codeFor(L.unlock(p!.k, T.h.key), L.stepAt(T.clock)); };
let ip = 1;
export async function signIn(name: string, b = new Browser(`10.1.0.${ip++ % 250}`), remember = true) {
  const email = `${name.toLowerCase()}@example.com`; T.clock += 60_000;
  const r = await b.post('/api/sign-in', { email, password: PRACTICE_PASSWORD });
  if (r.body.stage === 'code') expect((await b.post('/api/code', { code: await codeOf(email), remember })).body).toEqual({ stage: 'in' });
  if (r.body.stage === 'set-pin') expect((await b.post('/api/pin/set', { pin: '1234', again: '1234' })).body).toEqual({ stage: 'in' });
  return b;
}
export const leadId = async (name: string) => (await T.db.q('select id from leads where name = $1', [name]))[0]!.id as number;
export const one = async (sql: string, p: unknown[] = []) => (await T.db.q(sql, p))[0]!;
