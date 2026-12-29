// Clients: shared pieces first (used by the Admin pages), then the pages of Customer Delight (stage 5).
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Q, Row } from './db.ts';
import { toCsv } from '../shared/calls.ts';
import { CLOSED_HOW, INVESTOR_KINDS, INVESTOR_STATUS, MIS_COLUMNS, STAGE_NAME, STAGES, WARM, WORK_KINDS, type Stage } from '../shared/clients.ts';
import { MINUTE } from '../shared/door.ts';
import { dayName, indiaDay, indiaTime, isDay } from '../shared/days.ts';
import { accessForm, day, idBox, meetForm, pid, word } from '../shared/forms.ts';
import { LEVEL_PAPERS, PAPER_NAME, type PaperKind, type Papers } from '../shared/papers.ts';
import { at, moving, note, onlyComputer, Stop, tell, workDone, type House, type Person } from './house.ts';
import { getPerson } from './door.ts';
import { me } from './inside.ts';
import { addEvent, bookMeeting, recount, story, today } from './leads.ts';
import { sendLetter } from './letters.ts';
import { waits } from './lists.ts';

export const CLIENT_FROM = 'from leads l join clients c on c.lead_id = l.id';
/** Quiet: nothing on FundRaiseo for 30 days (the Admin picks the number), and no closed Roadshow. */
export const QUIET = (since: string) => `(coalesce(c.last_active_at, c.onboarded_at) < ${since}::timestamptz and c.closed_at is null)`;
/** none, asked, running or closed. It runs when both sides signed and somebody helps. */
export const STATE = `case when c.closed_at is not null then 'closed' when c.stage is not null and exists (select 1 from helpers x where x.lead_id = l.id and x.roadshow and x.until_at is null) then 'running' when c.asked_at is not null then 'asked' else 'none' end`;
export const CLIENT = `l.id, l.code, l.name, l.company, l.phone, l.raising, c.profile, c.readiness, c.phases, c.late_steps as late, c.last_active_at as "lastActive", c.onboarded_at as "onboardedAt", c.missing, c.asked_at as "askedAt", c.client_signed_at as "clientSigned", c.we_signed_at as "weSigned", c.stage, c.closed_at as "closedAt", c.closed_how as "closedHow", c.next_says as "nextSays", c.next_on as "nextOn", c.level, c.raising_when as "raisingWhen", c.review, c.sfq, c.fit, c.checks->'steps' as steps,
  coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'roadshow', x.roadshow, 'mis', x.mis) order by x.id) from helpers x join people p on p.id = x.person_id where x.lead_id = l.id and x.until_at is null), '[]') as helpers`;

/** What one person did in one Roadshow, kept as it was on the last day. No phone, no email, no papers. */
export async function lookBack(q: Q, id: number, personId: number, from: string, now: string): Promise<Row> {
  const [stages, meetings, investors, work] = [await q("select at, what, detail from events where lead_id = $1 and at >= $2 and what like 'Roadshow: %' order by at, id limit 60", [id, from]), await q("select m.starts_at as at, m.how, m.outcome, i.name as investor from meetings m left join investors i on i.id = m.investor_id where m.lead_id = $1 and m.starts_at between $2 and $3 and m.status <> 'cancelled' order by m.starts_at desc limit 100", [id, from, now]),
    await q('select status, count(*)::int as n from investors where lead_id = $1 and gone_at is null group by status', [id]), await q("select at, kind, note from calls where lead_id = $1 and person_id = $2 and at >= $3 and job = 'delight' order by at desc limit 100", [id, personId, from])];
  return { stages, meetings, investors: Object.fromEntries(investors.map((x) => [x.status, x.n])), work };
}
type Rights = { roadshow: boolean; mis: boolean; papers: Papers };
const ALL: Rights = { roadshow: true, mis: true, papers: { ...LEVEL_PAPERS.roadshow, letter: 'download' } };
/** May this person work with this client, and with what? The Admin always; Customer Delight only what the Admin gave, for this one client. */
export async function openClient(q: Q, p: Person, id: number, need?: 'roadshow' | 'mis', lock = false): Promise<{ c: Row; can: Rights; admin: boolean; helper: Row | null }> {
  const [c] = await q(`select ${CLIENT}, l.email, l.about, l.sector, l.website, l.linkedin, l.bad_email, l.news_ok, l.owner_id, c.nda_at as "ndaAt", c.papers, ${STATE} as state ${CLIENT_FROM} where l.id = $1 and l.status = 'client'${lock ? ' for update of c' : ''}`, [id]);
  const [helper] = c && p.jobs.includes('delight') ? await q('select * from helpers where lead_id = $1 and person_id = $2 and until_at is null', [id, p.id]) : [], admin = p.jobs.includes('admin');
  if (!c || (!admin && !helper)) throw new Stop(404, 'We cannot find this client, or they are not yours.');
  const can: Rights = admin ? ALL : { roadshow: helper!.roadshow, mis: helper!.mis, papers: helper!.papers };
  if (need && !can[need]) throw new Stop(403, need === 'mis' ? 'The Admin did not give you the Investor MIS of this client.' : 'The Admin did not give you the Roadshow of this client.');
  return { c, can, admin, helper: helper ?? null };
}
const forText = (r: { roadshow: boolean; mis: boolean }) => [r.roadshow && 'Roadshow', r.mis && 'Investor MIS'].filter(Boolean).join(' and ');

