// Only for the practice app on your own computer: invented people, their passwords and codes, and the letters we did not send.
// These doors do not exist when the app runs on the server (see app.ts).
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { setUp } from './db.ts';
import type { Job } from '../shared/jobs.ts';
import { LEVEL_PAPERS, type Level } from '../shared/papers.ts';
import { at, keep, setting, Stop, tell, type House } from './house.ts';
import { fillLists } from './lists.ts';
import { fillLeads, PRACTICE_DATA, practiceLead } from './practice-data.ts';
import * as L from './locks.ts';

export const PRACTICE_PASSWORD = 'mango-lamp-tin-robot';
const TEAM: [string, string, Job[], Level][] = [
  ['Asha', '+919000000001', ['delight', 'admin'], 'roadshow'],
  ['Neel', '+919000000002', ['admin'], 'basic'],
  ['Rohan', '+919000000003', ['member'], 'basic'],
  ['Dev', '+919000000004', ['member'], 'basic'],
  ['Maya', '+919000000006', ['member'], 'basic'],
  ['Kabir', '+919000000005', ['delight'], 'roadshow'],
];

export async function fill(h: House) {
  const hash = await L.hashPassword(PRACTICE_PASSWORD), now = h.now();
  await h.db.tx(async (q) => {
    if ((await q('select 1 from people limit 1')).length) return;
    for (const [name, phone, jobs, level] of TEAM) {
      const [p] = await q(`insert into people (name, email, phone, status, jobs, papers, password_hash, phone_key, created_at) values ($1,$2,$3,'active',$4,$5,$6,$7,$8) returning id`,
        [name, `${name.toLowerCase()}@example.com`, phone, jobs, LEVEL_PAPERS[level], hash, L.lock(L.newPhoneKey(), h.key), at(now - 60 * 86_400_000)]);
      await q('insert into old_passwords (person_id, password_hash, created_at) values ($1,$2,$3)', [p!.id, hash, at(now)]);
    }
    const [r] = await q(`insert into requests (kind, name, email, phone, wants, note, created_at) values ('come_in','Meera','meera@example.com','+919000000088','{member}','I join the calling team on Monday.',$1) returning id`, [at(now - 5 * 60_000)]);
    await tell(h, q, { to: 'admins', icon: 'door-open', tone: 'amber', byItself: true, title: 'Meera asks to come in', body: 'To convert leads', action: 'Look', page: 'team', about: `request:${r!.id}` });
  });
}
export async function startOver(h: House) {
  await h.db.script('drop schema public cascade; create schema public;');
  await setUp(h.db); await fillPractice(h);
}
/** People, lists and leads. A new version of the practice data starts clean: everybody in it is invented. */
export async function fillPractice(h: House) {
  await h.db.tx((q) => fillLists(q)); await fill(h); await fillLeads(h); await keep(h, h.db.q, 'practice', PRACTICE_DATA);
}
export async function freshPractice(h: House) {
  if ((await setting(h.db.q, 'practice', 0)) !== PRACTICE_DATA) await startOver(h);
}

export function practice(app: FastifyInstance, h: House) {
  app.get('/api/practice', async () => {
    const people = await h.db.q('select id, name, email, jobs, password_hash, phone_key, phone_key_new from people order by id');
    const out = [];
    for (const p of people) {
      const code = (k: string | null) => (k ? L.codeFor(L.unlock(k, h.key), L.stepAt(h.now())) : null);
      out.push({
        name: p.name, email: p.email, jobs: p.jobs,
        password: p.password_hash ? ((await usesPracticePassword(p.id, p.password_hash)) ? PRACTICE_PASSWORD : 'own') : null,
        code: code(p.phone_key), newCode: code(p.phone_key_new), // newCode: a phone that is being connected right now
      });
    }
    const mails = await h.db.q('select id, to_email as "to", subject, created_at as at from mails order by id desc limit 30');
    return { people: out, mails, seconds: 30 - Math.floor((h.now() / 1000) % 30) };
  });
  app.get('/api/practice/mail/:id', async (req) => {
    const { id } = z.strictObject({ id: z.coerce.number().int().positive() }).parse(req.params);
    const [m] = await h.db.q('select id, to_email as "to", subject, letter, created_at as at from mails where id = $1', [id]);
    if (!m) throw new Stop(404, 'This letter is gone.');
    return m;
  });
  app.post('/api/practice/lead', async (req) => { // a new lead comes in, or somebody we know already
    const f = z.strictObject({ source: z.enum(['linkedin', 'facebook', 'instagram', 'platform', 'website']), again: z.boolean().default(false) }).parse(req.body);
    const [k] = f.again ? await h.db.q("select name, company, phone from leads where status in ('open','rejected') and phone is not null order by random() limit 1") : [];
    const l = await practiceLead(h, { source: f.source, ...(k ? { ...k, email: `new.${h.now()}@example.com` } : {}) }); return { name: l.name };
  });
  app.post('/api/practice/start-over', async () => { known.clear(); await startOver(h); return { ok: true }; });
}
const known = new Map<string, boolean>(); // checking a password is slow on purpose, so remember the answer
async function usesPracticePassword(id: number, hash: string) {
  const k = `${id}:${hash}`;
  if (!known.has(k)) known.set(k, await L.samePassword(PRACTICE_PASSWORD, hash));
  return known.get(k)!;
}
