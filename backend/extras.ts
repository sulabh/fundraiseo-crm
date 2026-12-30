// Stage 6: Emails, Send to many, Marketing, Feedback, Data health, and forgetting a person for good.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Q, Row } from './db.ts';
import { LETTERS_A_DAY, letterById } from '../shared/letters.ts';
import { HOUR, MINUTE } from '../shared/door.ts';
import { codeBox, idBox, pid, word } from '../shared/forms.ts';
import { at, note, onlyComputer, setting, Stop, tell, workDone, type House } from './house.ts';
import { USED, useCode, WRONG_CODE } from './door.ts';
import { me } from './inside.ts';
import { recount, today } from './leads.ts';
import { cannot, letterState, sendLetter, sentToday } from './letters.ts';
import { waits } from './lists.ts';
import { PIPES, ready } from './connect.ts';
import { CLIENT_FROM, QUIET } from './clients.ts';

const slow = (max: number) => ({ config: { rateLimit: { max, timeWindow: 10 * MINUTE } } });
const MAIL = 'm.id, m.kind, m.created_at as at, m.status, m.opened_at, m.clicked_at, m.back_at, coalesce(l.name, m.to_email) as name, l.id as "leadId", l.status as "leadStatus", p.name as by from mails m left join leads l on l.id = m.lead_id left join people p on p.id = m.by_person';
const seen = (list: Row[]) => list.map(({ opened_at, clicked_at, back_at, ...m }) => ({ ...m, state: letterState({ ...m, opened_at, clicked_at, back_at }) }));
const COUNTS = 'count(*)::int as sent, count(*) filter (where m.opened_at is not null or m.clicked_at is not null)::int as opened, count(*) filter (where m.clicked_at is not null)::int as clicked, count(*) filter (where m.back_at is not null)::int as back';

