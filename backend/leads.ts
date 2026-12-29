// Stage 2: the Member's work. Every page asks the server, and the server checks who may see which lead.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Q, Row } from './db.ts';
import * as F from '../shared/forms.ts';
import { MISSED, needsDay, nextDay, REJECTS, type Result } from '../shared/calls.ts';
import { cleanEmail, cleanPhone, MINUTE } from '../shared/door.ts';
import { CHECKS, type Phase } from '../shared/clients.ts';
import { addDays, dayName, fromIndia, indiaDay, indiaTime } from '../shared/days.ts';
import { at, moving, Stop, tell, workDone, type House, type Person } from './house.ts';
import { me } from './inside.ts';
import { allWords, nameOf, waits } from './lists.ts';
import { letterState, sendLetter } from './letters.ts';

export const today = (h: House) => indiaDay(h.now());
// One line of a lead list. $1 = today, $2 = quiet after so many days.
export const LINE = `l.id, l.code, l.name, l.company, l.status, l.source, l.phone, l.sector, lead_colour(l.calls, l.last_call_at, l.last_result, l.missed, l.next_on, $1::date, $2::int) as colour,
  l.last_result as "lastResult", l.last_call_at as "lastAt", l.next_on as "nextOn", l.registered_at as since, l.back_note as "backNote", l.owner_id as "ownerId", o.name as owner,
  coalesce(n.says, '') as says, coalesce(india_day(l.last_call_at) = $1::date, false) as "workedToday", l.important, l.on_platform as "onPlatform"`;
export const FROM = `from leads l left join people o on o.id = l.owner_id left join next_steps n on n.result = coalesce(l.last_result, 'new')`;
// The most important first: due or late, then never called (oldest first), quiet (longest first), green, amber, red.
export const ORDER = `order by coalesce(l.next_on, 'infinity'::date) <= $1::date desc, case when l.next_on <= $1::date then l.next_on end,
  array_position(array['new','quiet','green','amber','red'], lead_colour(l.calls, l.last_call_at, l.last_result, l.missed, l.next_on, $1::date, $2::int)), coalesce(l.last_call_at, l.registered_at), l.id`;

/** Counts the calls again from the call log, for this person and for people joined into it. */
export const recount = (q: Q, id: number) => q(`update leads l set calls = coalesce(c.n, 0), last_call_at = c.at, last_result = c.result, missed = coalesce(c.missed, 0) from (select x.n, x.at, y.result, (select count(*) from calls z where z.lead_id = any(x.ids) and is_call(z.kind, z.result) and z.result in ('no_answer','busy') and z.at > coalesce((select max(w.at) from calls w where w.lead_id = any(x.ids) and w.result not in ('no_answer','busy')), '-infinity'::timestamptz))::int as missed
  from (select array_agg(distinct i.id) as ids, count(k.id)::int as n, max(k.at) as at from leads i left join calls k on k.lead_id = i.id and is_call(k.kind, k.result) where i.id = $1 or i.joined_into = $1) x left join lateral (select result from calls where lead_id = any(x.ids) and is_call(kind, result) and result is not null order by at desc, id desc limit 1) y on true) c where l.id = $1`, [id]);

export const addEvent = (h: House, q: Q, leadId: number, icon: string, tone: string, what: string, detail = '', when = h.now()) =>
  q('insert into events (lead_id, at, icon, tone, what, detail) values ($1,$2,$3,$4,$5,$6)', [leadId, at(when), icon, tone, what, detail]);
