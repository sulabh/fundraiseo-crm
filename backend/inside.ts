// Inside the app: my own things (menu, messages, password, phone), and Team & access for Admins.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Q } from './db.ts';
import { MINUTE } from '../shared/door.ts';
import { dayName, daysFrom, indiaDay, lc } from '../shared/days.ts';
import * as F from '../shared/forms.ts';
import { cleanJobs, hasOwnWork, jobsText, MIN_ADMINS, type Job } from '../shared/jobs.ts';
import { LEVEL_PAPERS, papersText } from '../shared/papers.ts';
import { at, note, post, Stop, tell, workDone, type House, type Person } from './house.ts';
import { syncNow } from './connect.ts';
import { MATCH } from './intake.ts';
import { redNow } from './notices.ts';
import * as L from './locks.ts';
import { getPerson, newLink, picture, savePassword, USED, useCode, welcomeLetter, WRONG_CODE } from './door.ts';

const id = z.strictObject({ id: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER) });
const slow = (max: number, timeWindow = 10 * MINUTE) => ({ config: { rateLimit: { max, timeWindow } } });

/** Every page inside asks this first. No sign-in, no answer. */
export function me(req: FastifyRequest, job?: Job): Person {
  if (req.seat?.stage !== 'in') throw new Stop(401, 'Please sign in.');
  if (job && !req.seat.person.jobs.includes(job)) throw new Stop(403, 'This page is not for your job.');
  return req.seat.person;
}
const frozen = async (q: Q) => (await q("select value from settings where name = 'frozen'"))[0]?.value ?? { on: false };

async function changeAccess(q: Q, p: Person, form: F.AccessForm) {
  const jobs = cleanJobs(form.jobs);
  const papers = jobs.includes('delight') ? form.papers : LEVEL_PAPERS.basic;
  if (p.jobs.includes('admin') && !jobs.includes('admin')) {
    const admins = await q("select id from people where 'admin' = any(jobs) and status = 'active' for update");
    if (admins.filter((a) => a.id !== p.id).length < MIN_ADMINS) throw new Stop(409, 'We always need two Admins. Make someone else Admin first.');
  }
  await q('update people set jobs = $1, papers = $2 where id = $3', [jobs, papers, p.id]);
  return { jobs, papers, text: jobsText(jobs) + (jobs.includes('delight') ? `, papers: ${papersText(papers)}` : '') };
}
async function tellAdminsAboutAdmin(h: House, q: Q, name: string, by: string) {
  await tell(h, q, { to: 'admins', icon: 'crown', tone: 'amber', title: `${name} is an Admin now`, body: `${by} said yes.`, action: 'OK' });
}

/** "Call Riya Shah, she is due today." These come from the lead list itself, so they go away when the call is saved. */
async function dueNow(h: House, p: Person) {
  const t = indiaDay(h.now()), rows = await h.db.q(`select id, name, next_on, calls, registered_at from leads where owner_id = $1 and status = 'open' and coalesce(india_day(last_call_at) < $2::date, true)
    and (next_on <= $2::date or (calls = 0 and india_day(registered_at) <= $2::date - 2)) order by next_on nulls last, registered_at`, [p.id, t]);
  const due = rows.filter((r) => r.next_on), fresh = rows.filter((r) => !r.next_on), more = due.length - 3;
  const say = (r: any, icon: string, tone: string, title: string, body: string) => ({ id: `lead-${r.id}`, admin: false, urgent: true, icon, tone, kind: body === 'Due today' ? 'soon' : 'action', title, body, action: 'Call', page: `lead/${r.id}`, stays: true, at: null });
  return [...due.slice(0, 3).map((r) => say(r, 'phone', 'red', `Call ${r.name}`, r.next_on === t ? 'Due today' : `Late since ${lc(dayName(r.next_on, t))}`)),
    ...(more > 0 ? [{ ...say(due[3], 'phone', 'red', `${more} more to call`, 'Due today or late'), id: 'more', page: 'today', action: 'See' }] : []),
    ...fresh.slice(0, 2).map((r) => say(r, 'clock', 'amber', `${r.name} is waiting`, `${daysFrom(indiaDay(r.registered_at.getTime()), t)} days, no call yet`))];
}

