import { afterEach, beforeEach, expect, test } from 'vitest';
import { begin, end, leadId, one, signIn, T } from './helper.ts';
import { DAY, HOUR } from '../shared/door.ts';
import { toCsv } from '../shared/calls.ts';
import { addDays, dayName, fromIndia, indiaDay, isDay } from '../shared/days.ts';
import { giveWaiting, pickMember } from '../backend/give.ts';

beforeEach(() => begin(true)); afterEach(end);
const TODAY = '2026-12-24', call = (result: string, x: object = {}) => ({ result, note: result === 'no_answer' || result === 'busy' ? '' : 'Spoke briefly', nextOn: null, ...x });

test('days are Indian days', () => {
  expect(indiaDay(Date.UTC(2026, 11, 24, 18, 29))).toBe('2026-12-24'); expect(indiaDay(Date.UTC(2026, 11, 24, 18, 31))).toBe('2026-12-25');
  expect(fromIndia('2026-12-24', '16:00')).toBe('2026-12-24T10:30:00.000Z'); expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect([-1, 0, 1, 2, -3, 30].map((n) => dayName(addDays(TODAY, n), TODAY))).toEqual(['Yesterday', 'Today', 'Tomorrow', 'Saturday', 'Last Monday', '23 January 2027']);
  expect(isDay('2026-02-30')).toBe(false); expect(isDay('2026-02-28')).toBe(true);
});
test('a member sees only their own leads, the most important first', async () => {
  const r = await (await signIn('Rohan')).ok('/api/leads/mine'), names = r.list.map((l: any) => l.name);
  expect(names.slice(0, 5)).toEqual(['Nina Rao', 'Riya Shah', 'Imran Ali', 'Neha Jain', 'Tara Iyer']); // due today, then never called: who waits longest
  expect(r.list.every((l: any) => l.owner === 'Rohan')).toBe(true);
  expect(r.list.map((l: any) => l.colour).filter((c: string, i: number, a: string[]) => i > 1 && a[i - 1] !== c)).toEqual(['new', 'quiet', 'green', 'amber', 'red']);
});
test('nobody opens the lead of another member', async () => {
  const maya = await signIn('Maya'), id = await leadId('Riya Shah');
  expect((await maya.get(`/api/leads/${id}`)).status).toBe(404);
  for (const [u, b] of [['call', call('busy')], ['edit', { name: 'X Y', phone: '9000000099' }], ['letter', { letter: 'welcome' }], ['touch', { what: 'whatsapp' }]] as const) expect((await maya.post(`/api/leads/${id}/${u}`, b)).status, u).toBe(404);
  expect((await maya.ok('/api/find', { find: 'riya' })).list).toEqual([]); expect((await (await signIn('Rohan')).ok('/api/find', { find: 'RIYA' })).list[0].name).toBe('Riya Shah'); // before Priya
  expect((await (await signIn('Kabir')).get('/api/leads/mine')).status).toBe(403);
});
test('saving a call moves the lead to Done today and sets the next day', async () => {
  const b = await signIn('Rohan'), id = await leadId('Riya Shah');
  expect((await b.ok('/api/me')).messages.map((m: any) => m.title)).toContain('Call Riya Shah');
  expect((await b.ok(`/api/leads/${id}/call`, call('interested', { note: 'Likes it' }))).nextOn).toBe('2026-12-26'); // the rule says 2 days
  const r = await b.ok('/api/leads/mine'); expect(r.list.find((l: any) => l.id === id)).toMatchObject({ workedToday: true, colour: 'green', nextOn: '2026-12-26' }); expect(r.done.map((d: any) => d.id)).toContain(id);
  expect((await b.ok('/api/me')).messages.map((m: any) => m.title)).not.toContain('Call Riya Shah');
  T.clock += DAY; expect((await (await signIn('Rohan')).ok('/api/leads/mine')).done).toHaveLength(0); // a new day starts empty
});
test('"Call back later" and "Meeting booked" need a day, and not one in the past', async () => {
  const b = await signIn('Rohan'), u = `/api/leads/${await leadId('Imran Ali')}/call`;
  expect((await b.post(u, call('later'))).body.message).toContain('day they asked'); expect((await b.post(u, call('meeting'))).body.message).toContain('day of the meeting');
  expect((await b.post(u, call('later', { nextOn: '2026-12-23' }))).status).toBe(400); expect((await b.post(u, call('later', { nextOn: '2026-12-32' }))).status).toBe(400);
  expect((await b.ok(u, call('later', { nextOn: '2026-12-30' }))).nextOn).toBe('2026-12-30');
});
test('the last three results go to Rejected leads, with the reason; the calls are over', async () => {
  const b = await signIn('Rohan');
  for (const [n, r] of [['Imran Ali', 'not_interested'], ['Tara Iyer', 'reject'], ['Asif Khan', 'wrong']]) {
    const id = await leadId(n!); expect((await b.ok(`/api/leads/${id}/call`, call(r!, { note: 'why' }))).status).toBe('rejected');
    expect((await b.post(`/api/leads/${id}/call`, call('busy'))).status).toBe(409);
    expect((await b.ok('/api/leads/rejected')).list[0]).toMatchObject({ name: n, why: r, note: 'why' });
  }
});
test('"Wants to join" goes to the Admin', async () => {
  const b = await signIn('Rohan'), id = await leadId('Sahil Jain'); await b.ok(`/api/leads/${id}/call`, call('join'));
  expect((await b.ok('/api/leads/clients')).list.find((c: any) => c.id === id).status).toBe('review');
  expect((await (await signIn('Asha')).ok('/api/me')).messages.map((m: any) => m.title)).toContain('Sahil Jain wants to join');
});
test('colours: quiet after 7 Indian days, red after three misses or two days late', async () => {
  const b = await signIn('Rohan'), id = await leadId('Imran Ali'), colour = async () => (await b.ok('/api/leads/mine')).list.find((l: any) => l.id === id).colour;
  expect(await colour()).toBe('new'); await b.ok(`/api/leads/${id}/call`, call('no_answer', { nextOn: '2027-01-20' })); expect(await colour()).toBe('amber');
  T.clock += HOUR; await b.ok(`/api/leads/${id}/call`, call('busy', { nextOn: '2027-01-20' })); await b.ok(`/api/leads/${id}/call`, call('no_answer', { nextOn: '2027-01-20' })); expect(await colour()).toBe('red');
  await b.ok(`/api/leads/${id}/call`, call('interested', { nextOn: '2026-12-25' })); expect(await colour()).toBe('green');
  T.clock += 3 * DAY; const c = await signIn('Rohan'); const at = async () => (await c.ok('/api/leads/mine')).list.find((l: any) => l.id === id).colour;
  expect(await at()).toBe('green'); T.clock += DAY; expect(await (await signIn('Rohan')).ok('/api/leads/mine').then((r) => r.list.find((l: any) => l.id === id).colour)).toBe('red');
  T.clock += 3 * DAY; expect(await (await signIn('Rohan')).ok('/api/leads/mine').then((r) => r.list.find((l: any) => l.id === id).colour)).toBe('quiet');
});
test('the same saved call sent two times is kept one time', async () => {
  const b = await signIn('Rohan'), id = await leadId('Imran Ali'), f = call('busy', { key: 'abc-1' });
  await b.ok(`/api/leads/${id}/call`, f); await b.ok(`/api/leads/${id}/call`, f); expect((await one('select count(*)::int as n from calls where lead_id = $1', [id])).n).toBe(1);
});
test('freeze stops every change, and reading still works', async () => {
  const asha = await signIn('Asha'), b = await signIn('Rohan'), id = await leadId('Imran Ali'); await asha.ok('/api/freeze', { on: true });
  const r = await b.post(`/api/leads/${id}/call`, call('busy')); expect(r.status).toBe(409); expect(r.body.message).toContain('frozen by Asha');
  expect((await b.post('/api/leads/add', { name: 'New One', phone: '9000000999' })).status).toBe(409); await b.ok('/api/leads/mine');
  await asha.ok('/api/freeze', { on: false }); await b.ok(`/api/leads/${id}/call`, call('busy'));
});
test('add a lead: we look first, and a member does not learn whose person it is', async () => {
  const b = await signIn('Maya'), riya = await one("select phone, email from leads where name = 'Riya Shah'");
  const k = await b.ok('/api/leads/known', { phone: riya.phone, email: '' }); expect(k.known).toBe(true); expect(k.words).not.toMatch(/Riya|Rohan/);
  const r = await b.post('/api/leads/add', { name: 'Riya S', email: riya.email.toUpperCase() }); expect(r.status).toBe(409); expect(r.body.message).not.toMatch(/Riya|Rohan/);
  expect((await b.post('/api/leads/add', { name: 'No Phone' })).status).toBe(400);
  await b.ok('/api/leads/add', { name: 'Noor Khan', phone: '90000 00999', about: 'Met her at a fair' }); expect(await one("select status, phone, owner_id from leads where name = 'Noor Khan'")).toEqual({ status: 'asked', phone: '+919000000999', owner_id: null });
  expect((await b.post('/api/leads/add', { name: 'Noor Khan', phone: '+91 90000 00999' })).status).toBe(409);
});
test('fix a lead that came back, and send it again', async () => {
  const b = await signIn('Rohan'), id = await leadId('Nina Rao'), l = (await b.ok(`/api/leads/${id}`)).lead; expect(l.backNote).toContain('phone number');
  await b.ok(`/api/leads/${id}/edit`, { name: 'Nina Rao', company: 'Paper Kite', phone: '90000 00998', email: l.email, source: 'event', website: 'paperkite.example.com' });
  expect((await one('select website from leads where id = $1', [id])).website).toBe('https://paperkite.example.com');
  await b.ok(`/api/leads/${id}/send`, {}); expect((await one('select status, back_note from leads where id = $1', [id]))).toEqual({ status: 'review', back_note: '' });
  expect((await b.post(`/api/leads/${id}/edit`, { name: 'Z Z', phone: '9000000997' })).status).toBe(409); // now it is with the Admin
});
test('letters: "stop" stops adverts only, a bad address stops everything, 300 a day', async () => {
  const b = await signIn('Rohan'), id = await leadId('Imran Ali'), send = (letter: string) => b.post(`/api/leads/${id}/letter`, { letter });
  await T.db.q('update leads set news_ok = false where id = $1', [id]); expect((await send('class')).status).toBe(409); expect((await send('welcome')).status).toBe(200);
  await T.db.q("insert into mails (to_email, kind, subject, letter, status, created_at) select 'x@example.com','x','x','{}','sent',$1 from generate_series(1,299)", [new Date(T.clock).toISOString()]); expect((await send('welcome')).body.message).toContain('300 letters');
  T.clock += DAY; await T.db.q('update leads set bad_email = true where id = $1', [id]); expect((await (await signIn('Rohan')).post(`/api/leads/${id}/letter`, { letter: 'welcome' })).status).toBe(409);
});
test('who gets a new lead: special rule, then the least busy who takes that source; away and full are skipped', async () => {
  const q = T.db.q, pick = async (x: object) => (await pickMember(T.h, q, { source: 'linkedin', sector: '', company: '', about: '', ...x }))?.name;
  expect(await pick({})).toBe('Dev'); // 11 open leads, the fewest
  expect(await pick({ sector: 'FinTech' })).toBe('Maya'); expect(await pick({ sector: 'AgriTech' })).toBe('Dev'); // that rule is switched off
  await q("update people set takes = '{meta}' where name = 'Dev'"); expect(await pick({})).toBe('Rohan'); expect(await pick({ source: 'facebook' })).toBe('Dev'); expect(await pick({ source: 'event' })).toBe('Dev');
  await q("update people set away = true where name = 'Dev'"); expect(await pick({ source: 'event' })).toBe('Rohan');
  await q('update people set most_a_day = 0'); expect(await pick({})).toBe(undefined);
  await q("insert into leads (name, source, status, registered_at, added_at) values ('Wait Er','linkedin','open',now(),now())"); expect(await giveWaiting(T.h, q)).toBe(0);
  await q('update people set most_a_day = 15'); expect(await giveWaiting(T.h, q)).toBe(1); expect((await one("select owner_id from leads where name = 'Wait Er'")).owner_id).toBeTruthy();
});
test('a list for Excel cannot run a formula', () => { expect(toCsv([['=1+1', '+919000000001', 'a,"b"']])).toBe('\ufeff\'=1+1,+919000000001,"a,""b"""\r\n'); });