export function extras(app: FastifyInstance, h: House) {
  const q = h.db.q;
  // ---------------- emails
  app.get('/api/mails/mine', async (req) => {
    const p = me(req), mine = "m.lead_id is not null and (m.by_person = $1 or l.owner_id = $1 or l.brought_by = $1 or exists (select 1 from helpers x where x.lead_id = l.id and x.person_id = $1 and x.until_at is null))";
    return { counts: (await q(`select ${COUNTS} from mails m left join leads l on l.id = m.lead_id where ${mine}`, [p.id]))[0], list: seen(await q(`select ${MAIL} where ${mine} order by m.id desc limit 200`, [p.id])) };
  });
  app.get('/api/admin/mails', async (req) => {
    me(req, 'admin'); const from = at(h.now() - 30 * 24 * HOUR);
    return { counts: (await q(`select ${COUNTS} from mails m where m.lead_id is not null and m.created_at > $1`, [from]))[0], today: await sentToday(h, q), most: LETTERS_A_DAY, stops: (await q("select count(*)::int as n from leads where not news_ok and status <> 'forgotten'"))[0]!.n, bad: await q("select id, name, email, status from leads where bad_email and status in ('open','review','client') order by name limit 100"), list: seen(await q(`select ${MAIL} where m.lead_id is not null order by m.id desc limit 300`)) };
  });
  // Send to many: first look, then send. Only on a computer, only an Admin.
  const manyForm = z.strictObject({ who: z.enum(['clients', 'open', 'quiet', 'pick']), ids: z.array(pid).max(1000).default([]), letter: z.string().max(40), will: z.number().int().min(0).optional() });
  const chosen = async (q: Q, f: z.infer<typeof manyForm>) => {
    const w = await waits(q), sql = { clients: "select l.* from leads l where l.status = 'client'", open: "select l.* from leads l where l.status = 'open'", quiet: "select l.* from leads l where l.status = 'open' and lead_colour(l.calls, l.last_call_at, l.last_result, l.missed, l.next_on, $1::date, $2::int) = 'quiet'", pick: "select l.* from leads l where l.status in ('open','client') and l.id = any($1)" }[f.who];
    const k = letterById(f.letter); if (!k) throw new Stop(400, 'Pick a letter.'); const list = await q(`${sql} order by l.id`, f.who === 'quiet' ? [today(h), w.quietLead] : f.who === 'pick' ? [f.ids] : []), had = new Set((await q("select lead_id from mails where kind = $1 and lead_id is not null and created_at > $2", [k.name, at(h.now() - 20 * HOUR)])).map((m) => m.lead_id));
    const why = (l: Row) => cannot(l, k) || (had.has(l.id) ? 'has it already' : ''), go = list.filter((l) => !why(l)), left = LETTERS_A_DAY - (await sentToday(h, q)), n = (x: string) => list.filter((l) => why(l) === x).length;
    return { k, go, sum: { chosen: list.length, stop: n('said stop'), bad: n('bad address'), none: n('no email'), had: n('has it already'), will: Math.min(go.length, left), left } };
  };
  app.post('/api/admin/many/check', async (req) => { me(req, 'admin'); const { sum, go } = await chosen(q, manyForm.parse(req.body)); return { ...sum, names: go.slice(0, 5).map((l) => l.name) }; });
  app.post('/api/admin/many/test', slow(10), async (req) => { const p = me(req, 'admin'), f = z.strictObject({ letter: z.string().max(40) }).parse(req.body), k = letterById(f.letter); if (!k) throw new Stop(400, 'Pick a letter.'); const { post } = await import('./house.ts'); await post(h, q, p.email, 'test', { title: `Test: ${k.title}`, hello: `Hello ${p.name}!`, lines: k.lines, ...(k.button ? { button: { words: k.button, link: 'https://fundraiseo.com' } } : {}), ...(k.news ? { foot: 'You do not want adverts from us? Press here to stop.' } : {}) }); return { ok: true }; });
  app.post('/api/admin/many/send', slow(10), async (req) => {
    const p = me(req, 'admin'), f = manyForm.parse(req.body); onlyComputer(req);
    return h.db.tx(async (q) => {
      await q('lock table mails in share row exclusive mode'); const { sum, go, k } = await chosen(q, f); if (!sum.will) throw new Stop(409, sum.left > 0 ? 'Nobody can get this letter.' : `We sent ${LETTERS_A_DAY} letters today. Try again tomorrow.`); if (f.will !== sum.will) throw new Stop(409, `Something changed: ${sum.will} people would get it now. Please look again.`);
      for (const l of go.slice(0, sum.will)) await sendLetter(h, q, l, k.id, p); await note(h, q, req, p, `Sent "${k.name}" to ${sum.will} people`, true, 'change'); return { sent: sum.will };
    });
  });

  // ---------------- marketing: money and what it brought. Every advert that a lead came from is in the list.
  app.get('/api/admin/marketing', async (req) => {
    me(req, 'admin'); await q("insert into adverts (source, name, updated_at) select distinct l.source, l.campaign, $1::timestamptz from leads l where l.campaign <> '' on conflict (source, name) do nothing", [at(h.now())]);
    const list = await q(`select a.id, a.source, coalesce(w.name, a.source) as "sourceName", a.name, a.spent, a.updated_at as at, (select count(*) from leads l where l.source = a.source and l.campaign = a.name and l.status not in ('asked','forgotten','joined'))::int as came, (select count(*) from leads l where l.source = a.source and l.campaign = a.name and l.status = 'client')::int as joined from adverts a left join words w on w.kind = 'source' and w.code = a.source order by a.spent desc, came desc, a.name limit 300`);
    return { list, auto: { meta: h.practice || !!h.env.META_AD_ACCOUNT, linkedin: h.practice } };
  });
  app.post('/api/admin/marketing', async (req) => { const p = me(req, 'admin'), f = z.strictObject({ id: pid, spent: z.number().min(0).max(1e9) }).parse(req.body), [a] = await q('update adverts set spent = $2, updated_at = $3 where id = $1 returning name', [f.id, f.spent, at(h.now())]); if (!a) throw new Stop(404, 'We cannot find this advert.'); await note(h, q, req, p, `Money for the advert "${a.name}": ${f.spent}`, false, 'change'); return { ok: true }; });

  // ---------------- feedback
  app.get('/api/feedback', async (req) => { me(req); return { list: await q('select f.id, f.words, f.status, f.answer, f.at, p.name as by from feedback f join people p on p.id = f.person_id order by array_position(array[\'new\',\'looking\',\'doing\',\'done\'], f.status), f.id desc limit 300') }; });
  app.post('/api/feedback', slow(20), async (req) => { const p = me(req), f = z.strictObject({ words: word(500).pipe(z.string().min(3, 'Please write a few words.')) }).parse(req.body); await q('insert into feedback (person_id, words, at) values ($1,$2,$3)', [p.id, f.words, at(h.now())]); if (!p.jobs.includes('admin')) await tell(h, q, { to: 'admins', icon: 'message-circle', title: `An idea from ${p.name}`, body: f.words.slice(0, 80), action: 'Look', page: 'all-feedback' }); return { ok: true }; });
  app.post('/api/admin/feedback/:id', async (req) => { const p = me(req, 'admin'), { id } = idBox.parse(req.params), f = z.strictObject({ status: z.enum(['new', 'looking', 'doing', 'done']), answer: word(300) }).parse(req.body); const [x] = await q('update feedback set status = $2, answer = $3, changed_at = $4 where id = $1 returning person_id, words', [id, f.status, f.answer, at(h.now())]); if (!x) throw new Stop(404, 'This idea is gone.'); if (x.person_id !== p.id) await tell(h, q, { to: x.person_id, icon: 'message-circle', tone: f.status === 'done' ? 'green' : 'purple', title: { new: 'We read your idea', looking: 'We are looking at your idea', doing: 'We are doing your idea', done: 'Your idea is done' }[f.status], body: f.answer || x.words.slice(0, 80), action: 'See', page: 'feedback' }); return { ok: true }; });

  // ---------------- data health
  app.get('/api/admin/health', async (req) => { me(req, 'admin'); return { ...((await q('select at, results from health order by id desc limit 1'))[0] ?? { at: null, results: [] }), reading: await lastReading(q), copy: await setting<Row | null>(q, 'copy', null) }; });
  app.post('/api/admin/health', slow(20), async (req) => { me(req, 'admin'); return checkHealth(h); });

  app.get('/api/admin/old/:id', async (req) => { // one lead as it was in the old Google Sheet
    me(req, 'admin'); const { id } = idBox.parse(req.params), rows = await q("select o.book, o.tab, o.line, o.code, o.cells, h.cells as heads from old_sheet o join lead_codes k on k.code = o.code join leads l on l.id = k.lead_id join lateral (select cells from old_sheet x where x.book = o.book and x.tab = o.tab order by x.line limit 1) h on true where (l.id = $1 or l.joined_into = $1) and l.status <> 'forgotten' and o.tab in ('Leads','Rejected Leads') order by l.id <> $1, o.tab, o.line", [id]);
    return { list: rows.map((r) => ({ tab: r.tab, line: r.line, code: r.code, boxes: (r.cells as string[]).map((v, i) => [String(r.heads[i] ?? ''), String(v ?? '')]).filter(([k, v]) => k && v && !/JSON/.test(k!)) })) };
  });
  app.get('/api/admin/no-phone', async (req) => { me(req, 'admin'); return { list: await q("select l.id, l.code, l.name, l.company, o.name as owner from leads l left join people o on o.id = l.owner_id where l.phone is null and l.status in ('open','review','client') order by l.name limit 500") }; });

  // ---------------- forget a person for good (DPDP: somebody asks us to delete them)
  app.get('/api/admin/forget/:id', async (req) => { me(req, 'admin'); const { id } = idBox.parse(req.params), [l] = await q("select id, code, name, company, status, (select count(*) from calls c where c.lead_id = l.id)::int as calls from leads l where id = $1 and status not in ('joined','forgotten')", [id]); if (!l) throw new Stop(404, 'We cannot find this person.'); return l; });
  app.post('/api/admin/forget/:id', slow(10), async (req) => {
    const p = me(req, 'admin'), { id } = idBox.parse(req.params), f = z.strictObject({ why: word(200).pipe(z.string().min(3, 'Please write why.')), code: codeBox }).parse(req.body); onlyComputer(req as FastifyRequest);
    const [l] = await q("select id, code, name from leads where id = $1 and status not in ('joined','forgotten')", [id]); if (!l) throw new Stop(404, 'We cannot find this person.'); const r = await useCode(h, q, p.id, p.phone_key!, f.code); if (r !== 'ok') { if (r === 'wrong') await note(h, q, req, p, 'Wrong phone code', true); throw new Stop(400, r === 'used' ? USED : WRONG_CODE); }
    await h.db.tx(async (q) => { const ids = (await q('select id from leads where id = $1 or joined_into = $1', [id])).map((x) => x.id); for (const x of ids) { await wipe(q, x); await q('insert into forgotten (lead_id, at, by_name, why) values ($1,$2,$3,$4) on conflict (lead_id) do nothing', [x, at(h.now()), p.name, x === id ? f.why : 'Was joined with this person']); } await note(h, q, req, p, `Forgot a person for good: Lead ID ${l.code}`, true, 'change'); });
    return { ok: true };
  });
}
/** Takes away everything that says who this person was. The number, the days and the numbers of calls stay, without a name. */
export async function wipe(q: Q, id: number) {
  const [old] = await q('select name from leads where id = $1', [id]), names = [old?.name, ...(await q("select clean->>'name' as n from intake where lead_id = $1 or id in (select intake_id from twins where lead_a = $1 and status <> 'different')", [id])).map((x) => x.n)].filter((n): n is string => !!n && n.length > 3 && n !== 'Forgotten');
  for (const n of names) { // the name can also be in a message to somebody, or in the story of another person
    await q("delete from messages where position($1 in title || ' ' || body) > 0", [n]); await q("update leads set about = replace(about, $1, 'somebody') where position($1 in about) > 0", [n]); await q("update events set what = replace(what, $1, 'somebody'), detail = replace(detail, $1, 'somebody') where position($1 in what || detail) > 0", [n]);
  }
  await q(`delete from old_sheet o using (select array(select code from lead_codes where lead_id = $1) as codes, array(select x from (select email as x from leads where id = $1 union select right(regexp_replace(phone, '\\D', '', 'g'), 10) from leads where id = $1 union select case kind when 'phone' then right(regexp_replace(value, '\\D', '', 'g'), 10) else value end from also_known where lead_id = $1 union select platform_ref from clients where lead_id = $1 union select name from leads where id = $1 and name like '% %') y where length(x) >= 6) as marks) m
    where o.code = any(m.codes) or exists (select 1 from unnest(m.marks) x where position(lower(x) in lower(o.cells::text)) > 0 or position(x in regexp_replace(o.cells::text, '[ ()+-]', '', 'g')) > 0)`, [id]); // the lines of the old Google Sheet too
  await q("insert into forgotten_accounts select encode(sha256(convert_to('platform:' || x.ref, 'UTF8')), 'hex') from (select platform_ref as ref from clients where lead_id = $1 union select value from also_known where lead_id = $1 and kind = 'platform' union select clean->'platform'->>'ref' from intake where lead_id = $1 and source = 'platform') x where x.ref is not null on conflict do nothing", [id]); // the next sync does not bring the person back
  await q("update leads set status = 'forgotten', name = 'Forgotten', company = '', email = null, phone = null, phone_raw = '', met_at = '', about = '', sector = '', raising = '', website = '', linkedin = '', back_note = '', reject_note = '', next_on = null, news_ok = false where id = $1", [id]);
  await q("update calls set note = '', next_on = null where lead_id = $1", [id]); for (const t of ['events', 'news']) await q(`delete from ${t} where lead_id = $1`, [id]);
  await q("update mails set to_email = '', subject = '', letter = '{}', stop_key = null, error = '', message_id = null, status = case when status = 'waiting' then 'failed' else status end where lead_id = $1", [id]);
  await q("update intake set raw = '{}', clean = '{\"forgotten\":true}', why = '', status = 'ignored' where lead_id = $1 or id in (select intake_id from twins where lead_a = $1 and status <> 'different')", [id]); for (const t of ['also_known', 'consents']) await q(`delete from ${t} where lead_id = $1`, [id]); await q('delete from roadshows_done where lead_id = $1', [id]); await q("update twins set undo = null, status = case when status = 'waiting' then 'ignored' else status end where lead_a = $1 or lead_b = $1", [id]);
  await q("update meetings set place = '', who = '', outcome = '', status = case when status = 'booked' then 'cancelled' else status end where lead_id = $1", [id]); await q('update helpers set until_at = now() where lead_id = $1 and until_at is null', [id]); await q("update investor_changes set who = '', before = '', after = '' where investor_id in (select id from investors where lead_id = $1)", [id]); await q("update investors set name = 'Forgotten ' || id, person = '', reach = '', next_step = '', next_on = null, by_name = '', gone_at = coalesce(gone_at, now()) where lead_id = $1", [id]);
  await q("update clients set platform_ref = null, phases = '[]', late_steps = '{}', papers = '[]', next_says = '', next_on = null, missing = '{}', checks = '{}', level = '', raising_when = '', review = '', sfq = null, fit = null where lead_id = $1", [id]); await q("delete from to_platform where (body->>'lead')::bigint = $1", [id]); await q("delete from messages where page ~ ('^(lead|client|check|give)/' || $1::text || '(/|$)') or about ~ ('^[a-z]+:' || $1::text || '(:|$)') and split_part(about, ':', 1) in ('lead','asked','check','back','road','help','quiet','see','paper')", [id]);
}

