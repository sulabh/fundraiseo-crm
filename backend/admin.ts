// Stage 4: what only an Admin sees. The dashboard, every lead, new leads that wait for a yes, the check of new clients, rules and words, the logs.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Q, Row } from './db.ts';
import { COLOURS, NEXT_STEPS, toCsv, WAITS } from '../shared/calls.ts';
import { CHECKS, NO_WHYS, type Phase } from '../shared/clients.ts';
import { MINUTE } from '../shared/door.ts';
import { addDays, indiaDay, indiaTime } from '../shared/days.ts';
import { idBox, pid, word } from '../shared/forms.ts';
import { at, keep, moving, note, onlyComputer, Stop, tell, workDone, type House } from './house.ts';
import { me } from './inside.ts';
import { CLIENT, CLIENT_FROM, QUIET, STATE } from './clients.ts';
import { pickMember } from './give.ts';
import { addEvent, FROM, giveLead, LINE, member, ORDER, today, whoHas } from './leads.ts';
import { MATCH } from './intake.ts';
import { nameOf, waits } from './lists.ts';

const PAGE = 100;
const who = z.strictObject({ ownerId: pid.nullable().default(null), note: word(300) });
export const checksOf = (l: Row): { id: string; name: string; ok: boolean; says: string }[] => {
  const a = ((l.phases ?? []) as Phase[]).find((p) => p.p === 'A'), says: Record<string, [boolean, string]> = {
    questions: [!!l.checks?.questions, l.checks?.questions ? 'All answered on FundRaiseo' : l.on_platform ? 'Not all answered yet' : 'Not on FundRaiseo yet'], phone: [!!l.phone, l.phone ?? 'No number'], linkedin: [!!l.linkedin, l.linkedin || 'No link yet'], website: [!!l.website, l.website || 'No website yet'],
    papers: [!!a && a.all > 0 && a.done >= a.all, `CIN, GST and DPIIT: ${a?.done ?? 0} of ${a?.all || 3}`] };
  return CHECKS.map(([id, name]) => ({ id, name, ok: says[id]![0], says: says[id]![1] }));
};

