// Stage 4: more for one person of the team. Which leads, how many, away, a new password, a lost phone, leaving.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Q } from './db.ts';
import { MINUTE } from '../shared/door.ts';
import { cleanJobs, jobsText, MIN_ADMINS } from '../shared/jobs.ts';
import { LEVEL_PAPERS } from '../shared/papers.ts';
import { accessForm, askForm, codeBox, idBox, pid } from '../shared/forms.ts';
import { at, moving, note, post, Stop, tell, workDone, type House } from './house.ts';
import { findPerson, getPerson, newLink, USED, useCode, welcomeLetter, WRONG_CODE } from './door.ts';
import { me } from './inside.ts';
import { addEvent, member } from './leads.ts';
import { giveWaiting } from './give.ts';

const slow = (max: number) => ({ config: { rateLimit: { max, timeWindow: 10 * MINUTE } } });
const find = async (q: Q, id: number) => { const p = await getPerson(q, id); if (!p || p.status === 'stopped') throw new Stop(404, 'We cannot find this person.'); return p; };
/** Signed out everywhere, and no old link works any more. */
const shut = async (h: House, q: Q, id: number) => { for (const t of ['sessions', 'computers']) await q(`delete from ${t} where person_id = $1`, [id]); await q('update links set used_at = $1 where person_id = $2 and used_at is null', [at(h.now()), id]); };

