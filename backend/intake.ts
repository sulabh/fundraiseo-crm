// Stage 3: one front door for every new lead, no matter where it comes from.
// 1. Keep it exactly as it came. 2. Clean it. 3. Look at every person in the database. Do we know this one? Then the Admin decides (from FundRaiseo: a "Platform Match").
// 4. If not, add it and give it to a member. Nobody is ever joined by itself.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Q, Row } from './db.ts';
import { cleanEmail, cleanPhone } from '../shared/door.ts';
import { at, moving, note, Stop, tell, workDone, type House } from './house.ts';
import { me } from './inside.ts';
import { giveWaiting, pickMember } from './give.ts';
import { nameOf } from './lists.ts';
import { addEvent, allWith, giveLead, newLead, recount, whoIsIt } from './leads.ts';
import { tellTheirs } from './notices.ts';
import { factsOf, putFacts, savePlatform, takeAccount } from './platform.ts';
import { idBox } from '../shared/forms.ts';

export type Entry = { ref: string; raw: unknown; clean: Row };
const one = (s: unknown, max = 200) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
/** Makes a messy form entry tidy. Knows the mistakes we saw: a phone in the name box, 0091, spaces, capital letters in emails. */
export function tidy(r: Row): Row {
  let name = one(r.name, 80), phoneRaw = one(r.phone, 40);
  const inName = name.match(/\+?[\d][\d\s().-]{8,}\d/)?.[0];
  if (inName) { name = one(name.replace(inName, '')); if (!cleanPhone(phoneRaw)) phoneRaw = inName; }
  const email = cleanEmail(one(r.email));
  return { ...r, name: name || one(r.company, 80) || email.split('@')[0] || 'No name', company: one(r.company, 80), email: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : null, phone: cleanPhone(phoneRaw), phoneRaw, about: one(r.about, 600), stage: one(r.stage, 60), sector: one(r.sector, 60), campaign: one(r.campaign, 120), website: /^https?:\/\//i.test(one(r.website)) ? one(r.website) : '', linkedin: /^https?:\/\//i.test(one(r.linkedin)) ? one(r.linkedin) : '' };
}
const isTest = (c: Row) => /@(fundraiseo|samvedanam)\.com$|^test@/.test(c.email ?? '') || /<test lead|^test (lead|user)/i.test(c.name);

/** Keeps new entries as they came. The same entry from two ways (notice and safety check) is kept once. */
export async function receive(h: House, channel: string, entries: Entry[]) {
  let fresh = 0;
  for (const e of entries) fresh += (await h.db.q('insert into intake (source, ref, raw, clean, got_at) values ($1,$2,$3,$4,$5) on conflict (source, ref) do nothing returning id', [channel, e.ref, JSON.stringify(e.raw), JSON.stringify(e.clean), at(h.now())])).length;
  return { got: entries.length, fresh, known: entries.length - fresh };
}
export async function work(h: House) { // everything that waits at the door
  const f = (await h.db.q("select value from settings where name = 'frozen'"))[0]?.value; if (f?.on) return 0;
  let n = 0;
  for (const w of await h.db.q("select id from intake where status = 'waiting' and clean <> '{}'::jsonb order by id limit 200")) { await h.db.tx((q) => oneEntry(h, q, w.id)); n++; }
  return n;
}
/** News of a FundRaiseo account that has its place already: a lead, a client, or a question that waits for the Admin. Gives true when that was all. */
async function knownAccount(h: House, q: Q, i: Row, c: Row, ref: string, done: (status: string, why?: string, lead?: number | null) => Promise<unknown>) {
  if ((await q("select 1 from forgotten_accounts where mark = encode(sha256(convert_to('platform:' || $1::text, 'UTF8')), 'hex')", [ref])).length) { await q("update intake set raw = '{}', clean = '{\"forgotten\":true}', status = 'ignored' where id = $1", [i.id]); return true; }
  const [l] = await q('select l.* from clients c join leads l on l.id = c.lead_id where c.platform_ref = $1 for update of l', [ref]);
  if (l) {
    if (l.status !== 'joined') { await savePlatform(h, q, l.id, c.platform); if (!l.phone && c.phone && !(await allWith(q, c.phone, null, l.id)).length) { await q('update leads set phone = $2 where id = $1', [l.id, c.phone]); await addEvent(h, q, l.id, 'phone', 'green', 'The phone number came from FundRaiseo'); } }
    await done('noted', 'We know this account', l.id); return true;
  }
  const [k] = await q("select lead_id from also_known where kind = 'platform' and value = $1", [ref]); if (k) { await done('noted', 'A second account', k.lead_id); return true; }
  const [t] = await q("select t.* from twins t join intake x on x.id = t.intake_id where t.kind = 'door' and t.status in ('waiting','ignored') and x.source = 'platform' and x.clean->'platform'->>'ref' = $1 order by t.id desc limit 1", [ref]);
  if (t) { await q('update intake set raw = $2, clean = $3 where id = $1', [t.intake_id, JSON.stringify(i.raw), JSON.stringify(c)]); await done(t.status === 'waiting' ? 'noted' : 'ignored', t.status === 'waiting' ? 'Waits for the Admin already' : 'The Admin put it away', t.lead_a); return true; } // one question for one account, always with the newest facts
  return false;
}
export async function oneEntry(h: House, q: Q, id: number, sure = false) {
  const [i] = await q("select * from intake where id = $1 and status in ('waiting','held','bad') for update", [id]); if (!i) return;
  const c = tidy(i.clean), done = (status: string, why = '', lead: number | null = null) => q('update intake set status = $2, why = $3, lead_id = $4, clean = $5 where id = $1', [id, status, why, lead, JSON.stringify(c)]);
  if (isTest(c) && !sure) return done('ignored', 'A test');
  const ref = i.source === 'platform' && c.platform?.ref ? String(c.platform.ref) : ''; if (ref && !sure && (await knownAccount(h, q, i, c, ref, done))) return;
  if (!c.phone && !c.email) { if (sure) throw new Stop(409, 'There is no phone and no email.'); await tell(h, q, { to: 'admins', icon: 'inbox', tone: 'amber', byItself: true, title: `Not clear: ${c.name}`, body: 'A lead came without a phone or email.', action: 'Look', page: 'duplicates', about: `intake:${id}` }); return done('bad', c.phoneRaw ? `The phone looks wrong: ${c.phoneRaw}` : 'No phone and no email'); }
  const [had] = sure ? [] : await whoIsIt(q, c);
  if (had) {
    const [t] = await q("insert into twins (kind, intake_id, lead_a, why, created_at) values ('door',$1,$2,$3,$4) returning id", [id, had.id, had.why, at(h.now())]), match = i.source === 'platform';
    await tell(h, q, { to: 'admins', icon: match ? 'rocket' : 'copy', tone: 'amber', byItself: true, title: `${match ? 'Platform Match:' : 'Twice?'} ${c.name}`, body: had.status === 'rejected' ? 'We said no to this person before, and they came again.' : `${had.why} as ${had.name}`, action: 'Look', page: match ? 'duplicates/platform' : 'duplicates', about: `twin:${t!.id}` });
    if (match && had.status === 'open' && had.owner_id) await tell(h, q, { to: had.owner_id, icon: 'rocket', title: `Is ${had.name} on FundRaiseo?`, body: 'The Admin looks at it. Keep calling.', action: 'See', page: `lead/${had.id}` });
    return done('held', had.why, had.id);
  }
  const source = c.source ?? i.source, l = await newLead(h, q, { ...c, source, onPlatform: i.source === 'platform', registeredAt: c.registeredAt ?? at(i.got_at.getTime()) });
  await addEvent(h, q, l.id, 'inbox', 'gold', i.source === 'platform' ? `${l.name} signed up on FundRaiseo` : `${l.name} filled our form`, `from ${await nameOf(q, 'source', source)}${c.campaign ? `, advert "${c.campaign}"` : ''}`, Date.parse(l.registered_at));
  if (i.source === 'platform') await savePlatform(h, q, l.id, c.platform ?? {});
  if (!c.phone && c.phoneRaw) await addEvent(h, q, l.id, 'phone', 'amber', 'The phone number looks wrong', c.phoneRaw);
  const who = await pickMember(h, q, l); await giveLead(h, q, l, who, '');
  if (i.source === 'platform') await tell(h, q, { to: 'admins', icon: 'rocket', quiet: true, title: `${l.name} signed up on FundRaiseo`, body: `A new lead${who ? `, with ${who.name}` : ', and nobody is free'}`, action: 'See', page: `lead/${l.id}` });
  await done('added', '', l.id); return l.id;
}
/** When everybody is full or away, the lead waits and the Admin is told. */
export async function tellAboutWaiting(h: House, q: Q) {
  await giveWaiting(h, q);
  const n = (await q("select count(*)::int as n from leads where status = 'open' and owner_id is null"))[0]!.n, open = (await q("select id, title from messages where about = 'full' and done_at is null"))[0], title = n === 1 ? '1 lead has nobody' : `${n} leads have nobody`;
  if (n && !open) await tell(h, q, { to: 'admins', icon: 'battery-full', tone: 'red', urgent: true, byItself: true, title, body: 'Every member is full or away.', action: 'Look', page: 'leads/nobody', about: 'full' });
  else if (n && open!.title !== title) await q('update messages set title = $1 where id = $2', [title, open!.id]); else if (!n && open) await workDone(h, q, 'full', null);
}
/** Looks for the same person two times among the people we have: same name and company, or "N. Jain" and "Neha Jain" at one company. */
export async function findTwins(h: House, q: Q) {
  const pairs = await q(`with p as (select id, status, name_key(name) as n, company_key(company) as c, on_platform from leads where status in ('open','review','client','rejected'))
    select a.id as a, b.id as b, a.status as sa, b.status as sb, a.on_platform <> b.on_platform as match, case when a.n = b.n and a.c = b.c then 'Same name and company' when a.n = b.n then 'Same name' else 'Same company, name looks the same' end as why
    from p a join p b on a.id < b.id and not (a.status = 'rejected' and b.status = 'rejected') where (a.n = b.n and a.n like '% %') or (a.c = b.c and a.c <> '' and split_part(a.n, ' ', 2) <> '' and split_part(a.n, ' ', 2) = split_part(b.n, ' ', 2) and left(a.n, 1) = left(b.n, 1) and least(length(split_part(a.n, ' ', 1)), length(split_part(b.n, ' ', 1))) = 1) limit 100`);
  const RANK: Record<string, number> = { client: 0, review: 1, open: 2, rejected: 3 }; let n = 0, match = 0;
  for (const p of pairs) { const [a, b] = RANK[p.sb]! < RANK[p.sa]! ? [p.b, p.a] : [p.a, p.b]; // the one that is further stays
    if ((await q("select 1 from twins where kind = 'list' and lead_a = any($1) and lead_b = any($1)", [[a, b]])).length) continue;
    await q("insert into twins (kind, lead_a, lead_b, why, created_at) values ('list',$1,$2,$3,$4)", [a, b, p.why, at(h.now())]); if (p.match) match++; else n++; }
  if (match) await tell(h, q, { to: 'admins', icon: 'rocket', tone: 'amber', kind: 'action', title: match === 1 ? 'Maybe a Platform Match' : `${match} maybe a Platform Match`, body: 'Somebody on FundRaiseo looks like a lead we have.', action: 'Look', page: 'duplicates/platform' });
  if (n) await tell(h, q, { to: 'admins', icon: 'copy', tone: 'amber', kind: 'action', title: n === 1 ? 'Maybe the same person twice' : `${n} pairs look the same`, body: 'Already in our list.', action: 'Look', page: 'duplicates/list' });
  return n + match;
}

/** Is this question about somebody on FundRaiseo? A new sign-up that looks like a lead we have, or two in our list and only one of them is there. */
export const MATCH = "case when t.kind = 'door' then i.source = 'platform' else a.on_platform <> b.on_platform end";
const EMPTY = ['website', 'linkedin', 'raising'] as const;
const BOXES = ['name', 'company', 'phone', 'email'] as const;
const joinForm = z.strictObject({ keep: z.strictObject(Object.fromEntries(BOXES.map((b) => [b, z.enum(['a', 'b', 'both'])])) as Record<(typeof BOXES)[number], z.ZodEnum<{ a: 'a'; b: 'b'; both: 'both' }>>) });
export function intake(app: FastifyInstance, h: House) {
  const q = h.db.q, SHOW = "l.id, l.code, l.name, l.company, l.phone, l.email, l.source, l.status, l.registered_at as since, l.on_platform as platform, o.name as owner";
  app.get('/api/twins', async (req) => {
    me(req, 'admin'); const pairs = await q(`select t.id, t.kind, t.status, t.why, t.lead_a, t.lead_b, coalesce(i.got_at, t.created_at) as at, i.clean, ${MATCH} as match from twins t left join intake i on i.id = t.intake_id join leads a on a.id = t.lead_a left join leads b on b.id = t.lead_b
      where a.status not in ('joined','forgotten') and (b.id is null or b.status not in ('joined','forgotten')) and (t.status = 'waiting' or (t.status = 'ignored' and i.source = 'platform')) order by t.id`);
    const undo = await q("select t.id, t.decided_at as at, coalesce(t.undo->>'nameA','') as a, coalesce(t.undo->>'nameB','') as b, t.undo->>'ref' is not null as match, p.name as by from twins t join leads l on l.id = t.lead_a and l.status not in ('joined','forgotten') left join people p on p.id = t.decided_by where t.status = 'joined' and t.undo is not null order by t.decided_at desc limit 20"), bad = await q("select id, clean, why, got_at as at from intake where status = 'bad' order by id");
    const all = new Map((await q(`select ${SHOW} from leads l left join people o on o.id = l.owner_id where l.id = any($1)`, [pairs.flatMap((d) => [d.lead_a, d.lead_b])])).map((l) => [l.id, l]));
    const box = (c: Row) => ({ name: c.name, company: c.company, phone: c.phone, email: c.email, source: c.source, since: c.registeredAt ?? null, ...(c.platform ? { platform: true, profile: c.platform.profile ?? 0 } : {}) }), out = { door: [] as Row[], platform: [] as Row[], list: [] as Row[], away: [] as Row[] };
    for (const d of pairs) {
      if (d.status === 'ignored') { out.away.push({ id: d.id, name: d.clean.name, company: d.clean.company, like: all.get(d.lead_a)!.name, at: d.at }); continue; }
      const door = d.kind === 'door', others = door ? (await whoIsIt(q, d.clean, d.lead_a)).map((l) => ({ id: l.id, code: l.code, name: l.name, company: l.company, status: l.status, why: l.why })) : [];
      out[d.match ? 'platform' : door ? 'door' : 'list'].push({ id: d.id, kind: d.kind, why: d.why, at: d.at, a: all.get(d.lead_a), b: door ? box(d.clean) : all.get(d.lead_b), others });
    }
    return { ...out, undo, bad: bad.map((b) => ({ id: b.id, why: b.why, at: b.at, ...box(b.clean) })) };
  });
  const open = async (q: Q, id: number) => { const [t] = await q("select * from twins where id = $1 and status = 'waiting' for update", [id]); if (!t) throw new Stop(409, 'Someone decided this already.'); return t; };
  const decide = (q: Q, id: number, status: string, by: number, undo: unknown = null) => q('update twins set status = $2, decided_at = $3, decided_by = $4, undo = $5 where id = $1', [id, status, at(h.now()), by, undo ? JSON.stringify(undo) : null]);

  app.post('/api/twins/:id/join', async (req) => {
    const p = me(req, 'admin'), { id } = idBox.parse(req.params), { keep } = joinForm.parse(req.body);
    return h.db.tx(async (q) => {
      await moving(q); const t = await open(q, id), [a] = await q('select * from leads where id = $1 for update', [t.lead_a]), door = t.kind === 'door', [i] = door ? await q('select * from intake where id = $1', [t.intake_id]) : [];
      const b = door ? i!.clean : (await q('select * from leads where id = $1 for update', [t.lead_b]))[0]!; if ([a!.status, door ? '' : b.status].some((s) => s === 'joined' || s === 'forgotten')) throw new Stop(409, 'Something changed here. Please open the page again.');
      const next = Object.fromEntries(BOXES.map((k) => [k, (keep[k] === 'b' ? b[k] : a![k]) || a![k] || b[k] || (k === 'company' ? '' : null)])) as Row;
      let kids: number[] = []; if (!door) { await q("update leads set status = 'joined', joined_into = $2, email = null, phone = null, next_on = null where id = $1", [b.id, a!.id]); kids = (await q('update leads set joined_into = $2 where joined_into = $1 returning id', [b.id, a!.id])).map((x) => x.id); }
      for (const k of ['phone', 'email'] as const) { // a third person has this one. Then it stays there, and the Admin looks at those two next
        const [other] = next[k] && next[k] !== a![k] ? (await allWith(q, k === 'phone' ? next[k] : null, k === 'email' ? next[k] : null, a!.id)).filter((x) => !x.old && x.id !== b.id) : []; if (!other) continue;
        if (!door || keep[k] === 'b') throw new Stop(409, `${other.name} has this ${k} too. Look at that person first.`);
        next[k] = a![k]; await q("insert into twins (kind, lead_a, lead_b, why, created_at) values ('list',$1,$2,$3,$4) on conflict do nothing", [a!.id, other.id, `Both look like ${b.name}`, at(h.now())]);
      }
      const fill = door ? EMPTY.filter((k) => !a![k] && b[k]) : [];
      const extraNotes = (['name', 'company'] as const).filter((k) => keep[k] === 'both' && a![k] && b[k] && a![k] !== b[k]).map((k) => `Also ${k}: ${b[k]}`);
      const aboutVal = extraNotes.length ? [a!.about, ...extraNotes].filter(Boolean).join(' · ') : a!.about;
      await q(`update leads set name = $2, company = $3, phone = $4, email = $5, about = $6, bad_email = bad_email and email is not distinct from $5${fill.map((k, n) => `, ${k} = $${n + 7}`).join('')} where id = $1`, [a!.id, next.name, next.company, next.phone, next.email, aboutVal, ...fill.map((k) => b[k])]);
      for (const k of ['phone', 'email'] as const) for (const v of new Set([a![k], b[k]])) if (v && v !== next[k]) await q('insert into also_known (lead_id, twin_id, kind, value, at) values ($1,$2,$3,$4,$5)', [a!.id, id, k, v, at(h.now())]);
      const facts = await factsOf(q, a!.id), ref = i?.source === 'platform' && b.platform?.ref ? String(b.platform.ref) : ''; let onNow = false, took: Row | null = null;
      if (door) {
        await q("update intake set status = 'noted', lead_id = $2 where id = $1", [t.intake_id, a!.id]);
        if (ref && facts?.platform_ref && facts.platform_ref !== ref) await q("insert into also_known (lead_id, twin_id, kind, value, at) values ($1,$2,'platform',$3,$4)", [a!.id, id, ref, at(h.now())]); // two accounts of one person: the first one stays the boss
        else if (ref) { await savePlatform(h, q, a!.id, b.platform); onNow = !a!.on_platform; }
      } else {
        await recount(q, a!.id); if (a!.status === 'open' && !a!.next_on && b.next_on) await q('update leads set next_on = $2 where id = $1', [a!.id, b.next_on]); await workDone(h, q, `lead:${b.id}`, p.id);
        if (b.on_platform && !a!.on_platform) { onNow = true; await q('update leads set on_platform = true where id = $1', [a!.id]); took = await takeAccount(h, q, b.id, a!.id); }
        await q("delete from twins where kind = 'list' and status = 'waiting' and id <> $1 and (lead_a = $2 or lead_b = $2)", [id, b.id]); await q("update twins set lead_a = $2 where kind = 'door' and status in ('waiting','ignored') and lead_a = $1", [b.id, a!.id]); // questions about the one who is gone go to the one who stays
      }
      const keptBoth = BOXES.filter((k) => keep[k] === 'both' && a![k] && b[k] && a![k] !== b[k]).map((k) => `${k}: ${b[k]}`);
      const lost = BOXES.filter((k) => keep[k] !== 'both' && a![k] && b[k] && a![k] !== b[k]).map((k) => (next[k] === a![k] ? b[k] : a![k]));
      const detail = [keptBoth.length ? `also kept: ${keptBoth.join(', ')}` : '', lost.length ? `not used: ${lost.join(', ')}` : ''].filter(Boolean).join(' · ');
      await addEvent(h, q, a!.id, 'copy', 'purple', `${p.name} joined ${ref ? `the FundRaiseo account of ${b.name}` : door ? 'a new form entry' : `${b.name} (${b.code})`}`, detail);
      if (onNow) { await addEvent(h, q, a!.id, 'rocket', 'green', `${next.name} is on FundRaiseo`, 'Platform Match'); if (a!.status === 'open' && a!.owner_id) await tell(h, q, { to: a!.owner_id, icon: 'rocket', tone: 'green', kind: 'action', title: `${next.name} is on FundRaiseo now`, body: 'Call and ask if they want to join.', action: 'See', page: `lead/${a!.id}` }); }
      if (door && a!.status === 'rejected') await tell(h, q, { to: 'admins', icon: 'archive-restore', kind: 'action', title: `${a!.name} came again`, body: 'Resting in Rejected leads. Bring back?', action: 'Look', page: 'all-rejected' });
      await decide(q, id, 'joined', p.id, { nameA: a!.name, nameB: b.name, status: a!.status, ref: ref || null, facts, took, kids, a: Object.fromEntries([...BOXES, ...EMPTY, 'next_on', 'bad_email', 'on_platform'].map((k) => [k, a![k]])), b: door ? null : Object.fromEntries(['status', 'email', 'phone', 'next_on', 'on_platform'].map((k) => [k, b[k]])) });
      await workDone(h, q, `twin:${id}`, p.id); return { ok: true, id: a!.id };
    });
  });
  app.post('/api/twins/:id/different', async (req) => {
    const p = me(req, 'admin'), { id } = idBox.parse(req.params);
    return h.db.tx(async (q) => {
      await moving(q); const t = await open(q, id); let lead: number | undefined;
      if (t.kind === 'door') { // two different people cannot own one phone: the new one keeps what is new
        const c = (await q('select clean from intake where id = $1', [t.intake_id]))[0]!.clean, all = await whoIsIt(q, c), [x] = (await allWith(q, c.phone, null)).filter((l) => !l.old), [y] = (await allWith(q, null, c.email)).filter((l) => !l.old);
        if ((x && y) || (x && !c.email) || (y && !c.phone)) throw new Stop(409, x && y ? 'Phone and email are both known already. Then it is the same person.' : `The ${x ? 'phone' : 'email'} is all we have, and it is known already. Then it is the same person.`);
        await q('update intake set clean = clean || $2::jsonb where id = $1', [t.intake_id, JSON.stringify({ ...(x ? { phone: null, about: `${c.about ? c.about + '. ' : ''}Same phone as ${x.name}` } : {}), ...(y ? { email: null, about: `${c.about ? c.about + '. ' : ''}Same email as ${y.name}` } : {}) })]);
        lead = await oneEntry(h, q, t.intake_id, true) as number; if (c.platform?.ref) await q("update intake set lead_id = $2 where source = 'platform' and clean->'platform'->>'ref' = $1", [String(c.platform.ref), lead]);
        for (const l of all) await q("insert into twins (kind, lead_a, lead_b, why, status, created_at, decided_at, decided_by) values ('list',$1,$2,$3,'different',$4,$4,$5) on conflict do nothing", [l.id, lead, l.why, at(h.now()), p.id]); // so the nightly look does not ask the same thing again
      }
      if (t.kind === 'door' && (await q("select 1 from intake where id = $1 and source = 'platform'", [t.intake_id])).length) { const [a] = await q('select id, name, status from leads where id = $1', [t.lead_a]); if (a?.status === 'open') await tellTheirs(h, q, a.id, { icon: 'users', tone: 'purple', title: `${a.name}: not the same person`, body: 'Somebody else signed up on FundRaiseo. Keep calling.', action: 'See' }, p.id); }
      await decide(q, id, 'different', p.id); await workDone(h, q, `twin:${id}`, p.id); return { ok: true, id: lead };
    });
  });
  app.post('/api/twins/:id/ignore', async (req) => { const p = me(req, 'admin'), { id } = idBox.parse(req.params); return h.db.tx(async (q) => { const t = await open(q, id); if (t.intake_id) await q("update intake set status = 'ignored' where id = $1", [t.intake_id]); await decide(q, id, 'ignored', p.id); await workDone(h, q, `twin:${id}`, p.id); return { ok: true }; }); });
  app.post('/api/twins/:id/again', async (req) => { // a sign-up that was put away: ask again
    me(req, 'admin'); const { id } = idBox.parse(req.params);
    return h.db.tx(async (q) => { const [t] = await q("select t.* from twins t join intake i on i.id = t.intake_id where t.id = $1 and t.status = 'ignored' and i.source = 'platform' for update of t", [id]); if (!t) throw new Stop(409, 'This is not put away any more.'); await q("update twins set status = 'waiting', decided_at = null, decided_by = null where id = $1", [id]); await q("update intake set status = 'held' where id = $1", [t.intake_id]); return { ok: true }; });
  });
  app.post('/api/twins/:id/other', async (req) => { // the entry looks like two people we have: compare it with the other one
    me(req, 'admin'); const { id } = idBox.parse(req.params), { leadId } = z.strictObject({ leadId: z.number().int().positive() }).parse(req.body);
    return h.db.tx(async (q) => { const t = await open(q, id), l = t.kind === 'door' ? (await whoIsIt(q, (await q('select clean from intake where id = $1', [t.intake_id]))[0]!.clean)).find((x) => x.id === leadId) : null; if (!l) throw new Stop(409, 'This person does not fit any more.'); await q('update twins set lead_a = $2, why = $3 where id = $1', [id, l.id, l.why]); await q('update intake set lead_id = $2 where id = $1', [t.intake_id, l.id]); return { ok: true }; });
  });
  app.post('/api/twins/:id/undo', async (req) => {
    const p = me(req, 'admin'), { id } = idBox.parse(req.params);
    return h.db.tx(async (q) => {
      await moving(q); const [t] = await q("select * from twins where id = $1 and status = 'joined' and undo is not null for update", [id]); if (!t) throw new Stop(409, 'This cannot be undone any more.');
      const u = t.undo, A = t.lead_a, [a] = await q('select * from leads where id = $1 for update', [A]); if (a!.status === 'joined') throw new Stop(409, `${u.nameA} was joined again later. Take that back first.`);
      const cameOn = (u.ref || u.took) && !u.a.on_platform; if (cameOn && u.status && a!.status !== u.status && ['review', 'client'].includes(a!.status)) throw new Stop(409, `${a!.name} is ${a!.status === 'client' ? 'a client' : 'waiting for your yes'} now, with this FundRaiseo account. It cannot be taken back any more.`);
      for (const [phone, email, not] of [[u.a.phone, u.a.email, A], ...(u.b ? [[u.b.phone, u.b.email, A]] : [])] as [string | null, string | null, number][]) { const [x] = (await allWith(q, phone, email, not)).filter((l) => !l.old && l.id !== t.lead_b); if (x) throw new Stop(409, `${x.name} has this phone or email now. Look at that person first.`); }
      const has = [...BOXES, ...EMPTY, 'next_on', 'bad_email', 'on_platform'].filter((k) => k in u.a); await q(`update leads set ${has.map((k, n) => `${k} = $${n + 2}`).join(', ')} where id = $1`, [A, ...has.map((k) => u.a[k])]);
      if (t.kind === 'list') { if (u.took ? u.took.moved : u.took === undefined && !u.a.on_platform && u.b.on_platform) await q('update clients set lead_id = $2 where lead_id = $1', [A, t.lead_b]); else if (u.took) { const now = await factsOf(q, A); await putFacts(q, A, u.facts); await putFacts(q, t.lead_b, now ?? u.took.theirs); } if (u.took && !u.facts?.asked_at) await workDone(h, q, `road:${A}`, p.id); await q('update leads set status = $2, email = $3, phone = $4, next_on = $5, joined_into = null where id = $1', [t.lead_b, u.b.status, u.b.email, u.b.phone, u.b.next_on]); if (u.kids?.length) await q('update leads set joined_into = $2 where id = any($1) and joined_into = $3', [u.kids, t.lead_b, A]); await recount(q, t.lead_b); }
      else {
        await q("update intake set status = 'held' where id = $1", [t.intake_id]);
        if (u.ref) { // the FundRaiseo account goes away from this person, with the newest facts kept for the next answer
          const [now] = await q('select platform_ref from clients where lead_id = $1', [A]);
          if (now?.platform_ref === u.ref) { if (u.facts) await putFacts(q, A, u.facts); else await q('delete from clients where lead_id = $1', [A]); await q('delete from news where lead_id = $1 and at >= $2', [A, at(t.decided_at.getTime())]); if (!u.facts?.asked_at) await workDone(h, q, `road:${A}`, p.id); }
          await q("update intake i set clean = i.clean || jsonb_build_object('platform', x.p) from (select clean->'platform' as p from intake where source = 'platform' and clean->'platform'->>'ref' = $2 order by id desc limit 1) x where i.id = $1", [t.intake_id, u.ref]);
        }
      }
      await q('delete from also_known where twin_id = $1', [id]); await recount(q, A); await q("update twins set status = $2, undo = null, decided_at = null, decided_by = null where id = $1", [id, t.kind === 'door' ? 'waiting' : 'undone']);
      await addEvent(h, q, A, 'undo-2', 'amber', `${p.name} took the join back`, u.nameB); await note(h, q, req, p, `Took a join back: {${A}}`, false, 'change'); return { ok: true };
    });
  });
  app.post('/api/intake/:id/ignore', async (req) => { const p = me(req, 'admin'), { id } = idBox.parse(req.params); await q("update intake set status = 'ignored' where id = $1 and status = 'bad'", [id]); await workDone(h, q, `intake:${id}`, p.id); return { ok: true }; });
}