export function admin(app: FastifyInstance, h: House) {
  const q = h.db.q, one = async (sql: string, p: unknown[] = []) => (await q(sql, p))[0]!;
  // ---------------- the dashboard
  app.get('/api/admin/dashboard', async (req) => {
    me(req, 'admin'); const t = today(h), w = await waits(q);
    const dStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
    const rq = z.object({ period: z.enum(['today', '7', '30', 'all', 'custom']).catch('today'), from: dStr.optional(), to: dStr.optional(), day: dStr.catch(t) }).parse(req.query);
    const from = rq.period === 'custom' && rq.from ? rq.from : rq.period === 'today' ? t : rq.period === '7' ? addDays(t, -6) : rq.period === '30' ? addDays(t, -29) : '2000-01-01';
    const to = rq.period === 'custom' && rq.to ? rq.to : rq.period === 'custom' && rq.from ? rq.from : t;
    const [lo, hi] = from <= to ? [from, to] : [to, from];
    const waiting = await one(`select (select count(*) from leads where status = 'asked')::int as asked, (select count(*) from leads where status = 'review')::int as review, (select count(*) from requests where status = 'waiting')::int as people,
      m.twins, m.match, (select count(*) from intake where status = 'bad')::int as bad,
      (select count(*) ${CLIENT_FROM} where l.status = 'client' and ${QUIET('$1')})::int as quiet, (select count(*) ${CLIENT_FROM} where l.status = 'client' and c.asked_at is not null and c.closed_at is null and not exists (select 1 from helpers x where x.lead_id = l.id and x.roadshow and x.until_at is null))::int as roadshows
      from (select count(*) filter (where not x.match)::int as twins, count(*) filter (where x.match)::int as match from (select ${MATCH} as match from twins t left join intake i on i.id = t.intake_id join leads a on a.id = t.lead_a left join leads b on b.id = t.lead_b where t.status = 'waiting' and a.status not in ('joined','forgotten') and (b.id is null or b.status not in ('joined','forgotten'))) x) m`, [at(h.now() - w.quietClient * 86_400_000)]);
    const n = await one(`select
      count(*) filter (where l.status <> 'asked')::int as all,
      count(*) filter (where l.status = 'open')::int as open,
      count(*) filter (where l.status = 'review')::int as review,
      count(*) filter (where l.status = 'client')::int as clients,
      count(*) filter (where l.status = 'rejected')::int as rejected,
      count(*) filter (where l.status = 'open' and l.calls = 0)::int as "notCalled",
      count(*) filter (where exists (select 1 from calls_deduped c where c.lead_id = l.id and is_call(c.kind, c.result)))::int as called,
      count(*) filter (where exists (select 1 from calls_deduped c where c.lead_id = l.id and is_call(c.kind, c.result) and c.result not in ('no_answer','busy','wrong')))::int as reached
      from leads l where l.status not in ('joined','forgotten')`);
    const c = await one(`select
      (select count(*) from calls_deduped where india_day(at) = $1::date)::int as "callsToday",
      (select count(*) from calls_deduped where india_day(at) between $2::date and $3::date)::int as "callsPeriod",
      (select count(*) from calls_deduped)::int as "callsAll",
      (select count(*) from clients c join leads l on l.id = c.lead_id where l.status = 'client' and india_day(c.onboarded_at) = $1::date)::int as "joinedToday",
      (select count(*) from clients c join leads l on l.id = c.lead_id where l.status = 'client' and india_day(c.onboarded_at) between $2::date and $3::date)::int as "joinedPeriod"`, [t, lo, hi]);
    const calledBy = await q(`select p.id, p.name, count(distinct l.id)::int as n from leads l join calls_deduped c on c.lead_id = l.id join people p on p.id = c.person_id where l.status not in ('asked','joined','forgotten') and is_call(c.kind, c.result) group by 1, 2 order by n desc, p.name`);
    const callsBy = await q(`select p.id, p.name, count(*)::int as n from calls_deduped c join people p on p.id = c.person_id where india_day(c.at) between $1::date and $2::date group by 1, 2 order by n desc, p.name`, [lo, hi]);
    const joinedBy = await q(`select p.id, p.name, count(*)::int as n from clients c join leads l on l.id = c.lead_id join people p on p.id = l.brought_by where l.status = 'client' and india_day(c.onboarded_at) between $1::date and $2::date group by 1, 2 order by n desc, p.name`, [lo, hi]);
    const notCalledBy = await q(`select p.id, p.name, count(*)::int as n from leads l join people p on p.id = l.owner_id where l.status = 'open' and l.calls = 0 group by 1, 2 order by n desc, p.name`);
    const sources = await q(`with organic_platform as (
        select l.id, l.source, l.on_platform, l.status
        from leads l
        where l.status not in ('asked','joined','forgotten')
          and (
            l.source <> 'platform'
            or (
              not exists (
                select 1 from leads m
                where m.joined_into = l.id and m.source <> 'platform'
              )
              and not exists (
                select 1 from leads o
                where o.id <> l.id
                  and o.source <> 'platform'
                  and o.status not in ('asked','joined','forgotten')
                  and (
                    (l.email is not null and l.email <> '' and lower(o.email) = lower(l.email))
                    or (l.phone is not null and l.phone <> '' and o.phone = l.phone)
                  )
              )
              and not exists (
                select 1 from also_known a
                join leads o on o.id = a.lead_id
                where o.source <> 'platform'
                  and o.status not in ('asked','joined','forgotten')
                  and (
                    (a.kind = 'email' and l.email is not null and lower(a.value) = lower(l.email))
                    or (a.kind = 'phone' and l.phone is not null and a.value = l.phone)
                  )
              )
            )
          )
      )
      select l.source, coalesce(w.name, l.source) as name,
      0::int as forms,
      count(*)::int as leads,
      count(*) filter (where l.on_platform)::int as "onPlatform",
      count(*) filter (where l.status = 'client')::int as joined
      from organic_platform l left join words w on w.kind = 'source' and w.code = l.source
      group by 1, 2, w.place order by leads desc, w.place`);
    const busy = await q(`select p.id, p.name, p.jobs, p.away, p.most_a_day as most,
      (select count(*) from leads l where l.owner_id = p.id and l.status = 'open')::int as leads,
      (select count(*) from leads l where l.owner_id = p.id and l.status = 'open' and l.next_on < $1::date)::int as late,
      (select count(*) from calls_deduped c where c.person_id = p.id and india_day(c.at) = $1::date)::int as "callsToday",
      (select count(*) from leads l where l.owner_id = p.id and india_day(l.added_at) = $1::date)::int as "freshToday",
      (select count(distinct x.lead_id) from helpers x join clients c on c.lead_id = x.lead_id where x.person_id = p.id and x.until_at is null and x.roadshow and c.closed_at is null)::int as roadshows
      from people p where p.status = 'active' and (p.jobs && array['member','delight']) order by leads desc, roadshows desc, p.name`, [t]);
    const pipeline = await q(`select case when l.calls = 0 then 'new' else coalesce(l.last_result, 'new') end as code, count(*)::int as n from leads l where l.status = 'open' group by 1 order by n desc`);
    const lastCalls = await q(`select c.id, c.at, c.result, c.note, p.name as who, l.id as "leadId", l.code, l.name, l.next_on as "nextOn", l.status from calls_deduped c join people p on p.id = c.person_id join leads l on l.id = c.lead_id where india_day(c.at) between $1::date and $2::date order by c.at desc, c.id desc limit 12`, [rq.period === 'custom' ? lo : rq.day, rq.period === 'custom' ? hi : rq.day]);
    return { today: t, period: rq.period, from: lo, to: hi, day: rq.day, waiting, counts: { ...n, ...c }, memberChips: { called: calledBy, calls: callsBy, joined: joinedBy, notCalled: notCalledBy }, backlog: await backlog(h, q, "l.status = 'open'", []), sources, busy, pipeline, lastCalls };
  });
  app.get('/api/admin/more', async (req) => {
    me(req, 'admin'); const t = today(h), w = await waits(q);
    const dStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
    const rq = z.object({ days: z.enum(['7', '30', 'all', 'custom']).catch('7'), from: dStr.optional(), to: dStr.optional() }).parse(req.query);
    const d = rq.days;
    const first = (await one("select least(min(india_day(registered_at)), min((select min(india_day(at)) from calls))) as d from leads")).d ?? t;
    const rawFrom = d === 'custom' && rq.from ? rq.from : d === 'all' ? first : addDays(t, 1 - Number(d));
    const rawTo = d === 'custom' && rq.to ? rq.to : d === 'custom' && rq.from ? rq.from : t;
    const [from, end] = rawFrom <= rawTo ? [rawFrom, rawTo] : [rawTo, rawFrom];
    const step = d === 'all' ? 'month' : 'day';
    const count = (table: string, col: string, extra = '') => q(`select to_char(date_trunc('${step}', india_day(${col})::timestamp), 'YYYY-MM-DD') as d, count(*)::int as n from ${table} where india_day(${col}) between $1::date and $2::date ${extra} group by 1`, [from, end]);
    const calls = new Map((await count('calls_deduped', 'at')).map((r) => [r.d, r.n])), fresh = new Map((await count('leads', 'registered_at', "and status not in ('asked','joined','forgotten')")).map((r) => [r.d, r.n])), days: string[] = [];
    if (step === 'day') for (let x = from; x <= end; x = addDays(x, 1)) days.push(x); else for (let x = from.slice(0, 7) + '-01'; x <= end; x = addDays(x, 32).slice(0, 7) + '-01') days.push(x);
    const f = await one(`select count(*)::int as all, count(*) filter (where exists (select 1 from calls_deduped c where c.lead_id = l.id and is_call(c.kind, c.result) and c.result not in ('no_answer','busy','wrong')))::int as reached, count(*) filter (where l.on_platform)::int as platform,
      count(*) filter (where exists (select 1 from clients c, jsonb_array_elements(c.phases) p where c.lead_id = l.id and p->>'p' = 'A' and (p->>'done')::int >= (p->>'all')::int and (p->>'all')::int > 0))::int as papers, count(*) filter (where l.status = 'client')::int as clients,
      count(*) filter (where l.status in ('open','review'))::int as open, count(*) filter (where l.status = 'rejected')::int as rejected from leads l where l.status not in ('asked','joined','forgotten')`);
    const members = await q(`select p.id, p.name, coalesce(jsonb_object_agg(x.colour, x.n) filter (where x.colour is not null), '{}') as colours, (select count(*) from leads l where l.owner_id = p.id and l.status = 'open' and l.next_on < $1::date)::int as late, (select count(*) from calls_deduped c where c.person_id = p.id and india_day(c.at) between $3::date and $4::date)::int as calls, (select count(*) from leads l join clients c on c.lead_id = l.id where l.brought_by = p.id and l.status = 'client' and india_day(c.onboarded_at) between $3::date and $4::date)::int as joined
      from people p left join (select owner_id, lead_colour(calls, last_call_at, last_result, missed, next_on, $1::date, $2) as colour, count(*)::int as n from leads where status = 'open' group by 1, 2) x on x.owner_id = p.id where p.status = 'active' and 'member' = any(p.jobs) group by p.id order by p.name`, [t, w.quietLead, from, end]);
    return { days: days.map((x) => ({ d: x, calls: calls.get(x) ?? 0, fresh: fresh.get(x) ?? 0 })), step, from, to: end, funnel: f, members, first: await q(`select ${LINE} ${FROM} where l.status = 'open' and l.next_on <= $1::date ${ORDER} limit 6`, [t, w.quietLead]) };
  });

  // ---------------- every lead of the whole team
  const FILTER = z.object({ tab: z.enum(['open', 'late', 'today', 'onboarded', 'hot', 'all', 'nobody']).catch('open'), owner: z.coerce.number().int().catch(0), hotBy: z.string().max(20).catch(''), result: z.string().max(40).catch(''), source: z.string().max(40).catch(''), colour: z.enum(COLOURS).or(z.literal('')).catch(''), page: z.coerce.number().int().min(0).max(10_000).catch(0), all: z.enum(['0', '1']).catch('0') });
  const filter = (query: unknown, t: string, quiet: number, adminId: number) => {
    const f = FILTER.parse(query), p: unknown[] = [t, quiet], add = (v: unknown) => `$${p.push(v)}`;
    const base = [f.tab === 'onboarded' ? "l.status = 'client'" : f.tab === 'hot' ? "l.status in ('open','review','client') and exists (select 1 from hot_leads hl where hl.lead_id = l.id)" : f.tab === 'all' ? "l.status in ('open','review','client','rejected')" : "l.status = 'open'", '$1::date is not null and $2::int is not null'];
    if (f.tab === 'late') base.push('l.next_on < $1::date'); if (f.tab === 'today') base.push('l.next_on = $1::date'); if (f.tab === 'nobody') base.push('l.owner_id is null');
    if (f.tab === 'hot' && f.hotBy === 'me') base.push(`exists (select 1 from hot_leads hl where hl.lead_id = l.id and hl.person_id = ${add(adminId)})`);
    else if (f.tab === 'hot' && /^\d+$/.test(f.hotBy) && Number(f.hotBy) > 0) base.push(`exists (select 1 from hot_leads hl where hl.lead_id = l.id and hl.person_id = ${add(Number(f.hotBy))})`);
    if (f.owner > 0) base.push(`l.owner_id = ${add(f.owner)}`); if (f.source) base.push(`l.source = ${add(f.source)}`); if (f.result === 'new') base.push('l.calls = 0'); else if (f.result) base.push(`l.last_result = ${add(f.result)}`);
    const wide = base.join(' and '); if (f.colour) base.push(`l.status = 'open' and lead_colour(l.calls, l.last_call_at, l.last_result, l.missed, l.next_on, $1::date, $2::int) = ${add(f.colour)}`);
    return { f, p, where: base.join(' and '), wide, wideParams: f.colour ? p.slice(0, -1) : p };
  };
  app.get('/api/admin/leads', async (req) => {
    const admin = me(req, 'admin'), t = today(h), w = await waits(q), x = filter(req.query, t, w.quietLead, admin.id);
    const [n] = await q(`select count(*)::int as n from leads l where ${x.where}`, x.p), tabs = await one("select count(*) filter (where status = 'open')::int as open, count(*) filter (where status = 'open' and next_on < $1::date)::int as late, count(*) filter (where status = 'open' and next_on = $1::date)::int as today, count(*) filter (where status = 'client')::int as onboarded, count(*) filter (where status in ('open','review','client') and exists (select 1 from hot_leads hl where hl.lead_id = leads.id))::int as hot, count(*) filter (where status in ('open','review','client','rejected'))::int as all, count(*) filter (where status = 'open' and owner_id is null)::int as nobody from leads", [t]);
    const lim = x.f.all === '1' ? 'limit 5000' : `limit ${PAGE} offset ${x.f.page * PAGE}`;
    return { today: t, n: n!.n, pages: x.f.all === '1' ? 1 : Math.ceil(n!.n / PAGE), tabs, backlog: await backlog(h, q, `l.status = 'open' and ${x.wide}`, x.wideParams), list: await q(`select ${LINE}, coalesce((select array_agg(hp.name order by hl.created_at) from hot_leads hl join people hp on hp.id = hl.person_id where hl.lead_id = l.id), '{}') as "hotBy" ${FROM} where ${x.where} ${ORDER} ${lim}`, x.p) };
  });
  app.get('/api/admin/leads.csv', { config: { rateLimit: { max: 10, timeWindow: 10 * MINUTE } } }, async (req, reply) => {
    const p = me(req, 'admin'), t = (onlyComputer(req), today(h)), w = await waits(q), x = filter(req.query, t, w.quietLead, p.id), names = new Map((await q('select kind, code, name from words')).map((r) => [`${r.kind}:${r.code}`, r.name]));
    const rows = await q(`select ${LINE}, l.email, l.stage, l.about, l.website, l.linkedin ${FROM} where ${x.where} ${ORDER} limit 20000`, x.p);
    await note(h, q, req, p, `Downloaded the leads list (${rows.length} people)`, true, 'paper');
    return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="FundRaiseo leads ${t}.csv"`).send(toCsv([['Lead ID', 'Name', 'Company', 'Phone', 'Email', 'Came from', 'Status', 'Colour', 'Last result', 'Last call', 'Next call', 'Who calls', 'Came in', 'Stage', 'Sector', 'Website', 'LinkedIn', 'About'],
      ...rows.map((l) => [l.code, l.name, l.company, l.phone, l.email, names.get('source:' + l.source) ?? l.source, l.status, l.status === 'open' ? l.colour : '', names.get('result:' + l.lastResult) ?? '', l.lastAt ? `${indiaDay(l.lastAt.getTime())} ${indiaTime(l.lastAt)}` : '', l.nextOn, l.owner, indiaDay(l.since.getTime()), l.stage, l.sector, l.website, l.linkedin, l.about])]));
  });
  app.post('/api/leads/:id/give', async (req) => {
    const p = me(req, 'admin'), { id } = idBox.parse(req.params), f = who.parse(req.body);
    return h.db.tx(async (q) => {
      await moving(q); const [l] = await q("select * from leads where id = $1 and status = 'open' for update", [id]); if (!l) throw new Stop(409, 'This is not an open lead any more.');
      const to = f.ownerId ? await member(q, f.ownerId) : await pickMember(h, q, l); if (!to) throw new Stop(409, 'Every member is full or away. Pick a name yourself.'); if (to.id === l.owner_id) return { owner: to.name };
      const old = l.owner_id; await giveLead(h, q, l, to, p.name, f.note ? `${l.name}. ${p.name}: ${f.note}` : '');
      if (old && old !== p.id) await tell(h, q, { to: old, icon: 'user-check', title: `${l.name} is with ${to.name} now`, body: `${p.name} changed it.`, action: 'OK' }); return { owner: to.name };
    });
  });

  // ---------------- new leads from the team, waiting for a yes
  app.get('/api/admin/pending', async (req) => {
    me(req, 'admin'); const list = await q("select l.id, l.code, l.name, l.company, l.phone, l.email, l.source, l.about, l.website, l.sector, l.registered_at as since, b.name as by from leads l left join people b on b.id = l.brought_by where l.status = 'asked' order by l.id"), out = [];
    for (const l of list) { const had = await whoHas(q, l.phone, l.email, l.id); out.push({ ...l, known: had ? { id: had.id, name: had.name, owner: had.owner, status: had.status } : null }); } return { list: out };
  });
  app.post('/api/admin/pending/:id/yes', async (req) => {
    const p = me(req, 'admin'), { id } = idBox.parse(req.params), f = who.parse(req.body);
    return h.db.tx(async (q) => {
      await moving(q); const l = await asked(q, id), had = await whoHas(q, l.phone, l.email, id); if (had) throw new Stop(409, `We know this person: ${had.name}${had.owner ? `, with ${had.owner}` : ''}. Say no here, and work with the one we have.`);
      const to = f.ownerId ? await member(q, f.ownerId) : await pickMember(h, q, l); await q("update leads set status = 'open', added_at = $2 where id = $1", [id, at(h.now())]); await giveLead(h, q, l, to, p.name);
      await workDone(h, q, `asked:${id}`, p.id); if (l.brought_by && l.brought_by !== to?.id) await tell(h, q, { to: l.brought_by, icon: 'circle-check', tone: 'green', title: `Yes to ${l.name}`, body: to ? `${to.name} will call.` : 'Waiting for a free member.', action: 'OK' }); return { owner: to?.name ?? null };
    });
  });
  app.post('/api/admin/pending/:id/no', async (req) => {
    const p = me(req, 'admin'), { id } = idBox.parse(req.params), f = z.strictObject({ why: z.enum(NO_WHYS.map((w) => w[0]) as [string, ...string[]], 'Pick a reason.'), note: word(300) }).parse(req.body);
    return h.db.tx(async (q) => {
      await moving(q); const l = await asked(q, id), w = NO_WHYS.find((x) => x[0] === f.why)!, says = [w[0] === 'known' ? 'We know this person already' : w[1], f.note].filter(Boolean).join('. ');
      await q("update leads set status = 'rejected', reject_why = $2, reject_note = $3, rejected_by = $4, rejected_at = $5 where id = $1", [id, w[2], says, p.id, at(h.now())]); await addEvent(h, q, id, 'ban', 'red', `${p.name} said no to ${l.name}`, says); await workDone(h, q, `asked:${id}`, p.id);
      if (l.brought_by) await tell(h, q, { to: l.brought_by, icon: 'message-circle', tone: 'amber', title: `No to ${l.name}`, body: says, action: 'OK' }); return { ok: true };
    });
  });
  const asked = async (q: Q, id: number) => { const [l] = await q("select * from leads where id = $1 and status = 'asked' for update", [id]); if (!l) throw new Stop(409, 'Someone answered this already.'); return l; };

  // ---------------- onboarding: is this person ready?
  app.get('/api/admin/clients', async (req) => {
    me(req, 'admin'); const w = await waits(q), quiet = at(h.now() - w.quietClient * 86_400_000);
    const review = await q(`select l.*, b.name as by, c.phases, c.checks, coalesce((select array_agg(hp.name order by hl.created_at) from hot_leads hl join people hp on hp.id = hl.person_id where hl.lead_id = l.id), '{}') as "hotBy" from leads l left join people b on b.id = l.brought_by left join clients c on c.lead_id = l.id where l.status = 'review' order by l.last_call_at`);
    const platformMatch = await q(`select t.id, t.kind, t.why, coalesce(i.got_at, t.created_at) as at, a.id as "leadId", a.code, a.name, a.company, a.phone, a.email, a.status,
      coalesce(i.clean->>'name', b.name, '') as "matchName", coalesce(i.clean->>'company', b.company, '') as "matchCompany"
      from twins t left join intake i on i.id = t.intake_id join leads a on a.id = t.lead_a left join leads b on b.id = t.lead_b
      where t.status = 'waiting' and a.status not in ('joined','forgotten') and (b.id is null or b.status not in ('joined','forgotten')) and (${MATCH})
      order by coalesce(i.got_at, t.created_at) desc, t.id`);
    const onPlatform = await q(`select l.id, l.code, l.name, l.company, l.phone, l.email, l.source, l.last_result as "lastResult", l.next_on as "nextOn", l.last_call_at as "lastCallAt", o.name as owner, coalesce(c.profile, 0) as profile, coalesce(c.readiness, 0) as readiness
      from leads l left join people o on o.id = l.owner_id left join clients c on c.lead_id = l.id
      where l.status = 'open' and l.on_platform order by l.last_call_at desc nulls last, l.id limit 1000`);
    const organic = await q(`select l.id, l.code, l.name, l.company, l.phone, l.email, l.status, l.next_on as "nextOn", l.last_call_at as "lastCallAt", o.name as owner, coalesce(c.profile, 0) as profile, coalesce(c.readiness, 0) as readiness
      from leads l left join people o on o.id = l.owner_id left join clients c on c.lead_id = l.id
      where l.source = 'platform' and l.status not in ('asked','joined','forgotten')
        and not exists (select 1 from leads m where m.joined_into = l.id and m.source <> 'platform')
        and not exists (select 1 from leads o2 where o2.id <> l.id and o2.source <> 'platform' and o2.status not in ('asked','joined','forgotten') and ((l.email is not null and l.email <> '' and lower(o2.email) = lower(l.email)) or (l.phone is not null and l.phone <> '' and o2.phone = l.phone)))
        and not exists (select 1 from also_known ak join leads o3 on o3.id = ak.lead_id where o3.source <> 'platform' and o3.status not in ('asked','joined','forgotten') and ((ak.kind = 'email' and l.email is not null and lower(ak.value) = lower(l.email)) or (ak.kind = 'phone' and l.phone is not null and ak.value = l.phone)))
      order by l.last_call_at desc nulls last, l.id limit 1000`);
    return { review: review.map((l) => ({ id: l.id, code: l.code, name: l.name, company: l.company, phone: l.phone, by: l.by, hotBy: l.hotBy ?? [], ok: checksOf(l).filter((x) => x.ok).length })), list: await q(`select ${CLIENT}, ${STATE} as state, ${QUIET('$1')} as quiet, coalesce((select array_agg(hp.name order by hl.created_at) from hot_leads hl join people hp on hp.id = hl.person_id where hl.lead_id = l.id), '{}') as "hotBy" ${CLIENT_FROM} where l.status = 'client' order by c.last_active_at desc nulls last, l.id limit 3000`, [quiet]), platformMatch, onPlatform, organic };
  });
  const check = async (q: Q, id: number, lock = false) => { const [l] = await q(`select l.*, b.name as by, c.phases, c.checks from leads l left join people b on b.id = l.brought_by left join clients c on c.lead_id = l.id where l.id = $1${lock ? ' for update of l' : ''}`, [id]); if (!l || l.status !== 'review') throw new Stop(409, l?.status === 'client' ? `${l.name} is a client already.` : 'This person is not waiting for a check.'); return l; };
  app.get('/api/admin/check/:id', async (req) => {
    me(req, 'admin'); const id = idBox.parse(req.params).id, l = await check(q, id);
    const [dn] = await q("select detail from events where lead_id = $1 and what = 'Missing CIN / DPIIT / GST note' order by id desc limit 1", [id]);
    const hotBy = await q('select hp.name, hl.note from hot_leads hl join people hp on hp.id = hl.person_id where hl.lead_id = $1 order by hl.created_at', [id]);
    return { id: l.id, name: l.name, company: l.company, by: l.by, checks: checksOf(l), docNote: dn?.detail ?? '', hotBy };
  });
  app.post('/api/admin/check/:id/yes', async (req) => {
    const p = me(req, 'admin'), { id } = idBox.parse(req.params);
    return h.db.tx(async (q) => {
      await moving(q); const l = await check(q, id, true), missing = checksOf(l).filter((c) => !c.ok).map((c) => c.name), now = at(h.now()); // the Admin can always say yes: we only write down what was missing
      await q("update leads set status = 'client', back_note = '', next_on = null where id = $1", [id]); await q('insert into clients (lead_id, onboarded_at, missing) values ($1,$2,$3) on conflict (lead_id) do update set onboarded_at = excluded.onboarded_at, missing = excluded.missing', [id, now, missing]);
      await addEvent(h, q, id, 'star', 'green', 'The Admin said yes: onboarded', [p.name, missing.length ? `missing: ${missing.join(', ')}` : ''].filter(Boolean).join(' · ')); await workDone(h, q, `check:${id}`, p.id);
      if (l.brought_by && l.brought_by !== p.id) await tell(h, q, { to: l.brought_by, icon: 'star', tone: 'green', title: `${l.name} is a client now`, body: missing.length ? `Still missing: ${missing.join(', ')}.` : 'Well done!', action: 'See', page: `lead/${id}` });
      const [c] = await q('select c.*, l.name from clients c join leads l on l.id = c.lead_id where c.lead_id = $1', [id]); if (c!.asked_at) { const { roadshowSteps } = await import('./platform.ts'); await roadshowSteps(h, q, c!, false, false); } return { ok: true };
    });
  });
  app.post('/api/admin/check/:id/back', async (req) => {
    const p = me(req, 'admin'), { id } = idBox.parse(req.params), { note: words } = z.strictObject({ note: word(300).pipe(z.string().min(3, 'Please say what is missing.')) }).parse(req.body);
    return h.db.tx(async (q) => {
      await moving(q); const l = await check(q, id, true), [own] = await q("select id from people where id = $1 and status = 'active' and 'member' = any(jobs)", [l.owner_id ?? l.brought_by]), to = own?.id ?? (await pickMember(h, q, l))?.id ?? null; await q("update leads set status = 'open', back_note = $2, next_on = $3, owner_id = $4 where id = $1", [id, words, today(h), to]);
      await addEvent(h, q, id, 'undo-2', 'amber', `${p.name} sent ${l.name} back`, words); await workDone(h, q, `check:${id}`, p.id); if (to) await tell(h, q, { to, icon: 'undo-2', tone: 'amber', urgent: true, title: 'Sent back to you', body: `${l.name}: ${words}`, action: 'Fix', page: `lead/${id}`, about: `back:${id}` }); return { ok: true };
    });
  });

  // ---------------- every call
  app.get('/api/admin/calls', async (req) => {
    me(req, 'admin'); const f = z.object({ who: z.coerce.number().int().catch(0), when: z.enum(['today', 'week', 'month', 'all', 'custom']).catch('today'), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).catch(''), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).catch(''), page: z.coerce.number().int().min(0).max(100_000).catch(0) }).parse(req.query), t = today(h);
    let from = f.when === 'today' ? t : f.when === 'week' ? addDays(t, -6) : f.when === 'month' ? addDays(t, -29) : f.when === 'custom' ? (f.from || t) : '2000-01-01';
    let to = f.when === 'custom' ? (f.to || f.from || t) : t;
    if (from > to) [from, to] = [to, from];
    const p = [from, to, f.who], where = 'india_day(c.at) between $1::date and $2::date and ($3::bigint = 0 or c.person_id = $3)';
    return { today: t, from, to, counts: await one("select (select count(*) from calls_deduped where india_day(at) between $1::date and $2::date and ($3::bigint = 0 or person_id = $3))::int as all, (select count(*) from calls_deduped where india_day(at) = $4::date and ($3::bigint = 0 or person_id = $3))::int as today, (select count(*) from calls_deduped where result = 'meeting' and india_day(at) between $1::date and $2::date and ($3::bigint = 0 or person_id = $3))::int as meetings", [from, to, f.who, t]), people: await q("select id, name from people where id in (select person_id from calls) order by name"),
      n: (await one(`select count(*)::int as n from calls c where ${where}`, p)).n, list: await q(`select c.id, c.at, c.kind, c.result, c.note, p.name as who, l.id as "leadId", l.code, l.name, l.status from calls c join people p on p.id = c.person_id join leads l on l.id = c.lead_id where ${where} order by c.at desc, c.id desc limit ${PAGE} offset ${f.page * PAGE}`, p) };
  });

  // ---------------- rejected people
  app.get('/api/admin/rejected', async (req) => {
    me(req, 'admin'); const f = z.object({ tab: z.enum(['rejected', 'joined', 'forgotten']).catch('rejected'), page: z.coerce.number().int().min(0).max(10_000).catch(0) }).parse(req.query);
    const counts = await one("select count(*) filter (where status = 'rejected')::int as rejected, count(*) filter (where status = 'joined')::int as joined, count(*) filter (where status = 'forgotten')::int as forgotten from leads"), lim = `limit ${PAGE} offset ${f.page * PAGE}`;
    const list = f.tab === 'rejected' ? await q(`select l.id, l.code, l.name, l.company, l.reject_why as why, l.reject_note as note, l.rejected_at as at, p.name as by from leads l left join people p on p.id = l.rejected_by where l.status = 'rejected' order by l.rejected_at desc, l.id desc ${lim}`)
      : f.tab === 'joined' ? await q(`select l.id, l.code, l.name, l.company, a.id as "intoId", a.code as "intoCode", a.name as "into" from leads l join leads a on a.id = l.joined_into where l.status = 'joined' order by l.id desc ${lim}`) : await q(`select f.lead_id as id, l.code, f.at, f.by_name as by, f.why as note from forgotten f left join leads l on l.id = f.lead_id order by f.at desc ${lim}`);
    return { counts, list };
  });
  app.post('/api/admin/rejected/:id/back', async (req) => {
    const p = me(req, 'admin'), { id } = idBox.parse(req.params), f = who.parse(req.body);
    return h.db.tx(async (q) => {
      await moving(q); const [l] = await q("select * from leads where id = $1 and status = 'rejected' for update", [id]); if (!l) throw new Stop(409, 'This person is not in Rejected leads any more.');
      const to = f.ownerId ? await member(q, f.ownerId) : await pickMember(h, q, l); if (!to) throw new Stop(409, 'Every member is full or away. Pick a name yourself.');
      await q("update leads set status = 'open', reject_why = null, reject_note = '', rejected_by = null, rejected_at = null, missed = 0, next_on = $2 where id = $1", [id, today(h)]); await addEvent(h, q, id, 'archive-restore', 'green', `${p.name} brought ${l.name} back`, f.note);
      await giveLead(h, q, l, to, p.name, f.note ? `${l.name} is back: ${f.note}` : `${l.name} is back from Rejected leads`); return { owner: to.name };
    });
  });

  // ---------------- rules and words
  app.get('/api/admin/rules', async (req) => { me(req, 'admin'); return { rules: await q('select r.id, r.words, r.works, r.person_id as "personId", p.name, p.status, p.away from give_rules r join people p on p.id = r.person_id order by r.id') }; });
  app.post('/api/admin/rules', async (req) => {
    onlyComputer(req); const p = me(req, 'admin'), f = z.strictObject({ id: pid.nullable().default(null), words: word(200).pipe(z.string().min(2, 'Please type a word.')), personId: pid, works: z.boolean().default(true) }).parse(req.body), m = await member(q, f.personId), words = [...new Set(f.words.toLowerCase().split(',').map((w) => w.trim()).filter(Boolean))].join(', '); if (!words) throw new Stop(400, 'Please type a word.', { box: 'words' });
    if (f.id) await q('update give_rules set words = $2, person_id = $3, works = $4 where id = $1', [f.id, words, f.personId, f.works]); else await q('insert into give_rules (words, person_id, works) values ($1,$2,$3)', [words, f.personId, f.works]);
    await note(h, q, req, p, `Allocation rule: "${words}" goes to ${m.name}${f.works ? '' : ' (off)'}`, false, 'change'); return { ok: true };
  });
  app.post('/api/admin/rules/:id/remove', async (req) => { onlyComputer(req); const p = me(req, 'admin'), [r] = await q('delete from give_rules where id = $1 returning words', [idBox.parse(req.params).id]); if (r) await note(h, q, req, p, `Removed the allocation rule "${r.words}"`, false, 'change'); return { ok: true }; });
  app.post('/api/admin/next-steps', async (req) => {
    onlyComputer(req); const p = me(req, 'admin'), f = z.strictObject({ result: z.enum(NEXT_STEPS.map((n) => n[0]) as [string, ...string[]]), says: word(120).pipe(z.string().min(3, 'Please write what to do.')), wait: z.string().regex(/^(\d{1,2}|asked|meeting)$/, 'Please pick the days.') }).parse(req.body);
    await q('update next_steps set says = $2, wait = $3 where result = $1', [f.result, f.says, f.wait]); await note(h, q, req, p, `Next step after "${f.result === 'new' ? 'New' : await nameOf(q, 'result', f.result)}": ${f.says}`, false, 'change'); return { ok: true };
  });
  app.post('/api/admin/waits', async (req) => {
    onlyComputer(req); const p = me(req, 'admin'), f = z.strictObject({ quietLead: z.number().int().min(2).max(60), quietClient: z.number().int().min(7).max(180), tellAdminHours: z.number().int().min(1).max(48) }).parse({ ...WAITS, ...(await waits(q)), ...(req.body as Row) });
    await keep(h, q, 'waits', f); await note(h, q, req, p, `Waiting times: lead ${f.quietLead} days, client ${f.quietClient} days, Admin ${f.tellAdminHours} hours`, false, 'change'); return { ok: true };
  });
  const KINDS = ['result', 'source', 'stage', 'sector', 'important'] as const, USED: Record<string, string> = { source: 'source', stage: 'stage', sector: 'sector', important: 'important' };
  const wordForm = z.strictObject({ kind: z.enum(KINDS), code: z.string().max(80).default(''), name: word(60).default(''), instead: z.string().max(80).default('') });
  app.post('/api/admin/words', async (req) => { // add (no code) or rename
    onlyComputer(req); const p = me(req, 'admin'), f = wordForm.parse(req.body); if (f.name.length < 2) throw new Stop(400, 'Please type a word.', { box: 'name' });
    return h.db.tx(async (q) => {
      if ((await q('select 1 from words where kind = $1 and lower(name) = lower($2) and code <> $3', [f.kind, f.name, f.code])).length) throw new Stop(409, 'This word is in the list already.');
      if (f.code) { const [w] = await q('update words set name = $3 where kind = $1 and code = $2 returning *', [f.kind, f.code, f.name]); if (!w) throw new Stop(404, 'We cannot find this word.');
        if (f.kind === 'stage' || f.kind === 'sector') { await q(`update leads set ${f.kind} = $1 where ${f.kind} = $2`, [f.name, f.code]); await q('update words set code = $3 where kind = $1 and code = $2', [f.kind, f.code, f.name]); } }
      else { if (f.kind === 'result') throw new Stop(409, 'The nine call results can only get a new name.'); const code = f.kind === 'stage' || f.kind === 'sector' ? f.name : f.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').slice(0, 40); if ((await q('select 1 from words where kind = $1 and code = $2', [f.kind, code])).length) throw new Stop(409, 'This word is in the list already.'); await q('insert into words (kind, code, name, place) values ($1,$2,$3,(select coalesce(max(place), 0) + 1 from words where kind = $1))', [f.kind, code, f.name]); }
      await note(h, q, req, p, f.code ? `Changed the word "${f.code}" to "${f.name}"` : `Added the word "${f.name}"`, false, 'change'); return { ok: true };
    });
  });
  app.post('/api/admin/words/remove', async (req) => {
    onlyComputer(req); const p = me(req, 'admin'), f = wordForm.parse(req.body);
    return h.db.tx(async (q) => {
      const [w] = await q('select * from words where kind = $1 and code = $2 for update', [f.kind, f.code]); if (!w) throw new Stop(404, 'We cannot find this word.'); if (w.fixed) throw new Stop(409, 'Other rules need this word. You can only change its name.');
      const col = USED[f.kind]!, n = (await q(`select count(*)::int as n from leads where ${col} = $1`, [f.code]))[0]!.n; if (n && !f.instead) throw new Stop(409, `${n} ${n === 1 ? 'person has' : 'people have'} this word. Which word do we use instead?`, { box: 'instead' });
      if (n) { if (f.instead === f.code || !(await q('select 1 from words where kind = $1 and code = $2', [f.kind, f.instead])).length) throw new Stop(400, 'Please pick another word.', { box: 'instead' }); await q(`update leads set ${col} = $1 where ${col} = $2`, [f.instead, f.code]); }
      await q('delete from words where kind = $1 and code = $2', [f.kind, f.code]); await note(h, q, req, p, `Removed the word "${w.name}"${n ? `, ${n} people have "${await nameOf(q, f.kind, f.instead)}" now` : ''}`, false, 'change'); return { ok: true };
    });
  });

  // ---------------- the security log: nobody can change it
  app.get('/api/admin/security', async (req) => {
    me(req, 'admin'); const f = z.object({ tab: z.enum(['all', 'look', 'paper', 'change']).catch('all'), page: z.coerce.number().int().min(0).max(100_000).catch(0) }).parse(req.query), t = today(h), where = { all: 'true', look: 'look and at > $1', paper: "kind = 'paper'", change: "kind = 'change'" }[f.tab], since = at(h.now() - 30 * 86_400_000), p = f.tab === 'look' ? [since] : [];
    return { counts: await one("select count(distinct person_id) filter (where india_day(at) = $1::date and what like 'Came in%')::int as came, count(*) filter (where india_day(at) = $1::date and what like 'Wrong %')::int as wrong, (select count(*) from wrong_tries where locked_until > $2)::int as locked, count(*) filter (where look and at > $3)::int as look from security_log", [t, at(h.now()), since]),
      n: (await one(`select count(*)::int as n from security_log where ${where}`, p)).n, list: await q(`select id, at, who, what, look, computer, address, kind from security_log where ${where} order by id desc limit ${PAGE} offset ${f.page * PAGE}`, p).then(withNames) };
  });
  const withNames = async (list: Row[]) => { const id = (s: string) => Number(/\{(\d+)\}/.exec(s)?.[1] ?? 0), names = new Map((await q("select id, code, name, status from leads where id = any($1)", [[...new Set(list.map((l) => id(l.what)).filter(Boolean))]])).map((l) => [l.id, l.status === 'forgotten' ? `person ${l.code}` : l.name])); return list.map((l) => ({ ...l, what: l.what.replace(/\{(\d+)\}/, (_: string, n: string) => names.get(Number(n)) ?? 'a person') })); };
}
/** How many open leads of each colour. */
async function backlog(h: House, q: Q, where: string, params: unknown[]) {
  const w = await waits(q), p = params.length ? params : [today(h), w.quietLead], r = await q(`select lead_colour(l.calls, l.last_call_at, l.last_result, l.missed, l.next_on, $1::date, $2::int) as c, count(*)::int as n from leads l where ${where} group by 1`, p);
  return Object.fromEntries(COLOURS.map((c) => [c, r.find((x) => x.c === c)?.n ?? 0]));
}