export type Check = { ok: boolean; title: string; text: string; page?: string };
/** The last reading of the Google Sheet: the count list, and where the lines are that want a look. */
async function lastReading(q: Q) {
  const [r] = await q('select read_at as "readAt", in_at as "inAt", counts from readings order by id desc limit 1');
  if (!r) return null;
  const counts = Array.isArray(r.counts) ? { counts: r.counts, look: [] } : (r.counts ?? { counts: [], look: [] });
  const look = Array.isArray(counts.look) ? (counts.look as Row[]) : [];
  const codes = look.flatMap((x) => (Array.isArray(x.codes) ? (x.codes as string[]) : [])).flatMap((c) => String(c).match(/\d{8}[A-Z]+\d+/g) ?? []);
  const ids = codes.length ? Object.fromEntries((await q('select k.code, coalesce(l.joined_into, l.id) as id from lead_codes k join leads l on l.id = k.lead_id where k.code = any($1)', [codes])).map((x) => [x.code, x.id])) : {};
  return { ...r, counts: { counts: Array.isArray(counts.counts) ? counts.counts : [], look }, ids };
}
/** The doctor for our lists. It fixes what it can count again, and shows the rest. */
export async function checkHealth(h: House): Promise<{ at: string; results: Check[] }> {
  const q = h.db.q, one = async (s: string, p: unknown[] = []) => (await q(s, p))[0]!, out: Check[] = [], add = (ok: boolean, title: string, good: string, bad = good, page?: string) => out.push({ ok, title, text: ok ? good : bad, ...(ok || !page ? {} : { page }) });
  // somebody was forgotten, and an old safe copy brought them back: forget them again
  const again = await q("select f.lead_id from forgotten f join leads l on l.id = f.lead_id where l.status <> 'forgotten'"); for (const f of again) await h.db.tx((q) => wipe(q, f.lead_id)); if (again.length) add(false, 'Forgotten people stay forgotten', '', `${again.length} came back with an old copy. We forgot them again.`);
  const two = (await one("select count(*)::int as n from (select phone from leads where phone is not null and status not in ('joined','forgotten') group by phone having count(*) > 1 union all select email from leads where email is not null and status not in ('joined','forgotten') group by email having count(*) > 1) x")).n; add(!two, 'Every person is in the list one time', 'No phone and no email is used two times', `${two} phones or emails are used two times`, 'duplicates/list');
  const wrong = await q("select l.id from leads l where l.status not in ('joined','forgotten') and l.calls <> (select count(*) from calls c join leads x on x.id = c.lead_id where (x.id = l.id or x.joined_into = l.id) and is_call(c.kind, c.result))::int"); for (const w of wrong) await recount(q, w.id); const calls = (await one("select count(*)::int as n from calls where kind = 'call'")).n; add(!wrong.length, 'Every call belongs to a lead', `${calls} calls checked`, `${wrong.length} leads had a wrong number of calls. We counted them again.`);
  const s = await one("select (select count(*) from leads)::int as a, (select count(*) from sheet_copy)::int as b, (select count(*) from sheet_wait where at < now() - interval '10 minutes')::int as late"); if (h.practice || h.env.SHEET_ID) add(s.a === s.b && !s.late, 'The list and the sheet copy are the same', `${s.a} here, ${s.b} there`, s.late ? `${s.late} lines are waiting for a long time` : `${s.a} here, ${s.b} there`, 'syncs');
  const w = await waits(q), nobody = (await one("select count(*)::int as n from leads where status = 'open' and owner_id is null")).n; add(!nobody, 'Every open lead has somebody who calls', 'Nobody is left alone', `${nobody} ${nobody === 1 ? 'lead has' : 'leads have'} nobody`, 'leads/nobody');
  const no = (await one("select count(*)::int as n from leads where phone is null and status in ('open','review','client')")).n; add(!no, 'Everybody has a phone number', 'All numbers are here', `${no} ${no === 1 ? 'person has' : 'people have'} no phone number. Ask them.`, 'data-health/phone');
  const back = (await one("select count(*)::int as n from leads where bad_email and status in ('open','review','client')")).n; add(!back, 'Letters arrive', 'No address is wrong', `${back} ${back === 1 ? 'address does' : 'addresses do'} not work`, 'all-emails');
  const sync = await q('select * from syncs'), sleepy = Object.values(PIPES).filter((p) => h.practice || ready(h, p)).filter((p) => { const x = sync.find((y) => y.source === p.name); return !x || x.state === 'broken' || !x.last_ok_at || h.now() - x.last_ok_at.getTime() > Math.max(HOUR, p.every * 3 * MINUTE); }); const last = (await one("select max(got_at) as at from intake where status <> 'ignored'")).at; if (h.practice || !h.local) add(!sleepy.length, 'LinkedIn, Meta and our platform are awake', last ? `Last lead came ${ago(h.now() - last.getTime())}` : 'No lead came yet', `Not awake: ${sleepy.map((p) => ({ linkedin: 'LinkedIn', meta: 'Facebook + Instagram', platform: 'our platform' })[p.name]).join(', ')}`, 'syncs');
  for (const [src, name] of [['linkedin', 'LinkedIn'], ['meta', 'Facebook + Instagram']] as const) { const x = (await one('select max(got_at) as at from intake where source = $1', [src])).at as Date | null; if (x && (h.practice ? false : ready(h, PIPES[src]!))) add(h.now() - x.getTime() < 48 * HOUR, `${name} brings new leads`, `The last one came ${ago(h.now() - x.getTime())}`, `Nobody came for ${Math.floor((h.now() - x.getTime()) / (24 * HOUR))} days. Is the advert still running?`, 'marketing'); }
  const quiet = (await one(`select count(*)::int as n ${CLIENT_FROM} where l.status = 'client' and ${QUIET('$1')}`, [at(h.now() - w.quietClient * 24 * HOUR)])).n; add(!quiet, 'No client is quiet', `Everybody did something in ${w.quietClient} days`, `${quiet} ${quiet === 1 ? 'client is' : 'clients are'} quiet`, 'clients/quiet');
  const stuck = (await one("select count(*)::int as n from mails where status = 'failed' and created_at > $1", [at(h.now() - 7 * 24 * HOUR)])).n; if (!h.local) add(!stuck, 'Letters go out', 'No letter got stuck this week', `${stuck} letters did not go out`, 'all-emails');
  const now = at(h.now()); await q('insert into health (at, results) values ($1,$2)', [now, JSON.stringify(out)]); await q('delete from health where at < $1', [at(h.now() - 90 * 24 * HOUR)]); await tellHealth(h, out); return { at: now, results: out };
}
/** One notification for the whole check. It changes with the next check, and goes away when everything is fine. */
async function tellHealth(h: House, results: Check[]) {
  const q = h.db.q, bad = results.filter((r) => !r.ok), [open] = await q("select id, body from messages where about = 'health' and done_at is null"); if (!bad.length) { if (open) await workDone(h, q, 'health', null); return; }
  const title = `Data health: please look at ${bad.length} ${bad.length === 1 ? 'thing' : 'things'}`, body = bad.slice(0, 2).map((r) => r.text.replace(/\.$/, '')).join('. ') + (bad.length > 2 ? `, and ${bad.length - 2} more` : '');
  if (open) await q('update messages set title = $2, body = $3 where id = $1', [open.id, title, body]); else await tell(h, q, { to: 'admins', icon: 'heart-pulse', tone: 'amber', byItself: true, title, body, action: 'Look', page: 'data-health', about: 'health' });
}
const ago = (ms: number) => { const m = Math.max(0, Math.round(ms / MINUTE)); return m < 60 ? `${m} minutes ago` : m < 1440 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`; };
/** The money of the Facebook and Instagram adverts, two times a day. LinkedIn needs one more permission, so there the Admin types it. */
export async function advertMoney(h: House) {
  const E = h.env; if (h.practice || !E.META_AD_ACCOUNT || !E.META_TOKEN || !E.META_VERSION) return; const { setting, keep } = await import('./house.ts'), last = await setting<number>(h.db.q, 'advert_money', 0); if (h.now() - last < 12 * HOUR) return; await keep(h, h.db.q, 'advert_money', h.now());
  let url = `https://graph.facebook.com/${E.META_VERSION}/act_${E.META_AD_ACCOUNT}/insights?level=campaign&fields=campaign_name,spend&date_preset=maximum&breakdowns=publisher_platform&limit=200`; const sum = new Map<string, number>();
  for (let i = 0; url && i < 50; i++) { const r = await h.fetch(url, { headers: { authorization: `Bearer ${E.META_TOKEN}` }, signal: AbortSignal.timeout(30_000) }); if (!r.ok) throw new Error(`Meta answered ${r.status}`); const d = (await r.json()) as Row; for (const x of d.data ?? []) { const k = JSON.stringify([x.publisher_platform === 'instagram' ? 'instagram' : 'facebook', x.campaign_name]); sum.set(k, (sum.get(k) ?? 0) + Number(x.spend ?? 0)); } const next = d.paging?.next ? new URL(d.paging.next) : null; url = next && next.host === 'graph.facebook.com' ? (next.searchParams.delete('access_token'), next.toString()) : ''; }
  for (const [k, n] of sum) { const [source, name] = JSON.parse(k); await h.db.q('insert into adverts (source, name, spent, updated_at) values ($1,$2,$3,$4) on conflict (source, name) do update set spent = excluded.spent, updated_at = excluded.updated_at', [source, name, n, at(h.now())]); }
}