/** Everybody with this phone or email: open leads, clients, people we said no to, new ones, and the old phone or email of two who were joined ("old"). The best one is first. */
export async function allWith(q: Q, phone: string | null | undefined, email: string | null | undefined, except = 0): Promise<Row[]> {
  if (!phone && !email) return [];
  return (await q(`with k as (select id, coalesce(phone = $1, false) as p, coalesce(email = $2, false) as e, false as old from leads where phone = $1::text or email = $2::text
      union all select coalesce(l.joined_into, l.id), a.kind = 'phone', a.kind = 'email', true from also_known a join leads l on l.id = a.lead_id where (a.kind = 'phone' and a.value = $1) or (a.kind = 'email' and a.value = $2)),
    m as (select id, bool_or(p) as same_phone, bool_or(e) as same_email, bool_and(old) as old from k group by id)
    select l.*, o.name as owner, m.same_phone, m.same_email, m.old from m join leads l on l.id = m.id left join people o on o.id = l.owner_id where l.id <> $3 and l.status not in ('joined','forgotten') order by m.old, (m.same_phone and m.same_email) desc, l.status = 'rejected', l.id limit 6`, [phone || null, email || null, except]))
    .map((l) => ({ ...l, why: `Same ${l.old ? 'old ' : ''}${[l.same_phone && 'phone', l.same_email && 'email'].filter(Boolean).join(' and ')}` }));
}
/** Do we know this phone or email already? */
export const whoHas = async (q: Q, phone: string | null, email: string | null, except = 0): Promise<Row | null> => (await allWith(q, phone, email, except))[0] ?? null;
/** Who could this be? First by phone and email. If nobody has them, by the same full name or the same company. Then it is only "maybe", so a person decides. */
export async function whoIsIt(q: Q, c: Row, except = 0): Promise<Row[]> {
  const sure = await allWith(q, c.phone, c.email, except); if (sure.length) return sure;
  const maybe: Row[] = (await q(`select * from (select l.*, o.name as owner, name_key($1) like '% %' and name_key(l.name) = name_key($1) as same_name, length(company_key($2)) >= 5 and company_key(l.company) = company_key($2) as same_company from leads l left join people o on o.id = l.owner_id where l.id <> $3 and l.status not in ('joined','forgotten') and (name_key(l.name) = name_key($1) or company_key(l.company) = company_key($2))) x
    where same_name or same_company order by (same_name and same_company) desc, status = 'rejected', id limit 20`, [c.name ?? '', c.company ?? '', except])).map((l) => ({ ...l, why: `Same ${[l.same_name && 'name', l.same_company && 'company'].filter(Boolean).join(' and ')}` }));
  const both = maybe.filter((l) => l.same_name && l.same_company), few = (k: string) => { const x = maybe.filter((l) => l[k]); return x.length <= 2 ? x : []; }; // three or more have it: then it is only a common name or word
  return both.length ? both : [...few('same_name'), ...few('same_company')];
}
export type Mode = 'work' | 'look' | 'delight' | 'admin';
/** May this person see this lead, and what may they do with it? */
export async function openLead(q: Q, p: Person, id: number, lock = false): Promise<{ lead: Row; mode: Mode }> {
  const [lead] = await q(`select l.*, exists (select 1 from helpers h where h.lead_id = l.id and h.person_id = $2 and h.until_at is null) as helps from leads l where l.id = $1 and l.status <> 'forgotten'${lock ? ' for update' : ''}`, [id, p.id]);
  const no = new Stop(404, 'We cannot find this person, or they are not yours.');
  if (!lead) throw no;
  if (p.jobs.includes('admin')) return { lead, mode: 'admin' };
  if (p.jobs.includes('delight') && lead.helps) return { lead, mode: 'delight' };
  if (p.jobs.includes('member') && lead.owner_id === p.id && lead.status === 'open') return { lead, mode: 'work' };
  if (p.jobs.includes('member') && (lead.owner_id === p.id || lead.brought_by === p.id)) return { lead, mode: 'look' };
  throw no;
}

/** Gives a lead to a member, with the message and the line in the story. */
export async function giveLead(h: House, q: Q, lead: Row, to: Row | null, by: string, words = '') {
  await q('update leads set owner_id = $1, given_at = $2 where id = $3', [to?.id ?? null, at(h.now()), lead.id]);
  await workDone(h, q, `lead:${lead.id}`, null);
  if (!to) return;
  await addEvent(h, q, lead.id, 'user-check', 'purple', `Given to ${to.name}`, by ? `by ${by}` : 'by the app');
  await tell(h, q, { to: to.id, icon: 'user-plus', urgent: true, title: 'New lead for you', body: words || `${lead.name}, from ${await nameOf(q, 'source', lead.source)}`, action: 'See', page: `lead/${lead.id}`, about: `lead:${lead.id}` });
}
export async function newLead(h: House, q: Q, f: Row): Promise<Row> {
  const now = at(h.now());
  const [l] = await q(`insert into leads (name, company, email, phone, phone_raw, source, met_at, campaign, about, stage, sector, raising, website, linkedin, important, status, owner_id, brought_by, registered_at, added_at, on_platform)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) returning *`,
    [f.name, f.company ?? '', f.email ?? null, f.phone ?? null, f.phoneRaw ?? '', f.source, f.metAt ?? '', f.campaign ?? '', f.about ?? '', f.stage ?? '', f.sector ?? '', f.raising ?? '', f.website ?? '', f.linkedin ?? '', f.important ?? 'normal', f.status ?? 'open', f.ownerId ?? null, f.broughtBy ?? null, f.registeredAt ?? now, now, f.onPlatform ?? false]);
  return l!;
}