export function people(app: FastifyInstance, h: House) {
  app.post('/api/people/add', slow(30), async (req) => {
    const a = me(req, 'admin'), f = askForm.pick({ name: true, email: true, phone: true }).extend(accessForm.shape).parse(req.body), jobs = cleanJobs(f.jobs);
    return h.db.tx(async (q) => {
      const old = await findPerson(q, f.email); if (old && old.status !== 'stopped') throw new Stop(409, `${old.name} is in the team already.`, { box: 'email' });
      const papers = jobs.includes('delight') ? f.papers : LEVEL_PAPERS.basic;
      const [p] = old ? await q("update people set name = $2, phone = $3, jobs = $4, papers = $5, status = 'invited', password_hash = null, phone_key = null, phone_key_new = null, away = false where id = $1 returning id", [old.id, f.name, f.phone, jobs, papers]) : await q('insert into people (name, email, phone, jobs, papers, created_at) values ($1,$2,$3,$4,$5,$6) returning id', [f.name, f.email, f.phone, jobs, papers, at(h.now())]);
      for (const r of await q("update requests set status = 'yes', decided_at = $1, decided_by = $2 where email = $3 and kind = 'come_in' and status = 'waiting' returning id", [at(h.now()), a.id, f.email])) await workDone(h, q, `request:${r.id}`, a.id);
      await post(h, q, f.email, 'open', welcomeLetter(f.name, await newLink(h, q, p!.id, 'open'))); await note(h, q, req, a, `Added ${f.name}: ${jobsText(jobs)}`, jobs.includes('admin'), 'change');
      if (jobs.includes('admin')) await tell(h, q, { to: 'admins', icon: 'crown', tone: 'amber', title: `${f.name} is an Admin now`, body: `${a.name} added them.` }); else await tell(h, q, { to: 'admins', icon: 'user-plus', tone: 'green', title: `${f.name} is in the team now`, body: `${a.name} added them. ${jobsText(jobs)}`, page: 'team' }); return { id: p!.id };
    });
  });
  app.post('/api/people/:id/takes', async (req) => {
    const a = me(req, 'admin'), { id } = idBox.parse(req.params), f = z.strictObject({ takes: z.array(z.enum(['linkedin', 'meta', 'platform'])).max(3), most: z.number().int().min(0).max(200), away: z.boolean() }).parse(req.body);
    return h.db.tx(async (q) => {
      const p = await find(q, id), [old] = await q('select takes, most_a_day as most, away from people where id = $1', [id]); if (!p.jobs.includes('member')) throw new Stop(409, `${p.name} does not call leads.`);
      await q('update people set takes = $2, most_a_day = $3, away = $4 where id = $1', [id, f.takes, f.most, f.away]); const says = [old!.away !== f.away ? (f.away ? 'is away' : 'is back') : '', `new leads: ${f.takes.length ? f.takes.map((t) => ({ linkedin: 'LinkedIn', meta: 'Meta', platform: 'Platform' })[t]).join(', ') : 'none'}, most ${f.most} a day`].filter(Boolean).join(', ');
      await note(h, q, req, a, `${p.name} ${says}`, false, 'change'); if (id !== a.id) await tell(h, q, { to: id, icon: old!.away !== f.away ? 'palmtree' : 'shuffle', title: old!.away !== f.away ? (f.away ? 'You are away' : 'Welcome back!') : 'Your new leads changed', body: old!.away !== f.away && f.away ? 'You get no new leads until you are back.' : `${says[0]!.toUpperCase()}${says.slice(1)}.` });
      if ((await q("select value from settings where name = 'frozen'"))[0]?.value?.on !== true) await giveWaiting(h, q); return { ok: true };
    });
  });
  app.post('/api/people/:id/new-password', slow(20), async (req) => {
    const a = me(req, 'admin'), p = await find(h.db.q, idBox.parse(req.params).id); if (!p.password_hash) throw new Stop(409, `${p.name} has no password yet. Send the door link again.`);
    await h.db.tx(async (q) => { await post(h, q, p.email, 'reset', { title: 'Pick a new password', hello: `Hello ${p.name}!`, lines: [`${a.name} sent you this letter, so you can pick a new password.`, 'Press the button and pick one.'], button: { words: 'Pick a new password', link: await newLink(h, q, p.id, 'reset') }, foot: 'This link works one time only, for 30 minutes.' }); await note(h, q, req, a, `Sent ${p.name} a letter for a new password`, false, 'change'); });
    return { ok: true };
  });
  // The old phone AND the old password stop. Only the letter opens the door again, so a thief with one of them stays outside.
  app.post('/api/people/:id/lost-phone', slow(10), async (req) => {
    const a = me(req, 'admin'), { id } = idBox.parse(req.params), f = z.strictObject({ saw: z.literal(true, 'See the person first.'), code: codeBox }).parse(req.body); if (id === a.id) throw new Stop(409, 'Another Admin must do this for you.');
    const p = await find(h.db.q, id); if (!p.phone_key) throw new Stop(409, `${p.name} has no phone connected.`);
    const r = await useCode(h, h.db.q, a.id, a.phone_key!, f.code); if (r !== 'ok') { if (r === 'wrong') await note(h, h.db.q, req, a, 'Wrong phone code', true); throw new Stop(400, r === 'used' ? USED : WRONG_CODE); }
    await h.db.tx(async (q) => {
      await q('update people set phone_key = null, phone_key_new = null, password_hash = null, pin_hash = null where id = $1', [id]); await shut(h, q, id); await workDone(h, q, `phone:${id}`, a.id);
      await post(h, q, p.email, 'open', { title: 'Connect your new phone', hello: `Hello ${p.name}!`, lines: ['Your old phone does not work for our app any more.', 'Press the button, pick a new password and connect your new phone.'], button: { words: 'Open my door', link: await newLink(h, q, id, 'open') }, foot: 'This link works one time only, for 48 hours.' });
      await note(h, q, req, a, `Stopped ${p.name}'s old phone`, true, 'change'); await tell(h, q, { to: 'admins', icon: 'smartphone', tone: 'amber', title: `${p.name} gets a new phone`, body: `${a.name} stopped the old one.` });
    });
    return { ok: true };
  });

  app.get('/api/people/:id/work', async (req) => {
    me(req, 'admin'); const { id } = idBox.parse(req.params), q = h.db.q, p = await find(q, id);
    return { leads: (await q("select count(*)::int as n from leads where owner_id = $1 and status = 'open'", [id]))[0]!.n, brought: (await q("select count(*)::int as n from leads where brought_by = $1 and status = 'client'", [id]))[0]!.n, clients: await q('select l.id, l.name, x.roadshow, x.mis from helpers x join leads l on l.id = x.lead_id where x.person_id = $1 and x.until_at is null order by l.name', [id]),
      members: await q("select id, name, away from people where status = 'active' and 'member' = any(jobs) and id <> $1 order by name", [id]), helpers: await q("select id, name from people where status = 'active' and 'delight' = any(jobs) and id <> $1 order by name", [id]), me: p.name };
  });
  app.post('/api/people/:id/leave', slow(10), async (req) => {
    const a = me(req, 'admin'), { id } = idBox.parse(req.params), f = z.strictObject({ leadsTo: z.array(pid).max(50).default([]), clientsTo: pid.nullable().default(null) }).parse(req.body); if (id === a.id) throw new Stop(409, 'Another Admin must do this for you.');
    return h.db.tx(async (q) => {
      await moving(q); const p = await find(q, id), admins = await q("select id from people where 'admin' = any(jobs) and status = 'active' for update");
      if (p.jobs.includes('admin') && admins.filter((x) => x.id !== id).length < MIN_ADMINS) throw new Stop(409, 'We always need two Admins. Make someone else Admin first.');
      const team = []; for (const m of f.leadsTo) { if (m === id) throw new Stop(400, 'Please pick somebody else.'); team.push(await member(q, m)); }
      const open = await q("select l.* from leads l where owner_id = $1 and status = 'open' order by next_on nulls last, registered_at", [id]), load = new Map((await q("select owner_id, count(*)::int as n from leads where status = 'open' group by 1")).map((x) => [x.owner_id, x.n as number]));
      if (open.length && !team.length) throw new Stop(400, 'Who gets the open leads? Pick one person or more.');
      await q("update people set status = 'stopped', phone_key = null, phone_key_new = null, password_hash = null where id = $1", [id]); await shut(h, q, id); await q('delete from give_rules where person_id = $1', [id]);
      const got = new Map<number, number>();
      for (const l of open) { const to = team.reduce((x, y) => ((load.get(y.id) ?? 0) < (load.get(x.id) ?? 0) ? y : x)); await q('update leads set owner_id = $1, given_at = $2 where id = $3', [to.id, at(h.now()), l.id]); await workDone(h, q, `lead:${l.id}`, null); await addEvent(h, q, l.id, 'user-check', 'purple', `Given to ${to.name}`, `${p.name} left the team`); load.set(to.id, (load.get(to.id) ?? 0) + 1); got.set(to.id, (got.get(to.id) ?? 0) + 1); }
      for (const [to, n] of got) await tell(h, q, { to, icon: 'gift', urgent: true, title: `${n} ${n === 1 ? 'lead' : 'leads'} from ${p.name}`, body: `${p.name} left. Read the story, then call.`, action: 'See', page: 'my-leads' });
      await q("update leads set owner_id = null where owner_id = $1 and status in ('asked','review')", [id]);
      const help = await q('select x.*, l.name from helpers x join leads l on l.id = x.lead_id where x.person_id = $1 and x.until_at is null', [id]), next = f.clientsTo ? await getPerson(q, f.clientsTo) : null; if (f.clientsTo && (!next || next.status !== 'active' || !next.jobs.includes('delight') || next.id === id)) throw new Stop(409, 'This person cannot take clients.');
      for (const x of help) { await q('update helpers set until_at = $1 where id = $2', [at(h.now()), x.id]); if (next) { const { helpWith } = await import('./clients.ts'); await helpWith(h, q, x.lead_id, next, { roadshow: x.roadshow, mis: x.mis, papers: x.papers }, a); } }
      await q("update meetings set person_id = $2 where person_id = $1 and status = 'booked'", [id, next?.id ?? team[0]?.id ?? a.id]);
      if (help.length && !next) await tell(h, q, { to: 'admins', icon: 'gift', tone: 'amber', title: `${help.length} ${help.length === 1 ? 'client has' : 'clients have'} nobody`, body: help.map((x) => x.name).slice(0, 4).join(', '), action: 'Look', page: 'roadshows' });
      await q('update messages set done_at = $1 where to_person = $2 and done_at is null', [at(h.now()), id]); for (const k of ['phone', 'lock', 'unlock']) await workDone(h, q, `${k}:${id}`, a.id);
      await note(h, q, req, a, `${p.name} left: stopped the access, handed over ${open.length} leads and ${help.length} clients`, true, 'change'); return { leads: open.length, clients: help.length };
    });
  });
}