export function inside(app: FastifyInstance, h: House) {
  app.get('/api/me', async (req) => {
    const p = me(req), admin = p.jobs.includes('admin');
    const rows = await h.db.q(`select id, to_person, urgent, icon, tone, kind, title, body, action, page, by_itself, created_at from messages m
      where done_at is null and not quiet and (to_person = $1 or ($2 and to_person is null)) and not exists (select 1 from message_reads r where r.message_id = m.id and r.person_id = $1) order by urgent desc, id desc limit 200`, [p.id, admin]);
    const [asked] = await h.db.q("select 1 from requests where person_id = $1 and status = 'waiting'", [p.id]);
    const [team] = admin ? await h.db.q("select count(*)::int as n from requests where status = 'waiting'") : [];
    const [aCounts] = admin ? await h.db.q(`select
      (select count(*)::int from leads where status = 'asked') as pending,
      (select count(*)::int from leads where status = 'open' and calls = 0) as "notCalled",
      (select count(*)::int from leads where status in ('client','review') or (status = 'open' and on_platform)) + (select count(*)::int from twins t left join intake i on i.id = t.intake_id join leads a on a.id = t.lead_a left join leads b on b.id = t.lead_b where t.status = 'waiting' and a.status not in ('joined','forgotten') and (b.id is null or b.status not in ('joined','forgotten')) and (${MATCH})) as onboarded,
      (select count(*)::int from twins where status = 'waiting') + (select count(*)::int from intake where status = 'bad') as duplicates,
      (select count(*)::int from feedback where status = 'new') as feedback`) : [];
    const [mCounts] = p.jobs.includes('member') ? await h.db.q("select count(*)::int as \"notCalled\" from leads where owner_id = $1 and status = 'open' and calls = 0", [p.id]) : [];
    const mine = [...(p.jobs.includes('member') ? await dueNow(h, p) : []), ...(admin ? await redNow(h) : [])], [last] = await h.db.q('select coalesce(max(id), 0) as id from messages where $2 or to_person = $1', [p.id, admin]);
    return {
      id: p.id, name: p.name, email: p.email, jobs: p.jobs, papers: p.papers, night: p.night,
      build: h.build, askedForMore: !!asked, frozen: await frozen(h.db.q),
      counts: {
        team: team?.n ?? 0,
        pending: aCounts?.pending ?? 0,
        notCalled: aCounts?.notCalled ?? 0,
        myNotCalled: mCounts?.notCalled ?? 0,
        onboarded: aCounts?.onboarded ?? 0,
        duplicates: aCounts?.duplicates ?? 0,
        feedback: aCounts?.feedback ?? 0,
      },
      sync: admin ? await syncNow(h) : null, newest: Number(last!.id),
      messages: [...mine, ...rows.map((m) => ({ id: m.id, admin: m.to_person === null, urgent: m.urgent, icon: m.icon, tone: m.tone, kind: m.kind, title: m.title, body: m.body, action: m.action, page: m.page, stays: m.by_itself, at: m.created_at }))],
    };
  });

  app.post('/api/me/night', async (req) => {
    const p = me(req);
    await h.db.q('update people set night = $1 where id = $2', [F.switchForm.parse(req.body).on, p.id]);
    return { ok: true };
  });

  app.post('/api/me/pin', slow(10), async (req) => {
    const p = me(req), f = F.changePinForm.parse(req.body);
    if (!p.password_hash || !(await L.samePassword(f.current, p.password_hash))) {
      await note(h, h.db.q, req, p, 'Wrong password when changing PIN', true);
      throw new Stop(400, 'Your password of today is not right.');
    }
    if (f.pin !== f.again) throw new Stop(400, 'The two PINs are not the same.');
    const hash = await L.hashPassword(f.pin);
    await h.db.tx(async (q) => {
      await q('update people set pin_hash = $1 where id = $2', [hash, p.id]);
      await note(h, q, req, p, 'Changed personal PIN');
    });
    return { ok: true };
  });

  app.post('/api/me/password', slow(8), async (req) => {
    const p = me(req), f = F.changePasswordForm.parse(req.body);
    if (!p.password_hash || !(await L.samePassword(f.current, p.password_hash))) {
      await note(h, h.db.q, req, p, 'Wrong password when changing it', true);
      throw new Stop(400, 'Your password of today is not right.');
    }
    await h.db.tx(async (q) => {
      await savePassword(h, q, p, f.password, f.again);
      await q('delete from sessions where person_id = $1 and fingerprint <> $2', [p.id, req.seat!.session]);
      await q('update links set used_at = $1 where person_id = $2 and used_at is null', [at(h.now()), p.id]);
      await post(h, q, p.email, 'changed', { title: 'Your password was changed', hello: `Hello ${p.name}!`, lines: ['Your password is new now.', 'It was not you? Tell the Admin at once.'] });
      await note(h, q, req, p, 'Changed the password');
      await tell(h, q, { to: 'admins', icon: 'key-round', quiet: true, title: `${p.name} changed the password`, body: 'Done on the own page. Nothing to do.', action: 'See', page: `team/person/${p.id}` });
    });
    return { ok: true };
  });

  // A new phone: first a code from the old one, then a code from the new one.
  app.post('/api/me/new-phone', slow(10), async (req) => {
    const p = me(req), { code } = F.codeForm.parse(req.body);
    const r = await useCode(h, h.db.q, p.id, p.phone_key!, code);
    if (r !== 'ok') { if (r === 'wrong') await note(h, h.db.q, req, p, 'Wrong phone code', true); throw new Stop(400, r === 'used' ? USED : WRONG_CODE); }
    const key = L.newPhoneKey();
    await h.db.q('update people set phone_key_new = $1 where id = $2', [L.lock(key, h.key), p.id]);
    return picture(key, p.email);
  });
  app.post('/api/me/new-phone/finish', slow(20), async (req) => {
    const p = me(req), { code } = F.codeForm.parse(req.body);
    if (!p.phone_key_new) throw new Stop(409, 'Please start again.');
    const step = L.checkCode(L.unlock(p.phone_key_new, h.key), code, h.now());
    if (step === null) throw new Stop(400, WRONG_CODE);
    await h.db.tx(async (q) => {
      await q('update people set phone_key = phone_key_new, phone_key_new = null, phone_key_step = $1 where id = $2', [step, p.id]);
      await q('delete from computers where person_id = $1', [p.id]);
      await q('delete from sessions where person_id = $1 and fingerprint <> $2', [p.id, req.seat!.session]);
      await post(h, q, p.email, 'changed', { title: 'A new phone is connected', hello: `Hello ${p.name}!`, lines: ['Your code now comes from your new phone.', 'It was not you? Tell the Admin at once.'] });
      await note(h, q, req, p, 'Connected a new phone', true);
    });
    return { ok: true };
  });
  app.post('/api/me/sign-out-others', async (req) => {
    const p = me(req);
    await h.db.tx(async (q) => {
      await q('delete from sessions where person_id = $1 and fingerprint <> $2', [p.id, req.seat!.session]);
      await q('delete from computers where person_id = $1', [p.id]);
      await note(h, q, req, p, 'Signed out everywhere else');
    });
    return { ok: true };
  });

  app.post('/api/me/ask-more', slow(10), async (req) => {
    const p = me(req), f = F.askMoreForm.parse(req.body);
    if (p.jobs.includes('delight')) throw new Stop(409, 'You have this already.');
    await h.db.tx(async (q) => {
      const [r] = await q(`insert into requests (kind, person_id, name, email, phone, wants, note, created_at) values ('more',$1,$2,$3,$4,'{delight}',$5,$6)
        on conflict (email, kind) where status = 'waiting' do nothing returning id`, [p.id, p.name, p.email, p.phone, f.note, at(h.now())]);
      if (!r) throw new Stop(409, 'You asked already. The Admin will answer.');
      await tell(h, q, { to: 'admins', icon: 'hand-heart', tone: 'amber', byItself: true, title: `${p.name} asks for more`, body: 'Wants Customer Delight too', action: 'Look', page: 'team', about: `request:${r.id}` });
      await note(h, q, req, p, 'Asked for Customer Delight');
    });
    return { ok: true };
  });

  // ---------------- Admin only from here
  app.post('/api/freeze', async (req) => {
    const p = me(req, 'admin'), { on } = F.switchForm.parse(req.body);
    await h.db.tx(async (q) => {
      await q(`insert into settings (name, value, changed_at) values ('frozen', $1, $2) on conflict (name) do update set value = excluded.value, changed_at = excluded.changed_at`, [{ on, by: p.name, at: at(h.now()) }, at(h.now())]);
      await note(h, q, req, p, on ? 'Froze everything' : 'Unfroze everything', true, 'change'); await workDone(h, q, 'frozen', p.id);
      if (on) await tell(h, q, { to: 'admins', icon: 'snowflake', tone: 'red', byItself: true, title: `${p.name} froze everything`, body: 'New leads wait at the door.', action: 'See', page: 'syncs', about: 'frozen' }); else await tell(h, q, { to: 'admins', icon: 'snowflake', tone: 'green', title: `${p.name} started everything again`, body: 'Waiting leads come in.' });
    });
    return { ok: true };
  });

  app.get('/api/team', async (req) => {
    me(req, 'admin');
    const now = at(h.now());
    const requests = await h.db.q(`select r.id, r.kind, r.person_id as "personId", r.name, r.email, r.phone, r.wants, r.note, r.created_at as at, p.jobs, p.papers
      from requests r left join people p on p.id = r.person_id where r.status = 'waiting' order by r.id`);
    const people = await h.db.q(`select p.id, p.name, p.email, p.phone, p.status, p.jobs, p.papers, p.created_at as since, p.last_in_at as "lastIn", p.takes, p.most_a_day as most, p.away, p.phone_key is not null as "hasPhone", (select count(*) from leads l where l.owner_id = p.id and l.status = 'open')::int as open, (select count(distinct x.lead_id) from helpers x join clients c on c.lead_id = x.lead_id where x.person_id = p.id and x.until_at is null and x.roadshow and c.closed_at is null)::int as roadshows,
      (select t.locked_until from wrong_tries t where t.email = p.email and t.locked_until > $1) as "lockedUntil"
      from people p where p.status <> 'stopped' order by p.name`, [now]);
    const blocked = await h.db.q(`select r.id, r.name, r.email, r.note, r.decided_at as at, d.name as by from requests r left join people d on d.id = r.decided_by
      where r.kind = 'come_in' and r.status = 'no' and not exists (select 1 from people p where p.email = r.email)
      and not exists (select 1 from requests n where n.email = r.email and n.kind = 'come_in' and n.id > r.id) order by r.id desc limit 100`);
    return { requests, people, blocked };
  });

  app.post('/api/requests/:id/yes', async (req) => {
    const a = me(req, 'admin'), r = id.parse(req.params), f = F.accessForm.parse(req.body);
    return h.db.tx(async (q) => {
      const [x] = await q("update requests set status = 'yes', decided_at = $1, decided_by = $2 where id = $3 and status = 'waiting' returning *", [at(h.now()), a.id, r.id]);
      if (!x) throw new Stop(409, 'Someone answered this already.');
      await workDone(h, q, `request:${x.id}`, a.id);
      const jobs = cleanJobs(f.jobs);
      if (x.kind === 'come_in') {
        const [n] = await q(`insert into people (name, email, phone, jobs, papers, created_at) values ($1,$2,$3,$4,$5,$6) on conflict (email) do nothing returning id`,
          [x.name, x.email, x.phone, jobs, jobs.includes('delight') ? f.papers : LEVEL_PAPERS.basic, at(h.now())]);
        if (!n) throw new Stop(409, 'This person has a login already.');
        await post(h, q, x.email, 'open', welcomeLetter(x.name, await newLink(h, q, n.id, 'open')));
        await note(h, q, req, a, `Let ${x.name} in: ${jobsText(jobs)}`, false, 'change');
        if (jobs.includes('admin')) { await tellAdminsAboutAdmin(h, q, x.name, a.name); await note(h, q, req, a, `Made ${x.name} an Admin`, true, 'change'); } else await tell(h, q, { to: 'admins', icon: 'user-plus', tone: 'green', title: `${x.name} is in the team now`, body: `${a.name} said yes. ${jobsText(jobs)}`, page: 'team' });
      } else {
        const p = await getPerson(q, x.person_id);
        if (!p) throw new Stop(409, 'This person is not in the team any more.');
        const c = await changeAccess(q, p, f);
        await tell(h, q, { to: p.id, icon: 'party-popper', tone: 'green', urgent: true, title: 'The Admin said yes', body: c.jobs.includes('delight') ? 'Clients will come to you.' : `You are now: ${jobsText(c.jobs)}.`, action: 'Good' });
        await note(h, q, req, a, `Said yes to ${p.name}: ${c.text}`, false, 'change');
        if (c.jobs.includes('admin') && !p.jobs.includes('admin')) { await tellAdminsAboutAdmin(h, q, p.name, a.name); await note(h, q, req, a, `Made ${p.name} an Admin`, true, 'change'); }
      }
      return { ok: true };
    });
  });
  app.post('/api/requests/:id/no', async (req) => {
    const a = me(req, 'admin'), r = id.parse(req.params);
    return h.db.tx(async (q) => {
      const [x] = await q("update requests set status = 'no', decided_at = $1, decided_by = $2 where id = $3 and status = 'waiting' returning *", [at(h.now()), a.id, r.id]);
      if (!x) throw new Stop(409, 'Someone answered this already.');
      await workDone(h, q, `request:${x.id}`, a.id);
      if (x.kind === 'come_in') await post(h, q, x.email, 'no', { title: 'About your request', hello: `Hello ${x.name},`, lines: ['Thank you for asking to join our team app.', 'The Admin did not open the door this time.', 'Do you think this is a mistake? Please talk to the Admin.'] });
      else await tell(h, q, { to: x.person_id, icon: 'message-circle', tone: 'amber', title: 'Not this time', body: 'The Admin said no to Customer Delight for now.', action: 'OK' });
      await note(h, q, req, a, x.kind === 'come_in' ? `Said no to ${x.name}` : `Said no to more access for ${x.name}`, false, 'change');
      return { ok: true };
    });
  });

  app.post('/api/people/:id/access', async (req) => {
    const a = me(req, 'admin'), t = id.parse(req.params), f = F.accessForm.parse(req.body);
    return h.db.tx(async (q) => {
      const p = await getPerson(q, t.id);
      if (!p || p.status === 'stopped') throw new Stop(404, 'We cannot find this person.');
      const c = await changeAccess(q, p, f);
      await note(h, q, req, a, `Changed ${p.name}: ${c.text}`, true, 'change');
      if (p.id !== a.id) await tell(h, q, { to: p.id, icon: 'key-round', title: 'Your access changed', body: c.text + '.', action: 'OK' });
      if (c.jobs.includes('admin') && !p.jobs.includes('admin')) await tellAdminsAboutAdmin(h, q, p.name, a.name);
      if (c.jobs.includes('delight')) { // the wish came true, so close it
        const open = await q("update requests set status = 'yes', decided_at = $1, decided_by = $2 where person_id = $3 and status = 'waiting' returning id", [at(h.now()), a.id, p.id]);
        for (const o of open) await workDone(h, q, `request:${o.id}`, a.id);
      }
      return { ok: true, work: hasOwnWork(c.jobs) };
    });
  });
  app.post('/api/people/:id/unlock', async (req) => {
    const a = me(req, 'admin'), t = id.parse(req.params);
    return h.db.tx(async (q) => {
      const p = await getPerson(q, t.id);
      if (!p) throw new Stop(404, 'We cannot find this person.');
      await q('delete from wrong_tries where email = $1', [p.email]);
      await workDone(h, q, `lock:${p.id}`, a.id); await workDone(h, q, `unlock:${p.id}`, a.id);
      await note(h, q, req, a, `Unlocked ${p.name}`, true, 'change');
      return { ok: true };
    });
  });
  app.post('/api/people/:id/send-link', slow(20), async (req) => {
    const a = me(req, 'admin'), t = id.parse(req.params);
    return h.db.tx(async (q) => {
      const p = await getPerson(q, t.id);
      if (!p || p.status !== 'invited') throw new Stop(409, 'This person has come in already.');
      await post(h, q, p.email, 'open', welcomeLetter(p.name, await newLink(h, q, p.id, 'open')));
      await note(h, q, req, a, `Sent ${p.name} the door link again`, false, 'change');
      return { ok: true };
    });
  });
}