export async function readinessOf(q: Q, id: number) {
  const [l] = await q('select l.on_platform, l.phone, l.linkedin, l.website, c.phases, c.checks from leads l left join clients c on c.lead_id = l.id where l.id = $1', [id]);
  const a = ((l?.phases ?? []) as Phase[]).find((p) => p.p === 'A');
  const says: Record<string, [boolean, string]> = {
    questions: [!!l?.checks?.questions, l?.checks?.questions ? 'All answered on FundRaiseo' : l?.on_platform ? 'Not all answered yet' : 'Not on FundRaiseo yet'],
    phone: [!!l?.phone, l?.phone ?? 'No number'],
    linkedin: [!!l?.linkedin, l?.linkedin || 'No link yet'],
    website: [!!l?.website, l?.website || 'No website yet'],
    papers: [!!a && a.all > 0 && a.done >= a.all, `CIN, GST and DPIIT: ${a?.done ?? 0} of ${a?.all || 3}`],
  };
  return CHECKS.map(([cid, name]) => ({ id: cid, name, ok: says[cid]![0], says: says[cid]![1] }));
}
async function checkBeforeSend(q: Q, id: number, docNote: string) {
  const checks = await readinessOf(q, id);
  const hardMissing = checks.filter((c) => c.id !== 'papers' && !c.ok).map((c) => c.name);
  if (hardMissing.length) throw new Stop(400, `Cannot send for approval yet. Missing: ${hardMissing.join(', ')}.`);
  const papersOk = checks.find((c) => c.id === 'papers')?.ok ?? false;
  if (!papersOk && docNote.trim().length < 3) throw new Stop(400, 'CIN, GST or DPIIT is missing. Please write a short comment explaining why.', { box: 'docNote' });
  return { checks, papersOk };
}
/** Saves what happened on a call. Used by the lead page, the phone, and calls saved without internet. */
export async function saveCall(h: House, p: Person, id: number, f: { result: Result; note: string; docNote?: string; nextOn: string | null; key?: string; at?: string }) {
  return h.db.tx(async (q) => {
    if (f.key && (await q('select 1 from calls where key = $1 and person_id = $2', [f.key, p.id])).length) return { status: 'saved' }; // sent twice, kept once
    await moving(q);
    const said = f.at ? Date.parse(f.at) : NaN, when = said <= h.now() && said > h.now() - 3 * 24 * 60 * MINUTE ? said : h.now(); // a call saved without internet keeps its own time
    const { lead, mode } = await openLead(q, p, id, true), t = indiaDay(when);
    if (mode !== 'work' && mode !== 'admin') throw new Stop(409, 'You can look at this person, but the calls are done.');
    if (lead.status !== 'open') throw new Stop(409, `${lead.name} is not an open lead any more.`);
    if (f.nextOn && (f.nextOn < t || f.nextOn > addDays(t, 366))) throw new Stop(400, 'Please pick a day from today on.');
    const [step] = await q('select wait from next_steps where result = $1', [f.result]), wait = step?.wait ?? '1', out = REJECTS.includes(f.result), join = f.result === 'join';
    if (!out && !join && needsDay(wait) && !f.nextOn) throw new Stop(400, wait === 'asked' ? 'Pick the day they asked for.' : 'Pick the day of the meeting.', { box: 'nextOn' });
    if (f.result !== 'no_answer' && f.result !== 'busy' && f.note.trim().length < 2) throw new Stop(400, 'Please write a short note for this call result.', { box: 'note' });
    let docNoteSaved = '';
    if (join && mode !== 'admin') {
      const { papersOk } = await checkBeforeSend(q, id, f.docNote ?? '');
      if (!papersOk && (f.docNote ?? '').trim()) docNoteSaved = (f.docNote ?? '').trim();
    }
    const next = out || join ? null : (f.nextOn ?? nextDay(wait, t)), now = at(when);
    await q('insert into calls (lead_id, person_id, at, job, kind, result, note, next_on, key) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [id, p.id, now, mode === 'admin' ? 'admin' : 'member', 'call', f.result, f.note, next, f.key ?? null]);
    await q(`update leads set calls = calls + 1, missed = case when $2 then missed + 1 else 0 end, last_call_at = $3, last_result = $4, next_on = $5, back_note = case when $6 = 'open' then back_note else '' end, status = $6,
      reject_why = case when $6 = 'rejected' then $4 end, reject_note = case when $6 = 'rejected' then $7 else '' end, rejected_by = case when $6 = 'rejected' then $8::bigint end, rejected_at = case when $6 = 'rejected' then $3::timestamptz end,
      brought_by = case when $6 = 'review' then $9::bigint else coalesce(brought_by, $8::bigint) end where id = $1`, [id, MISSED.includes(f.result), now, f.result, next, out ? 'rejected' : join ? 'review' : 'open', f.note, p.id, mode === 'admin' ? lead.owner_id ?? p.id : p.id]);
    await workDone(h, q, `lead:${id}`, p.id);
    if (docNoteSaved) await addEvent(h, q, id, 'file-text', 'amber', 'Missing CIN / DPIIT / GST note', docNoteSaved);
    if (join) await askAdmin(h, q, lead, p);
    if (out) { const why = `${await nameOf(q, 'result', f.result)}${f.note ? `: ${f.note.slice(0, 120)}` : ''}`; // in Rejected leads now
      if (mode !== 'admin') await tell(h, q, { to: 'admins', icon: 'ban', tone: 'amber', kind: 'done', title: `${p.name} said no to ${lead.name}`, body: why, action: 'See', page: 'all-rejected' });
      else if (lead.owner_id && lead.owner_id !== p.id) await tell(h, q, { to: lead.owner_id, icon: 'ban', tone: 'amber', kind: 'done', title: `${lead.name} is in Rejected leads`, body: `${p.name}: ${why}`, action: 'See', page: 'rejected' }); }
    return { status: out ? 'rejected' : join ? 'review' : 'open', nextOn: next };
  });
}
export async function askAdmin(h: House, q: Q, lead: Row, p: { name: string }) {
  await addEvent(h, q, lead.id, 'send', 'gold', `${p.name} sent ${lead.name} to the Admin`, 'Wants to join');
  await workDone(h, q, `check:${lead.id}`, null);
  await tell(h, q, { to: 'admins', icon: 'list-checks', tone: 'amber', byItself: true, title: `${lead.name} wants to join`, body: `${lead.company ? lead.company + ', ' : ''}from ${p.name}`, action: 'Check', page: `check/${lead.id}`, about: `check:${lead.id}` });
}

/** The whole story of one person, newest on top. */
export async function story(q: Q, id: number, limit = 200) {
  const ids = (await q('select id from leads where id = $1 or joined_into = $1', [id])).map((r) => r.id);
  const names = new Map((await q("select code, name from words where kind = 'result'")).map((w) => [w.code, w.name]));
  const KIND: Record<string, string> = { journey: 'wrote an update', investor: 'had an investor meeting', setup: 'helped on the platform', papers: 'checked the papers', note: 'wrote a note' };
  const calls = (await q('select c.id, c.at, c.kind, c.result, c.note, c.job, p.name from calls c join people p on p.id = c.person_id where c.lead_id = any($1) order by c.at desc limit $2', [ids, limit]))
    .map((c) => ({ at: c.at, icon: c.kind === 'call' ? 'phone' : c.kind === 'investor' ? 'video' : 'pencil', tone: c.result && REJECTS.includes(c.result) ? 'red' : 'green', what: `${c.name} ${c.kind === 'call' ? 'called' : c.kind === 'old' ? (c.result ? 'called, before the call log began' : 'has a note in the old Sheet') : KIND[c.kind] ?? 'wrote'}`, detail: [c.result ? names.get(c.result) ?? c.result : '', c.note].filter(Boolean).join('. '), job: c.job }));
  const events = await q('select at, icon, tone, what, detail from events where lead_id = any($1) order by at desc, id desc limit $2', [ids, limit]);
  const mails = (await q('select m.kind, m.created_at as at, m.status, m.opened_at, m.clicked_at, m.back_at, p.name from mails m left join people p on p.id = m.by_person where m.lead_id = any($1) order by m.id desc limit $2', [ids, limit]))
    .map((m) => ({ at: m.at, icon: 'mail', tone: 'teal', what: `${m.name ?? 'The app'} sent a letter`, detail: `${m.kind}: ${{ back: 'came back', clicked: 'clicked', opened: 'opened', waiting: 'on its way', arrived: 'arrived' }[letterState(m)]}` }));
  return [...calls, ...events, ...mails].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, limit);
}