/** Gives a client to somebody. One person runs the Roadshow and one keeps the Investor MIS (it can be the same person). */
export async function helpWith(h: House, q: Q, leadId: number, to: Person, r: Rights, by: { id: number; name: string }) {
  const [c] = await q('select l.*, c.asked_at, c.client_signed_at, c.we_signed_at, c.stage, c.closed_at from leads l join clients c on c.lead_id = l.id where l.id = $1 for update of c', [leadId]), now = at(h.now()), before = await q('select x.*, p.name from helpers x join people p on p.id = x.person_id where x.lead_id = $1 and x.until_at is null', [leadId]);
  for (const o of before) {
    if (o.person_id === to.id) { await q('update helpers set until_at = $1 where id = $2', [now, o.id]); continue; }
    const roadshow = o.roadshow && !r.roadshow, mis = o.mis && !r.mis; if (roadshow === o.roadshow && mis === o.mis) continue;
    if (roadshow || mis) await q('update helpers set roadshow = $2, mis = $3 where id = $1', [o.id, roadshow, mis]); else await q('update helpers set until_at = $1 where id = $2', [now, o.id]);
    await tell(h, q, { to: o.person_id, icon: 'gift', title: `${c!.name} is with ${to.name} now`, body: `${forText({ roadshow: o.roadshow && !roadshow, mis: o.mis && !mis })}. ${by.name} changed it.` });
  }
  const same = before.find((o) => o.person_id === to.id); await q('insert into helpers (lead_id, person_id, roadshow, mis, papers, from_at, given_by, seen_at) values ($1,$2,$3,$4,$5,$6,$7,$8)', [leadId, to.id, r.roadshow, r.mis, r.papers, now, by.id, to.id === by.id ? now : null]);
  await addEvent(h, q, leadId, 'gift', 'purple', same ? `${by.name} changed what ${to.name} can do` : `${by.name} gave ${c!.name} to ${to.name}`, forText(r));
  if (r.roadshow) { await workDone(h, q, `road:${leadId}`, by.id); if (c!.closed_at) await q("update clients set closed_at = null, closed_how = '', stage = 'preparation', stage_at = $2 where lead_id = $1", [leadId, now]); else if (!c!.stage && c!.client_signed_at && c!.we_signed_at) await q("update clients set stage = 'preparation', stage_at = $2 where lead_id = $1", [leadId, now]); }
  await workDone(h, q, `help:${leadId}`, null); if (to.id !== by.id) await tell(h, q, { to: to.id, icon: 'gift', urgent: true, title: same ? 'Your access changed' : 'New client for you', body: `${c!.name}: ${forText(r)}, from ${by.name}`, action: 'See', page: `client/${leadId}`, about: `help:${leadId}` });
  if (!same && c!.email && !c!.bad_email) await sendLetter(h, q, c!, 'helper', by, { title: `${to.name} helps you now`, hello: `Hello ${c!.name}!`, lines: [`${to.name} from FundRaiseo helps you with your ${forText(r)}.`, `${to.name} will call you soon.`] }).catch((e) => { if (!(e instanceof Stop)) throw e; });
}
/** Writes one change of the Investor MIS: who, where, before and after. The platform gets it too. */
async function changeInvestor(h: House, q: Q, id: number, by: string, sets: Row, place = 'CRM') {
  const [v] = await q('select * from investors where id = $1 for update', [id]), LABEL: Record<string, string> = { name: 'Name', kind: 'Kind', person: 'Who', reach: 'Email or phone', status: 'Where are we', last_on: 'Last talk', next_step: 'Next step', next_on: 'Next step on' }, cols = Object.keys(sets).filter((k) => LABEL[k] && String(v![k] ?? '') !== String(sets[k] ?? ''));
  if (!cols.length) return false;
  await q(`update investors set ${cols.map((c, i) => `${c} = $${i + 3}`).join(', ')}, updated_at = $2 where id = $1`, [id, at(h.now()), ...cols.map((c) => sets[c])]);
  for (const c of cols) await q('insert into investor_changes (investor_id, at, who, place, field, before, after) values ($1,$2,$3,$4,$5,$6,$7)', [id, at(h.now()), by, place, LABEL[c], String(v![c] ?? ''), String(sets[c] ?? '')]);
  if (place === 'CRM') await toPlatform(h, q, 'investor', { lead: v!.lead_id, investor: id, ...Object.fromEntries(cols.map((c) => [c, sets[c]])) }); return true;
}
/** The platform team still builds the door for this. Until then every change waits in a queue, and nothing is lost. On this computer it counts as sent. */
const toPlatform = (h: House, q: Q, what: string, body: Row) => q('insert into to_platform (at, what, body, sent_at) values ($1,$2,$3,$4)', [at(h.now()), what, JSON.stringify(body), h.local ? at(h.now()) : null]);
const COLS = { Name: 'name', Kind: 'kind', Who: 'person', 'Email or phone': 'reach', 'Where are we': 'status', 'Last talk': 'last_on', 'Next step': 'next_step', 'Next step on': 'next_on' } as Record<string, string>;

