// The notifications: the page, the panel on the right, and who hears about what. An Admin also sees the ones of the team, with the name in front.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Q, Row } from './db.ts';
import { idBox } from '../shared/forms.ts';
import { at, tell, type House, type NewMessage } from './house.ts';
import { me } from './inside.ts';
import { today } from './leads.ts';
import { waits } from './lists.ts';

/** The people who look after somebody: the helpers of a client, or the member who calls. Nobody? Then the Admins. */
export async function tellTheirs(h: House, q: Q, leadId: number, m: Omit<NewMessage, 'to'>, not: number | null = null) {
  const [l] = await q('select id, status, owner_id, brought_by from leads where id = $1', [leadId]); if (!l) return;
  const list = l.status === 'client' ? (await q('select person_id from helpers where lead_id = $1 and until_at is null', [leadId])).map((x) => x.person_id) : [l.status === 'review' ? l.brought_by ?? l.owner_id : l.owner_id].filter(Boolean);
  const who = [...new Set(list)].filter((x) => x !== not); if (list.length && !who.length) return;
  for (const to of who.length ? who : ['admins' as const]) await tell(h, q, { ...m, to: to as number | 'admins', page: m.page ?? `${l.status === 'client' ? 'client' : 'lead'}/${leadId}` });
}
/** "4 red leads." It comes from the lead list itself, so it goes away when the calls are made. */
export async function redNow(h: House): Promise<Row[]> {
  const w = await waits(h.db.q), [r] = await h.db.q("select count(*)::int as n from leads l where l.status = 'open' and lead_colour(l.calls, l.last_call_at, l.last_result, l.missed, l.next_on, $1::date, $2::int) = 'red'", [today(h), w.quietLead]);
  return r!.n ? [{ id: 'red', admin: true, urgent: false, icon: 'phone', tone: 'red', kind: 'action', title: `${r!.n} red ${r!.n === 1 ? 'lead' : 'leads'}`, body: 'Late, or called 3 times without an answer.', action: 'See', page: 'leads?colour=red', stays: true, at: null }] : [];
}
/** A page of the team, as the Admin has it. */
const forAdmin = (page: string | null) => (page === null ? null : ({ 'my-leads': 'leads', 'not-called': 'team-not-called', rejected: 'all-rejected', onboarded: 'clients', 'my-clients': 'clients', today: 'leads', roadshow: 'roadshows', emails: 'all-emails', feedback: 'all-feedback' } as Record<string, string>)[page] ?? (page.startsWith('roadshow/closed') ? 'roadshows/closed' : page));
const SHOW = ['all', 'unread', 'action', 'soon', 'update', 'done'] as const;
const ask = z.object({ view: z.enum(['admin', 'work']).catch('work'), show: z.enum(SHOW).catch('all'), find: z.string().max(80).catch(''), before: z.coerce.number().int().positive().max(9e15).nullable().catch(null), take: z.coerce.number().int().min(5).max(100).catch(40) });
/** One bucket each: finished things are "done", the rest is what it is. */
const BUCKET = "case when m.done_at is not null then 'done' else m.kind end", UNREAD = '(m.done_at is null and r.at is null)';
export function notices(app: FastifyInstance, h: House) {
  app.get('/api/notifications', async (req) => {
    const p = me(req), f = ask.parse(req.query), admin = f.view === 'admin' && p.jobs.includes('admin');
    const FROM = `from messages m left join message_reads r on r.message_id = m.id and r.person_id = $1 left join people t on t.id = m.to_person where ${admin ? '($1::bigint is not null)' : 'm.to_person = $1'}`;
    const [n] = await h.db.q(`select count(*)::int as all, count(*) filter (where ${UNREAD})::int as unread, ${(['action', 'soon', 'update', 'done'] as const).map((k) => `count(*) filter (where ${BUCKET} = '${k}')::int as ${k}`).join(', ')} ${FROM}`, [p.id]);
    const more: string[] = [], args: unknown[] = [p.id], add = (x: unknown) => `$${args.push(x)}`;
    if (f.show === 'unread') more.push(UNREAD); else if (f.show !== 'all') more.push(`${BUCKET} = ${add(f.show)}`);
    if (f.before) more.push(`m.id < ${add(f.before)}`);
    if (f.find.trim()) { const x = add(`%${f.find.trim().toLowerCase().replace(/[\\%_]/g, '\\$&')}%`); more.push(`(lower(m.title) like ${x} or lower(m.body) like ${x}${admin ? ` or lower(t.name) like ${x}` : ''})`); }
    const rows = await h.db.q(`select m.id, m.to_person, m.icon, m.tone, m.title, m.body, m.action, m.page, m.by_itself, m.created_at, m.done_at, ${BUCKET} as kind, ${UNREAD} as unread, t.name as who, d.name as by ${FROM.replace(' where ', ' left join people d on d.id = m.done_by where ')}${more.map((x) => ` and ${x}`).join('')} order by m.id desc limit ${f.take + 1}`, args);
    return { counts: n, more: rows.length > f.take, list: rows.slice(0, f.take).map((m) => ({ id: m.id, admin: m.to_person === null, icon: m.icon, tone: m.tone, kind: m.kind, title: m.title, body: m.body, action: m.action, page: admin && m.to_person !== null && m.to_person !== p.id ? forAdmin(m.page) : m.page, stays: m.by_itself, at: m.created_at, unread: m.unread, doneAt: m.done_at, by: m.by, who: admin && m.to_person !== null && m.to_person !== p.id ? m.who : null })) };
  });
  /** One is read. A message for me alone, or one that somebody has to do something about, is finished then. The others are only read by me. */
  app.post('/api/messages/:id/done', async (req) => {
    const p = me(req), { id } = idBox.parse(req.params), admin = p.jobs.includes('admin'); await readOne(h, p.id, admin, id); return { ok: true };
  });
  /** "Mark all read". What still waits for work stays. */
  app.post('/api/notifications/read', async (req) => {
    const p = me(req), { view } = z.strictObject({ view: z.enum(['admin', 'work']) }).parse(req.body), admin = view === 'admin' && p.jobs.includes('admin');
    await h.db.q("update messages set done_at = $2, done_by = $1 where to_person = $1 and done_at is null and not by_itself and kind <> 'action'", [p.id, at(h.now())]);
    if (admin) await h.db.q("insert into message_reads (message_id, person_id, at) select id, $1, $2 from messages where to_person is distinct from $1 and done_at is null and (to_person is not null or (not by_itself and kind <> 'action')) on conflict do nothing", [p.id, at(h.now())]);
    return { ok: true };
  });
}
async function readOne(h: House, me: number, admin: boolean, id: number) {
  const [m] = await h.db.q('select to_person, by_itself, kind from messages where id = $1 and done_at is null', [id]); if (!m) return;
  if (m.to_person === me || (admin && m.to_person === null && m.kind === 'action')) { if (!m.by_itself) await h.db.q('update messages set done_at = $1, done_by = $2 where id = $3 and done_at is null', [at(h.now()), me, id]); }
  else if (admin && !(m.to_person === null && m.by_itself)) await h.db.q('insert into message_reads (message_id, person_id, at) values ($1,$2,$3) on conflict do nothing', [id, me, at(h.now())]);
}
/** Every night: old news that nobody opened is put away, and what is older than a year is thrown away. Work that waits stays. */
export async function tidyNotices(h: House) {
  const old = (days: number) => at(h.now() - days * 24 * 3_600_000);
  await h.db.q("update messages set done_at = $1 where done_at is null and not by_itself and kind <> 'action' and created_at < $2", [at(h.now()), old(30)]);
  await h.db.q('delete from messages where done_at is not null and created_at < $1', [old(365)]);
}