export async function bookMeeting(h: House, q: Q, p: Person, lead: Row, f: { investorId: number | null; day: string; time: string; how: string; place: string; who: string }, investor: Row | null) {
  const when = fromIndia(f.day, f.time);
  if (Date.parse(when) < h.now() - 5 * MINUTE) throw new Stop(400, 'This time is over already. Pick another one.');
  const online = f.how === 'Google Meet' || f.how === 'Zoom';
  const place = f.place || (online ? (h.practice ? `https://${f.how === 'Zoom' ? 'zoom' : 'meet'}.example.com/practice-${lead.id}` : '') : f.how === 'Phone' ? lead.phone ?? '' : '');
  const [m] = await q('insert into meetings (lead_id, investor_id, person_id, starts_at, how, place, who) values ($1,$2,$3,$4,$5,$6,$7) returning id', [lead.id, investor?.id ?? null, p.id, when, f.how, place, f.who]);
  const day = dayName(f.day, today(h));
  await addEvent(h, q, lead.id, 'video', 'teal', `${p.name} booked a meeting`, `${day} ${f.time}, ${f.how}${investor ? `, with ${investor.name}` : ''}`);
  if (f.how !== 'Google Meet' || place || !(await import('./calendar.ts')).calendarOn(h)) await meetingLetter(h, q, m!.id); // else the letter waits a few seconds for the link
  return m!.id as number;
}
/** Tells the lead or client when and where. One time for each meeting. */
export async function meetingLetter(h: House, q: Q, id: number) {
  const [m] = await q('update meetings set told_at = $2 where id = $1 and told_at is null returning *', [id, at(h.now())]); if (!m) return;
  const [l] = await q('select * from leads where id = $1', [m.lead_id]), [p] = await q('select id, name from people where id = $1', [m.person_id]), [i] = m.investor_id ? await q('select name from investors where id = $1', [m.investor_id]) : []; if (!l?.email || l.bad_email) return;
  const d = indiaDay(m.starts_at.getTime()), day = dayName(d, today(h)); await sendLetter(h, q, l, 'meeting', p as { id: number; name: string }, { title: 'Your meeting is booked', hello: `Hello ${l.name}!`, lines: [`We meet on ${/^To/.test(day) ? day.toLowerCase() + ', ' : ''}${d}, at ${indiaTime(m.starts_at)} (India time).`, `${m.how}${i ? `, with ${i.name}` : ''}.`], ...(m.place.startsWith('http') ? { button: { words: 'Join the meeting', link: m.place } } : {}) });
}