const investorForm = z.strictObject({ id: pid.nullable().default(null), name: word(80).pipe(z.string().min(2, 'Please type the name.')), kind: z.enum(INVESTOR_KINDS).default('Fund'), person: word(80), reach: word(120), status: z.enum(INVESTOR_STATUS).default('Not asked yet'), lastOn: day.nullable().default(null), nextStep: word(160), nextOn: day.nullable().default(null) });
const rowForm = z.strictObject({ line: z.number().int(), cells: z.array(z.string().max(300)).max(20) });
/** Looks at one line of a sheet before anything is saved. */
export function readRow(cells: string[]): { row?: Row; bad?: string } {
  const [name = '', kind = '', person = '', reach = '', status = '', last = '', step = '', next = ''] = cells.map((c) => c.trim().replace(/^'(?=[=+\-@])/, '')), of = (list: readonly string[], v: string) => list.find((x) => x.toLowerCase() === v.toLowerCase());
  if (!name) return { bad: 'has no name' }; if (name.length > 80) return { bad: 'has a name that is too long' };
  const toDay = (v: string) => { if (!v) return null; if (isDay(v)) return v; const m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(v), d = m ? `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : ''; return isDay(d) ? d : undefined; }; // 24/12/2026: the day comes first in India
  const k = kind ? of(INVESTOR_KINDS, kind) : 'Fund', s = status ? of(INVESTOR_STATUS, status) : 'Not asked yet', l = toDay(last), n = toDay(next);
  if (!k) return { bad: `has a kind we do not know: ${kind.slice(0, 30)}` }; if (!s) return { bad: `has a status we do not know: ${status.slice(0, 30)}` }; if (l === undefined || n === undefined) return { bad: 'has a day we cannot read. Write it like 24/12/2026' };
  return { row: { name, kind: k, person: person.slice(0, 80), reach: reach.slice(0, 120), status: s, last_on: l, next_step: step.slice(0, 160), next_on: n } };
}

export function clients(app: FastifyInstance, h: House) {
  const q = h.db.q, big = { bodyLimit: 512 * 1024 };
  const list = async (p: Person) => q(`select ${CLIENT}, ${STATE} as state, x.roadshow, x.mis, x.seen_at as "seenAt", x.from_at as "fromAt", ${QUIET('$2')} as quiet, (select count(*) from investors i where i.lead_id = l.id and i.gone_at is null)::int as investors,
    (select count(*) from investors i where i.lead_id = l.id and i.gone_at is null and i.next_step = '' and i.status not in ('Said no','Said yes'))::int as "noStep", (select jsonb_build_object('at', m.starts_at, 'with', i.name, 'how', m.how) from meetings m left join investors i on i.id = m.investor_id where m.lead_id = l.id and m.status = 'booked' and m.starts_at > $3 order by m.starts_at limit 1) as meeting
    ${CLIENT_FROM} join helpers x on x.lead_id = l.id and x.person_id = $1 and x.until_at is null where l.status = 'client' order by x.seen_at is null desc, c.next_on nulls last, l.name`, [p.id, at(h.now() - (await waits(q)).quietClient * 86_400_000), at(h.now() - 60 * MINUTE)]);

  app.get('/api/clients/mine', async (req) => { const p = me(req, 'delight'); return { today: today(h), list: await list(p) }; });
  app.get('/api/clients/today', async (req) => { // everything to do today, in one list
    const p = me(req, 'delight'), t = today(h), mine = await list(p), ids = mine.map((c) => c.id), out: Row[] = [], base = (c: Row) => ({ id: c.id, name: c.name, company: c.company, roadshow: c.roadshow, mis: c.mis });
    const meets = await q("select m.id, m.lead_id, m.starts_at, m.how, m.place, i.name as investor from meetings m left join investors i on i.id = m.investor_id where m.lead_id = any($1) and m.status = 'booked' and india_day(m.starts_at) = $2::date order by m.starts_at", [ids, t]), steps = await q("select id, lead_id, name, next_step, next_on from investors where lead_id = any($1) and gone_at is null and next_step <> '' and next_on <= $2::date and status not in ('Said no','Said yes') order by next_on, id", [ids, t]);
    for (const c of mine) {
      if (!c.seenAt) out.push({ ...base(c), tag: 'New for me', says: `The Admin gave ${c.name.split(' ')[0]} to me: ${forText(c as any)}`, when: 'Just now', act: 'Open', tab: '', rank: 0 });
      for (const m of meets.filter((x) => x.lead_id === c.id)) out.push({ ...base(c), tag: 'Meeting', says: `Meeting${m.investor ? ` with ${m.investor}` : ''}, ${m.how}`, when: indiaTime(m.starts_at), act: m.place.startsWith('http') ? 'Join' : 'Open', link: m.place.startsWith('http') ? m.place : null, tab: 'roadshow', rank: 1, meeting: m.id });
      for (const i of c.mis || c.roadshow ? steps.filter((x) => x.lead_id === c.id && !/^join the meeting$/i.test(x.next_step)) : []) out.push({ ...base(c), tag: c.mis ? 'Investor MIS' : 'Roadshow', says: `${i.next_step}: ${i.name}`, when: i.next_on < t ? `Late, ${dayName(i.next_on, t)}` : 'Today', act: 'Open', tab: c.mis ? 'mis' : 'roadshow', rank: 2 });
      if (c.nextOn && c.nextOn <= t) out.push({ ...base(c), tag: 'Call', says: c.nextSays || `Talk to ${c.name.split(' ')[0]}`, when: c.nextOn < t ? `Late, ${dayName(c.nextOn, t)}` : 'Today', act: 'Call', tab: 'updates', rank: 2 });
      if (c.mis && c.noStep) out.push({ ...base(c), tag: 'Investor MIS', says: `${c.noStep} ${c.noStep === 1 ? 'investor has' : 'investors have'} no next step`, when: 'Today', act: 'Open', tab: 'mis', rank: 3 });
      if (c.late.length && c.roadshow) out.push({ ...base(c), tag: 'Late', says: `Late on FundRaiseo: ${c.late.join(', ')}`, when: 'Today', act: 'Open', tab: '', rank: 4 });
    }
    const [d] = await q("select count(*)::int as n from calls where person_id = $1 and job = 'delight' and india_day(at) = $2::date", [p.id, t]);
    return { list: out.sort((a, b) => a.rank - b.rank), done: d!.n, meetings: meets.length, roadshows: mine.filter((c) => c.roadshow).length, mis: mine.filter((c) => c.mis).length, clients: mine.length };
  });

  // ---- the Roadshows a person has finished. Only their own, and only to look at
  const DONE = "select d.id, l.name, l.company, d.from_at as \"from\", d.closed_at as closed, d.how, d.note, d.stage, d.look from roadshows_done d join leads l on l.id = d.lead_id where d.person_id = $1 and l.status <> 'forgotten'";
  app.get('/api/clients/closed', async (req) => { const p = me(req, 'delight'); return { list: (await q(`${DONE} order by d.closed_at desc, d.id desc limit 500`, [p.id])).map(({ look, note: _, ...d }) => ({ ...d, meetings: (look.meetings ?? []).length, investors: Object.values(look.investors ?? {}).reduce((a: number, n) => a + Number(n), 0) })) }; });
  app.get('/api/clients/closed/:id', async (req) => { const p = me(req, 'delight'), { id } = idBox.parse(req.params), [d] = await q(`${DONE} and d.id = $2`, [p.id, id]); if (!d) throw new Stop(404, 'We cannot find this Roadshow, or it is not yours.'); return d; });

  app.get('/api/clients/:id', async (req) => {
    const p = me(req), { id } = idBox.parse(req.params), { c, can, admin, helper } = await openClient(q, p, id);
    if (helper && !helper.seen_at) { await q('update helpers set seen_at = $1 where id = $2', [at(h.now()), helper.id]); await workDone(h, q, `help:${id}`, p.id); }
    const [last] = await q("select max(at) as at from calls where lead_id = $1 and job <> 'member'", [id]), papers = c.papers as Row[]; delete c.papers;
    const meets = await q('select m.id, m.starts_at as at, m.how, m.place, m.who, m.status, m.outcome, i.name as investor, i.id as "investorId", p.name as by from meetings m left join investors i on i.id = m.investor_id join people p on p.id = m.person_id where m.lead_id = $1 order by m.starts_at desc limit 60', [id]);
    const [n] = await q(`select count(*)::int as all, count(*) filter (where status = any($2))::int as warm, count(*) filter (where status = 'Meeting booked')::int as meetings, count(*) filter (where next_step = '' and status not in ('Said no','Said yes'))::int as "noStep" from investors where lead_id = $1 and gone_at is null`, [id, WARM]);
    const hotRows = await q('select hl.person_id as id, hp.name, hl.note from hot_leads hl join people hp on hp.id = hl.person_id where hl.lead_id = $1 order by hl.created_at', [id]);
    const mineHot = hotRows.some((x) => x.id === p.id);
    return { today: today(h), admin, can, client: { ...c, isHot: mineHot, hotBy: hotRows.map((x) => ({ id: x.id, name: x.name, note: x.note })) }, story: await story(q, id), meetings: meets, investors: n, news: await q('select at, what from news where lead_id = $1 and at > $2 order by at desc limit 12', [id, last?.at ? at(last.at.getTime() - 86_400_000) : '2000-01-01']),
      papers: papers.map((x, i) => ({ n: i, kind: x.kind, name: x.name, info: x.info, at: x.at, can: can.papers[x.kind as PaperKind] ?? 'no' })) };
  });
  app.post('/api/clients/:id/update', async (req) => {
    const p = me(req), { id } = idBox.parse(req.params), f = z.strictObject({ kind: z.enum(WORK_KINDS.map((w) => w[0]) as [string, ...string[]]), note: word(1000).pipe(z.string().min(2, 'Please write a few words.')), nextOn: day.nullable().default(null), nextSays: word(120) }).parse(req.body);
    return h.db.tx(async (q) => {
      await moving(q); const { c, admin } = await openClient(q, p, id, undefined, true); if (f.nextOn && f.nextOn < today(h)) throw new Stop(400, 'Please pick a day from today on.');
      await q('insert into calls (lead_id, person_id, at, job, kind, note, next_on) values ($1,$2,$3,$4,$5,$6,$7)', [id, p.id, at(h.now()), admin && !p.jobs.includes('delight') ? 'admin' : 'delight', f.kind, f.note, f.nextOn]); if (f.kind === 'call') await recount(q, id);
      await q('update clients set next_on = $2, next_says = $3, quiet_told_at = null where lead_id = $1', [id, f.nextOn, f.nextOn ? f.nextSays : '']); await workDone(h, q, `quiet:${id}`, p.id);
      if (!admin) await tell(h, q, { to: 'admins', icon: 'hand-heart', quiet: true, title: `${p.name} worked on ${c.name}`, body: `${WORK_KINDS.find((w) => w[0] === f.kind)?.[1]}: ${f.note.slice(0, 120)}`, action: 'See', page: `client/${id}` });
      return { ok: true };
    });
  });

  // ---- papers stay on FundRaiseo. We only open them, and each time is written down.
  const paper = async (req: any, need: 'look' | 'download') => {
    const p = me(req), { id, n } = z.strictObject({ id: z.coerce.number().int().positive(), n: z.coerce.number().int().min(0).max(500) }).parse(req.params), { c, can } = await openClient(q, p, id), x = (c.papers as Row[])[n]; if (!x) throw new Stop(404, 'This paper is gone.');
    const may = can.papers[x.kind as PaperKind] ?? 'no'; if (may === 'no' || (need === 'download' && may !== 'download')) { await note(h, q, req, p, `Wanted {${c.id}}'s ${x.name}, not allowed`, true, 'paper'); throw new Stop(403, `You cannot ${need === 'look' ? 'open' : 'download'} this. Ask the Admin.`); }
    if (!h.practice) throw new Stop(409, 'FundRaiseo does not give us the files yet. The platform team is building this door.'); // see PLATFORM_TEAM_REQUESTS
    await note(h, q, req, p, `${need === 'look' ? 'Opened' : 'Downloaded'} {${c.id}}'s ${x.name}`, need === 'download', 'paper');
    return { p, c, x, mark: `${p.name} · ${indiaDay(h.now())} ${indiaTime(h.now())}`, pages: [[x.name, c.company], ['The idea', c.about || 'One simple idea, told in one line.'], ['The money', c.raising ? `Wants ${c.raising}` : 'How much, and for what?'], ['The team', `${c.name} and friends`]] as [string, string][], may };
  };
  app.post('/api/clients/:id/papers/:n/open', { config: { rateLimit: { max: 120, timeWindow: 10 * MINUTE } } }, async (req) => { const r = await paper(req, 'look'); return { name: r.x.name, mark: r.mark, pages: r.pages, download: r.may === 'download' }; });
  app.get('/api/clients/:id/papers/:n/file', { config: { rateLimit: { max: 30, timeWindow: 10 * MINUTE } } }, async (req, reply) => { onlyComputer(req); const r = await paper(req, 'download'), { smallPdf } = await import('./pdf.ts'); return reply.type('application/pdf').header('content-disposition', `attachment; filename="${r.c.company.replace(/[^\w ]/g, '')} ${r.x.name.replace(/[^\w ]/g, '')}.pdf"`).send(smallPdf(r.pages, r.mark)); });
  app.post('/api/clients/:id/ask-paper', async (req) => {
    const p = me(req), { id } = idBox.parse(req.params), f = z.strictObject({ kind: z.enum(Object.keys(PAPER_NAME) as [PaperKind, ...PaperKind[]]) }).parse(req.body), { c } = await openClient(q, p, id), about = `paper:${id}:${p.id}:${f.kind}`;
    if (!(await q('select 1 from messages where about = $1 and done_at is null', [about])).length) await tell(h, q, { to: 'admins', icon: 'file-text', tone: 'amber', title: `${p.name} asks for a paper`, body: `${PAPER_NAME[f.kind]} of ${c.name}`, action: 'Look', page: `give/${id}`, about }); return { ok: true };
  });

  // ---- the Roadshow
  app.post('/api/clients/:id/stage', async (req) => {
    const p = me(req), { id } = idBox.parse(req.params), { stage } = z.strictObject({ stage: z.enum(STAGES) }).parse(req.body);
    return h.db.tx(async (q) => { await moving(q); const { c } = await openClient(q, p, id, 'roadshow', true); if (!c.stage || c.closedAt) throw new Stop(409, c.closedAt ? 'This Roadshow is closed.' : 'The Roadshow opens when both sides have signed.'); if (c.stage === stage) return { ok: true };
      await q('update clients set stage = $2, stage_at = $3 where lead_id = $1', [id, stage, at(h.now())]); await addEvent(h, q, id, 'presentation', 'teal', `Roadshow: ${STAGE_NAME[c.stage as Stage]} to ${STAGE_NAME[stage]}`, p.name); return { ok: true }; });
  });
  app.post('/api/clients/:id/close', async (req) => {
    const p = me(req), { id } = idBox.parse(req.params), f = z.strictObject({ how: z.enum(CLOSED_HOW, 'Pick how it ended.'), note: word(300) }).parse(req.body);
    return h.db.tx(async (q) => {
      await moving(q); const { c } = await openClient(q, p, id, 'roadshow', true); if (!c.stage || c.closedAt) throw new Stop(409, 'There is no open Roadshow to close.'); const now = at(h.now());
      await q('update clients set closed_at = $2, closed_how = $3 where lead_id = $1', [id, now, f.how]); await addEvent(h, q, id, 'flag', f.how === 'Money raised' ? 'green' : 'amber', `${p.name} closed the Roadshow: ${f.how}`, f.note);
      for (const x of await q('update helpers set until_at = $1 where lead_id = $2 and roadshow and until_at is null returning person_id', [now, id])) { // the client goes away, the finished Roadshow stays with the person who ran it, to look at
        const [s] = await q("select min(from_at) as at from helpers where lead_id = $1 and person_id = $2 and roadshow and from_at > coalesce((select max(closed_at) from roadshows_done where lead_id = $1), '-infinity'::timestamptz)", [id, x.person_id]), from = at((s?.at ?? new Date(h.now())).getTime());
        const [r] = await q('insert into roadshows_done (lead_id, person_id, from_at, closed_at, how, note, stage, look) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id', [id, x.person_id, from, now, f.how, f.note, c.stage, JSON.stringify(await lookBack(q, id, x.person_id, from, now))]);
        if (x.person_id !== p.id) await tell(h, q, { to: x.person_id, icon: 'presentation', title: `Roadshow closed: ${c.name}`, body: `${f.how}. You find it in your closed Roadshows.`, action: 'See', page: `roadshow/closed/${r!.id}` });
      }
      await q("update meetings set status = 'cancelled', outcome = 'Roadshow closed' where lead_id = $1 and status = 'booked' and starts_at > $2", [id, now]); if (!p.jobs.includes('admin')) await tell(h, q, { to: 'admins', icon: 'presentation', tone: f.how === 'Money raised' ? 'green' : 'amber', title: `Roadshow closed: ${c.name}`, body: `${f.how}, by ${p.name}`, action: 'See', page: 'roadshows/closed' }); return { ok: true };
    });
  });

  // ---- meetings
  app.get('/api/meetings', async (req) => {
    const p = me(req), all = p.jobs.includes('admin') && (req.query as Row).all === '1'; if (!all && !p.jobs.includes('delight')) throw new Stop(403, 'This page is not for your job.');
    return { today: today(h), list: await q(`select m.id, m.starts_at as at, m.how, m.place, m.who, m.status, m.outcome, l.id as "leadId", l.name, l.company, i.name as investor, p.name as by from meetings m join leads l on l.id = m.lead_id left join investors i on i.id = m.investor_id join people p on p.id = m.person_id
      where l.status = 'client' and ($2 or exists (select 1 from helpers x where x.lead_id = l.id and x.person_id = $1 and x.until_at is null)) and m.starts_at > $3 order by m.starts_at desc limit 300`, [p.id, all, at(h.now() - 90 * 86_400_000)]) };
  });
  app.post('/api/clients/:id/meet', { config: { rateLimit: { max: 60, timeWindow: 10 * MINUTE } } }, async (req) => {
    const p = me(req), { id } = idBox.parse(req.params), f = meetForm.parse(req.body);
    return h.db.tx(async (q) => {
      await moving(q); const { c } = await openClient(q, p, id, undefined, true), [inv] = f.investorId ? await q('select * from investors where id = $1 and lead_id = $2 and gone_at is null', [f.investorId, id]) : []; if (f.investorId && !inv) throw new Stop(404, 'We cannot find this investor.');
      const m = await bookMeeting(h, q, p, c, f, inv ?? null); if (inv) await changeInvestor(h, q, inv.id, p.name, { status: 'Meeting booked', next_step: 'Join the meeting', next_on: f.day }); return { id: m };
    });
  });
  app.post('/api/meetings/:id/over', async (req) => {
    const p = me(req), { id } = idBox.parse(req.params), f = z.strictObject({ happened: z.boolean(), outcome: word(200), status: z.enum(INVESTOR_STATUS).nullable().default(null) }).parse(req.body);
    return h.db.tx(async (q) => {
      await moving(q); const [m] = await q("select m.*, i.name as investor from meetings m left join investors i on i.id = m.investor_id where m.id = $1 and m.status = 'booked' for update of m", [id]); if (!m) throw new Stop(409, 'This meeting is over already.'); await openClient(q, p, m.lead_id);
      await q('update meetings set status = $2, outcome = $3 where id = $1', [id, f.happened ? 'done' : 'cancelled', f.outcome]); await addEvent(h, q, m.lead_id, 'video', f.happened ? 'green' : 'amber', f.happened ? `They met${m.investor ? `: ${m.investor}` : ''}` : `Meeting cancelled${m.investor ? `: ${m.investor}` : ''}`, f.outcome);
      if (m.investor_id) await changeInvestor(h, q, m.investor_id, p.name, { status: f.status ?? (f.happened ? 'Interested' : 'Not asked yet'), next_step: '', next_on: null, ...(f.happened ? { last_on: indiaDay(m.starts_at.getTime()) } : {}) }); return { ok: true };
    });
  });

  // ---- the Investor MIS: the CRM and FundRaiseo keep the same list
  app.get('/api/clients/:id/mis', async (req) => {
    const p = me(req), { id } = idBox.parse(req.params); await openClient(q, p, id, 'mis'); const [w] = await q("select count(*)::int as n from to_platform where sent_at is null and (body->>'lead')::bigint = $1", [id]);
    return { today: today(h), waiting: w!.n, list: await q('select id, name, kind, person, reach, status, last_on as "lastOn", next_step as "nextStep", next_on as "nextOn", by_team as "byTeam", by_name as "byName" from investors where lead_id = $1 and gone_at is null order by next_on nulls last, updated_at desc, id', [id]) };
  });
  const addInvestor = async (q: Q, leadId: number, r: Row, p: Person) => { const [v] = await q('insert into investors (lead_id, name, kind, person, reach, status, last_on, next_step, next_on, by_team, by_name, created_at, updated_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,true,$10,$11,$11) returning id', [leadId, r.name, r.kind, r.person, r.reach, r.status, r.last_on, r.next_step, r.next_on, p.name, at(h.now())]); await q("insert into investor_changes (investor_id, at, who, place, field, before, after) values ($1,$2,$3,'CRM','Added','',$4)", [v!.id, at(h.now()), p.name, r.status]); await toPlatform(h, q, 'investor added', { lead: leadId, investor: v!.id, ...r }); return v!.id; };
  app.post('/api/clients/:id/mis', async (req) => {
    const p = me(req), { id } = idBox.parse(req.params), f = investorForm.parse(req.body), r = { name: f.name, kind: f.kind, person: f.person, reach: f.reach, status: f.status, last_on: f.lastOn, next_step: f.nextStep, next_on: f.nextOn };
    return h.db.tx(async (q) => {
      await moving(q); await openClient(q, p, id, 'mis', true); const [twin] = await q('select id from investors where lead_id = $1 and lower(name) = lower($2) and gone_at is null and id <> $3', [id, f.name, f.id ?? 0]); if (twin) throw new Stop(409, `${f.name} is in this list already.`, { box: 'name' });
      if (f.id) { if (!(await q('select 1 from investors where id = $1 and lead_id = $2 and gone_at is null', [f.id, id])).length) throw new Stop(404, 'We cannot find this investor.'); await changeInvestor(h, q, f.id, p.name, r); return { id: f.id }; } return { id: await addInvestor(q, id, r, p) };
    });
  });
  const inv = z.strictObject({ id: z.coerce.number().int().positive(), inv: z.coerce.number().int().positive() });
  app.post('/api/clients/:id/mis/:inv/remove', async (req) => { const p = me(req), x = inv.parse(req.params); return h.db.tx(async (q) => { await moving(q); await openClient(q, p, x.id, 'mis', true); const [v] = await q('update investors set gone_at = $3 where id = $1 and lead_id = $2 and gone_at is null returning name', [x.inv, x.id, at(h.now())]); if (v) { await q("insert into investor_changes (investor_id, at, who, place, field, before, after) values ($1,$2,$3,'CRM','Removed',$4,'')", [x.inv, at(h.now()), p.name, v.name]); await toPlatform(h, q, 'investor removed', { lead: x.id, investor: x.inv }); } return { ok: true }; }); });
  app.get('/api/clients/:id/mis/:inv/history', async (req) => { const p = me(req), x = inv.parse(req.params); await openClient(q, p, x.id, 'mis'); const [v] = await q('select name from investors where id = $1 and lead_id = $2', [x.inv, x.id]); if (!v) throw new Stop(404, 'We cannot find this investor.'); return { name: v.name, list: await q('select id, at, who, place, field, before, after from investor_changes where investor_id = $1 order by at desc, id desc limit 200', [x.inv]) }; });
  app.post('/api/mis/changes/:id/back', async (req) => {
    const p = me(req), { id } = idBox.parse(req.params);
    return h.db.tx(async (q) => { await moving(q); const [c] = await q('select x.*, i.lead_id, i.gone_at from investor_changes x join investors i on i.id = x.investor_id where x.id = $1', [id]); if (!c) throw new Stop(404, 'This line is gone.'); await openClient(q, p, c.lead_id, 'mis', true); const col = COLS[c.field]; if (!col || c.gone_at) throw new Stop(409, 'This line cannot be put back.');
      if (col === 'name' && (await q('select 1 from investors where lead_id = $1 and lower(name) = lower($2) and gone_at is null and id <> $3', [c.lead_id, c.before, c.investor_id])).length) throw new Stop(409, `${c.before} is in this list already.`); await changeInvestor(h, q, c.investor_id, p.name, { [col]: c.before || (col.endsWith('_on') ? null : '') }); return { ok: true }; });
  });
  app.get('/api/clients/:id/mis.csv', { config: { rateLimit: { max: 30, timeWindow: 10 * MINUTE } } }, async (req, reply) => {
    onlyComputer(req); const p = me(req), { id } = idBox.parse(req.params), { c } = await openClient(q, p, id, 'mis'), empty = (req.query as Row).empty === '1', rows = empty ? [] : await q('select * from investors where lead_id = $1 and gone_at is null order by name', [id]); if (!empty) await note(h, q, req, p, `Downloaded {${c.id}}'s Investor MIS`, true, 'paper');
    return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${empty ? 'Empty investor sheet' : `${c.company.replace(/[^\w ]/g, '')} investors`}.csv"`).send(toCsv([[...MIS_COLUMNS], ...rows.map((r) => [r.name, r.kind, r.person, r.reach, r.status, r.last_on, r.next_step, r.next_on])]));
  });
  app.post('/api/clients/:id/mis/send-sheet', async (req) => {
    const p = me(req), { id } = idBox.parse(req.params); return h.db.tx(async (q) => { const { c } = await openClient(q, p, id, 'mis'); await sendLetter(h, q, c, 'investors', p, { title: 'Your list of investors', hello: `Hello ${c.name}!`, lines: ['Please write down the investors you know, or the ones you talk to already.', 'You can do it on FundRaiseo: open Investor MIS and press Add.', `${p.name} sees it at once.`], button: { words: 'Open my page', link: 'https://fundraiseo.com' } }); return { ok: true }; });
  });
  const rowsForm = z.strictObject({ rows: z.array(rowForm).max(1000, 'Please bring 1,000 lines or fewer.'), useNew: z.array(z.string().max(80)).max(1000).default([]) });
  const look = async (q: Q, id: number, rows: { line: number; cells: string[] }[]) => {
    const have = new Map((await q('select id, lower(name) as n from investors where lead_id = $1 and gone_at is null', [id])).map((r) => [r.n, r.id])), seen = new Set<string>();
    return rows.filter((r) => r.cells.some((c) => c.trim())).map((r) => { const x = readRow(r.cells), key = x.row?.name.toLowerCase(); if (!x.row) return { line: r.line, state: 'bad' as const, says: `Line ${r.line} ${x.bad}`, name: (r.cells[0] ?? '').slice(0, 80), kind: (r.cells[1] ?? '').slice(0, 40) }; if (seen.has(key)) return { line: r.line, state: 'bad' as const, says: `Line ${r.line} is in the file two times`, name: x.row.name, kind: x.row.kind }; seen.add(key); return { line: r.line, state: have.has(key) ? ('known' as const) : ('new' as const), says: have.has(key) ? 'Already in the list' : 'New', name: x.row.name, kind: x.row.kind, row: x.row, id: have.get(key) }; });
  };
  app.post('/api/clients/:id/mis/check', big, async (req) => { const p = me(req), { id } = idBox.parse(req.params), f = rowsForm.parse(req.body); await openClient(q, p, id, 'mis'); return { list: (await look(q, id, f.rows)).map(({ row: _r, id: _i, ...x }: any) => x) }; });
  app.post('/api/clients/:id/mis/save', big, async (req) => {
    const p = me(req), { id } = idBox.parse(req.params), f = rowsForm.parse(req.body), use = new Set(f.useNew.map((n) => n.toLowerCase()));
    return h.db.tx(async (q) => { await moving(q); await openClient(q, p, id, 'mis', true); let added = 0, changed = 0; for (const x of (await look(q, id, f.rows)) as Row[]) { if (x.state === 'new') { await addInvestor(q, id, x.row, p); added++; } if (x.state === 'known' && use.has(x.name.toLowerCase()) && (await changeInvestor(h, q, x.id, p.name, x.row))) changed++; } if (added || changed) await addEvent(h, q, id, 'table-2', 'teal', `${p.name} brought in a sheet of investors`, `${added} new, ${changed} changed`); return { added, changed }; });
  });

  // ---- the Admin: who asked, who runs it, who is quiet
  app.get('/api/admin/roadshows', async (req) => { me(req, 'admin'); const rows = await q(`select ${CLIENT}, ${STATE} as state, (select jsonb_build_object('at', m.starts_at, 'with', i.name) from meetings m left join investors i on i.id = m.investor_id where m.lead_id = l.id and m.status = 'booked' and m.starts_at > $1 order by m.starts_at limit 1) as meeting, (select string_agg(p.name, ', ' order by p.name) from roadshows_done d join people p on p.id = d.person_id where d.lead_id = l.id and d.closed_at = c.closed_at) as "ranBy" ${CLIENT_FROM} where l.status = 'client' and (c.asked_at is not null or c.stage is not null or c.closed_at is not null or exists (select 1 from helpers x where x.lead_id = l.id and x.until_at is null)) order by c.asked_at desc nulls last, l.name`, [at(h.now() - 60 * MINUTE)]); return { list: rows }; });
  app.get('/api/admin/give/:id', async (req) => {
    const p = me(req, 'admin'), { id } = idBox.parse(req.params), { c } = await openClient(q, p, id); delete c.papers;
    return { client: c, now: await q('select x.person_id as id, p.name, x.roadshow, x.mis, x.papers, x.from_at as since from helpers x join people p on p.id = x.person_id where x.lead_id = $1 and x.until_at is null order by x.id', [id]), people: await q("select p.id, p.name, p.papers, (select count(*) from helpers x join clients c on c.lead_id = x.lead_id where x.person_id = p.id and x.until_at is null and x.roadshow and c.closed_at is null)::int as roadshows, (select count(*) from helpers x where x.person_id = p.id and x.until_at is null)::int as clients from people p where p.status = 'active' and 'delight' = any(p.jobs) order by roadshows, clients, p.name") };
  });
  app.post('/api/admin/give/:id', async (req) => {
    const p = me(req, 'admin'), { id } = idBox.parse(req.params), f = z.strictObject({ personId: pid, roadshow: z.boolean(), mis: z.boolean(), papers: accessForm.shape.papers }).parse(req.body); if (!f.roadshow && !f.mis) throw new Stop(400, 'Tick Roadshow, Investor MIS, or both.');
    return h.db.tx(async (q) => { await moving(q); await openClient(q, p, id); const to = await getPerson(q, f.personId); if (!to || to.status !== 'active' || !to.jobs.includes('delight')) throw new Stop(409, 'This person cannot take clients. Give them the Customer Delight job first.'); await helpWith(h, q, id, to, f, p); for (const x of await q("select about from messages where about like $1 and done_at is null", [`paper:${id}:${to.id}:%`])) await workDone(h, q, x.about, p.id); return { ok: true }; });
  });
  app.post('/api/admin/give/:id/stop', async (req) => {
    const p = me(req, 'admin'), { id } = idBox.parse(req.params), f = z.strictObject({ personId: pid }).parse(req.body);
    return h.db.tx(async (q) => { const { c } = await openClient(q, p, id), [x] = await q('update helpers set until_at = $1 where lead_id = $2 and person_id = $3 and until_at is null returning *', [at(h.now()), id, f.personId]); if (!x) throw new Stop(409, 'This person does not have the client any more.'); const who = (await getPerson(q, f.personId))!; await addEvent(h, q, id, 'lock', 'amber', `${p.name} stopped ${who.name}'s access`, ''); await workDone(h, q, `help:${id}`, p.id); if (who.id !== p.id) await tell(h, q, { to: who.id, icon: 'lock', tone: 'amber', title: `${c.name} is not with you any more`, body: `${p.name} stopped the access.` }); await note(h, q, req, p, `Stopped ${who.name}'s access to {${c.id}}`, false, 'change'); return { ok: true }; });
  });
  app.get('/api/admin/quiet', async (req) => {
    me(req, 'admin'); const w = await waits(q), rows = await q(`select ${CLIENT}, l.bad_email as "badEmail", l.email is not null as "hasEmail", ${QUIET('$1')} as quiet ${CLIENT_FROM} where l.status = 'client' and c.closed_at is null and (${QUIET('$1')} or cardinality(c.late_steps) > 0) order by coalesce(c.last_active_at, c.onboarded_at)`, [at(h.now() - w.quietClient * 86_400_000)]); return { today: today(h), days: w.quietClient, list: rows };
  });
}
/** Every day: a client who went quiet is told to the Admins one time. When the client comes back, the message goes away. */
export async function tellQuiet(h: House) {
  const w = await waits(h.db.q), since = at(h.now() - w.quietClient * 86_400_000);
  await h.db.tx(async (q) => {
    for (const c of await q(`select l.id ${CLIENT_FROM} where c.quiet_told_at is not null and (not ${QUIET('$1')} or l.status <> 'client')`, [since])) { await q('update clients set quiet_told_at = null where lead_id = $1', [c.id]); await workDone(h, q, `quiet:${c.id}`, null); }
    const fresh = await q(`select l.id, l.name, l.company, c.last_active_at, c.late_steps ${CLIENT_FROM} where l.status = 'client' and c.quiet_told_at is null and ${QUIET('$1')} order by c.last_active_at limit 500`, [since]); if (!fresh.length) return;
    await q('update clients set quiet_told_at = $1 where lead_id = any($2)', [at(h.now()), fresh.map((c) => c.id)]);
    if (fresh.length > 5) await tell(h, q, { to: 'admins', icon: 'moon', tone: 'amber', title: `${fresh.length} clients are quiet`, body: `Nothing for ${w.quietClient} days or more.`, action: 'Look', page: 'clients/quiet' });
    else for (const c of fresh) await tell(h, q, { to: 'admins', icon: 'moon', tone: 'amber', title: `${c.name} is quiet`, body: `${c.company}. Nothing for ${w.quietClient} days or more.`, action: 'Look', page: 'clients/quiet', about: `quiet:${c.id}` });
  });
}