const slow = (max: number) => ({ config: { rateLimit: { max, timeWindow: 10 * MINUTE } } });
export function leads(app: FastifyInstance, h: House) {
  const q = h.db.q;
  app.get('/api/words', async (req) => { me(req); return allWords(q); });

  // One answer for Today's calls, Not called yet and My leads.
  app.get('/api/leads/mine', async (req) => {
    const p = me(req, 'member'), t = today(h), w = await waits(q);
    const list = await q(`select ${LINE}, exists (select 1 from hot_leads hl where hl.lead_id = l.id and hl.person_id = $3) as "isHot",
      coalesce((select array_agg(hp.name order by hl.created_at) from hot_leads hl join people hp on hp.id = hl.person_id where hl.lead_id = l.id), '{}') as "hotBy"
      ${FROM} where l.owner_id = $3 and l.status = 'open' ${ORDER} limit 1000`, [t, w.quietLead, p.id]);
    const done = await q(`select distinct on (c.lead_id) l.id, l.code, l.name, l.company, c.result, c.note, c.at, l.next_on as "nextOn", l.status from calls c join leads l on l.id = c.lead_id where c.person_id = $2 and c.job = 'member' and india_day(c.at) = $1::date order by c.lead_id, c.at desc`, [t, p.id]);
    return { today: t, list, done: done.sort((a, b) => b.at - a.at) };
  });
  app.get('/api/leads/clients', async (req) => { // the people I brought to FundRaiseo
    const p = me(req, 'member');
    const list = await q(`select l.id, l.code, l.name, l.company, l.status, l.back_note as "backNote", coalesce(c.profile, 0) as profile, l.on_platform as "onPlatform", c.onboarded_at as since from leads l left join clients c on c.lead_id = l.id
      where l.brought_by = $1 and (l.status in ('review','client') or (l.status = 'open' and l.back_note <> '')) order by l.back_note <> '' desc, l.status = 'review' desc, c.onboarded_at desc nulls first limit 500`, [p.id]);
    return { list };
  });
  app.get('/api/leads/rejected', async (req) => {
    const p = me(req, 'member');
    return { today: today(h), list: await q(`select id, code, name, company, reject_why as why, reject_note as note, rejected_at as at from leads where status = 'rejected' and (rejected_by = $1 or brought_by = $1 or owner_id = $1) order by rejected_at desc, id desc limit 500`, [p.id]) };
  });
  app.get('/api/leads/history', async (req) => {
    const p = me(req), t = today(h), monday = addDays(t, -((new Date(Date.parse(t)).getUTCDay() + 6) % 7));
    const list = await q(`select c.id, c.at, c.kind, c.result, c.note, c.job, l.id as "leadId", l.code, l.name from calls c join leads l on l.id = c.lead_id where c.person_id = $1 order by c.at desc limit 300`, [p.id]);
    const [n] = await q(`select count(*) filter (where india_day(at) = $2::date)::int as today, count(*) filter (where india_day(at) >= $3::date)::int as week, count(*) filter (where result = 'meeting')::int as meetings from calls where person_id = $1`, [p.id, t, monday]);
    return { today: t, list, counts: n };
  });

  app.get('/api/members', async (req) => { // who can take a lead? The least busy one is first.
    me(req, 'admin'); const { freeMembers } = await import('./give.ts'), free = new Set((await freeMembers(h, q)).map((f) => f.id));
    const list = await q(`select p.id, p.name, p.away, (select count(*) from leads l where l.owner_id = p.id and l.status = 'open')::int as open from people p where p.status = 'active' and 'member' = any(p.jobs) order by open, p.name`);
    return { members: list.map((m) => ({ ...m, free: free.has(m.id) })) };
  });

  app.post('/api/find', async (req) => {
    const p = me(req), { find } = F.findForm.parse(req.body); if (find.length < 2) return { list: [], total: 0 };
    const digits = find.replace(/\D/g, ''), like = `%${find.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`;
    const params = [like, digits.length >= 4 ? digits.slice(-10) : '', digits.length >= 2, p.jobs.includes('admin'), p.id];
    const where = `l.status not in ('joined','forgotten') and (lower(l.name) like $1 or lower(l.company) like $1 or l.email like $1 or ($2 <> '' and l.phone like '%' || $2 || '%') or l.id in (select coalesce(j.joined_into, j.id) from lead_codes k join leads j on j.id = k.lead_id where $3 and lower(k.code) like $1))
      and ($4 or l.owner_id = $5 or l.brought_by = $5 or exists (select 1 from helpers x where x.lead_id = l.id and x.person_id = $5 and x.until_at is null))`;
    const [cnt] = await q(`select count(*)::int as n from leads l where ${where}`, params);
    const list = await q(`select l.id, l.code, l.name, l.company, l.status, o.name as owner, ($4 or exists (select 1 from helpers x where x.lead_id = l.id and x.person_id = $5 and x.until_at is null)) as helps
      from leads l left join people o on o.id = l.owner_id where ${where} order by l.status = 'rejected', lower(l.name) like substr($1, 2) desc, l.name limit 8`, params);
    return { list, total: cnt?.n ?? list.length };
  });
  app.post('/api/leads/known', slow(120), async (req) => { // "We looked: nobody else has this phone or email."
    const p = me(req), f = F.knownForm.parse(req.body), l = await whoHas(q, cleanPhone(f.phone), cleanEmail(f.email) || null);
    if (!l) return { known: false };
    return { known: true, words: p.jobs.includes('admin') || l.owner_id === p.id ? `We know this person: ${l.name}${l.owner ? `, with ${l.owner}` : ''}.` : 'We know this phone or email already. Ask the Admin.' };
  });
  app.post('/api/leads/add', slow(60), async (req) => {
    const p = me(req), f = F.addForm.parse(req.body), admin = p.jobs.includes('admin');
    if (!admin && !p.jobs.includes('member')) throw new Stop(403, 'This page is not for your job.');
    return h.db.tx(async (q) => {
      await moving(q);
      const had = await whoHas(q, f.phone, f.email);
      if (had) throw new Stop(409, admin || had.owner_id === p.id ? `We know this person: ${had.name}${had.owner ? `, with ${had.owner}` : ''}.` : 'We know this phone or email already. Ask the Admin.');
      const { ownerId, ...rest } = f, l = await newLead(h, q, { ...rest, phoneRaw: f.phone ?? '', status: admin ? 'open' : 'asked', broughtBy: admin ? null : p.id });
      await addEvent(h, q, l.id, 'inbox', 'gold', `${p.name} added ${l.name}`, [await nameOf(q, 'source', f.source), f.about].filter(Boolean).join('. '));
      if (admin) { const { pickMember } = await import('./give.ts'); await giveLead(h, q, l, ownerId ? await member(q, ownerId) : await pickMember(h, q, l), p.name); }
      else await tell(h, q, { to: 'admins', icon: 'hourglass', tone: 'amber', byItself: true, title: `New lead: ${l.name}`, body: `${l.company ? l.company + ', ' : ''}from ${p.name}`, action: 'Look', page: 'pending', about: `asked:${l.id}` });
      return { id: l.id };
    });
  });

  app.get('/api/leads/:id', async (req) => {
    const p = me(req), { id } = F.idBox.parse(req.params), { lead: l, mode } = await openLead(q, p, id), t = today(h), w = await waits(q);
    const [line] = await q(`select ${LINE} ${FROM} where l.id = $3`, [t, w.quietLead, id]);
    await workDone(h, q, `see:${id}:${p.id}`, p.id);
    const meetings = await q("select m.id, m.starts_at as at, m.how, m.place, m.status, i.name as investor from meetings m left join investors i on i.id = m.investor_id where m.lead_id = $1 and m.status = 'booked' and m.starts_at > $2 order by m.starts_at limit 5", [id, at(h.now() - 60 * MINUTE)]);
    const hotRows = await q('select hl.person_id as id, hp.name, hl.note from hot_leads hl join people hp on hp.id = hl.person_id where hl.lead_id = $1 order by hl.created_at', [id]);
    const mineHot = hotRows.find((x) => x.id === p.id);
    return { today: t, mode, lead: { ...line, version: l.version, email: l.email, about: l.about, stage: l.stage, sector: l.sector, raising: l.raising, website: l.website, linkedin: l.linkedin, metAt: l.met_at, campaign: l.campaign, newsOk: l.news_ok, badEmail: l.bad_email, calls: l.calls, addedAt: l.added_at, givenAt: l.given_at, rejectWhy: l.reject_why, rejectNote: l.reject_note, isClient: l.status === 'client', isHot: !!mineHot, hotNote: mineHot?.note ?? '', hotBy: hotRows.map((x) => ({ id: x.id, name: x.name, note: x.note })) }, checks: await readinessOf(q, id), story: await story(q, id), meetings, ...(mode === 'admin' ? { old: (await q('select 1 from old_sheet o join lead_codes k on k.code = o.code join leads x on x.id = k.lead_id where x.id = $1 or x.joined_into = $1 limit 1', [id])).length > 0 } : {}) };
  });
  app.post('/api/leads/:id/hot', async (req) => {
    const p = me(req), { id } = F.idBox.parse(req.params), f = z.strictObject({ on: z.boolean(), note: F.word(200), all: z.boolean().default(false) }).parse(req.body);
    return h.db.tx(async (q) => {
      await openLead(q, p, id);
      if (f.on) {
        await q('insert into hot_leads (person_id, lead_id, note, created_at) values ($1,$2,$3,$4) on conflict (person_id, lead_id) do update set note = excluded.note', [p.id, id, f.note, at(h.now())]);
      } else if (f.all && p.jobs.includes('admin')) {
        await q('delete from hot_leads where lead_id = $1', [id]);
      } else {
        await q('delete from hot_leads where person_id = $1 and lead_id = $2', [p.id, id]);
      }
      const hotRows = await q('select hl.person_id as id, hp.name, hl.note from hot_leads hl join people hp on hp.id = hl.person_id where hl.lead_id = $1 order by hl.created_at', [id]);
      return { ok: true, isHot: hotRows.some((x) => x.id === p.id), hotBy: hotRows.map((x) => ({ id: x.id, name: x.name, note: x.note })) };
    });
  });
  app.post('/api/leads/:id/call', async (req) => saveCall(h, me(req), F.idBox.parse(req.params).id, F.callForm.parse(req.body)));
  app.post('/api/leads/:id/edit', async (req) => {
    const p = me(req), { id } = F.idBox.parse(req.params), { version, ...f } = F.leadForm.omit({ metAt: true }).extend({ version: z.number().int().optional() }).parse(req.body);
    return h.db.tx(async (q) => {
      await moving(q);
      const { lead: l, mode } = await openLead(q, p, id, true);
      if (mode === 'look' || (mode === 'delight' && l.status !== 'client')) throw new Stop(409, 'You can look at this person, but not change it.');
      if (version !== undefined && version !== l.version) throw new Stop(409, `Somebody changed ${l.name} a moment ago. Please close this box and open it again, so nothing gets lost.`); // two people cannot write over each other
      if (!f.phone && !f.email) throw new Stop(400, 'Please keep a phone number or an email.', { box: 'phone' });
      const had = await whoHas(q, f.phone === l.phone ? null : f.phone, f.email === l.email ? null : f.email, id);
      if (had) throw new Stop(409, mode === 'admin' ? `${had.name} has this phone or email already.` : 'Someone else has this phone or email already. Ask the Admin.');
      const cols = ['name', 'company', 'phone', 'email', 'source', 'about', 'stage', 'sector', 'raising', 'website', 'linkedin', 'important'] as const, SAY: Record<string, string> = { raising: 'money wanted', about: 'about', linkedin: 'LinkedIn link', important: 'how important' };
      const changed = cols.filter((c) => (l[c] ?? '') !== (f[c] ?? ''));
      if (!changed.length) return { ok: true };
      await q(`update leads set ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, bad_email = bad_email and email is not distinct from $5 where id = $1`, [id, ...cols.map((c) => f[c])]);
      await addEvent(h, q, id, 'pencil', 'purple', `${p.name} changed ${l.name}`, changed.map((c) => SAY[c] ?? c).join(', '));
      return { ok: true };
    });
  });
  app.post('/api/leads/:id/touch', async (req) => {
    const p = me(req), { id } = F.idBox.parse(req.params), { what } = F.touchForm.parse(req.body); await openLead(q, p, id);
    if (what === 'whatsapp') await addEvent(h, q, id, 'message-circle', 'teal', `${p.name} opened WhatsApp`);
    return { ok: true };
  });
  app.post('/api/leads/:id/letter', slow(60), async (req) => {
    const p = me(req), { id } = F.idBox.parse(req.params), f = F.letterForm.parse(req.body);
    return h.db.tx(async (q) => { const { lead, mode } = await openLead(q, p, id); if (mode === 'look') throw new Stop(409, 'You can only look at this person.'); return { id: await sendLetter(h, q, lead, f.letter, p) }; });
  });
  app.post('/api/leads/:id/meet', slow(60), async (req) => {
    const p = me(req), { id } = F.idBox.parse(req.params), f = F.meetForm.parse(req.body);
    return h.db.tx(async (q) => {
      await moving(q); const { lead, mode } = await openLead(q, p, id, true); if (mode === 'look') throw new Stop(409, 'You can only look at this person.');
      if (lead.status !== 'open') throw new Stop(409, 'Book meetings for clients on the Meetings page.');
      const m = await bookMeeting(h, q, p, lead, { ...f, investorId: null }, null);
      await q('update leads set next_on = $1 where id = $2', [f.day, id]); return { id: m };
    });
  });
  app.post('/api/leads/:id/send', async (req) => { // "Fix it" is done: send to the Admin again
    const p = me(req), { id } = F.idBox.parse(req.params), body = z.strictObject({ docNote: F.word(300) }).parse(req.body ?? {});
    return h.db.tx(async (q) => {
      await moving(q); const { lead, mode } = await openLead(q, p, id, true);
      if (mode !== 'work' || !lead.back_note) throw new Stop(409, 'This person is not waiting to be fixed.');
      const { papersOk } = await checkBeforeSend(q, id, body.docNote);
      if (!papersOk && body.docNote.trim()) await addEvent(h, q, id, 'file-text', 'amber', 'Missing CIN / DPIIT / GST note', body.docNote.trim());
      await q("update leads set status = 'review', back_note = '', next_on = null where id = $1", [id]); await workDone(h, q, `back:${id}`, p.id); await askAdmin(h, q, lead, p); return { ok: true };
    });
  });
}
export async function member(q: Q, id: number) {
  const [p] = await q("select id, name from people where id = $1 and status = 'active' and 'member' = any(jobs)", [id]);
  if (!p) throw new Stop(409, 'This person cannot take leads.'); return p;
}
