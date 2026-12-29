import { afterEach, beforeEach, expect, test } from 'vitest';
import { createHmac } from 'node:crypto';
import { begin, end, leadId, one, signIn, T } from './helper.ts';
import { receive, tidy, work } from '../backend/intake.ts';
import { tick } from '../backend/jobs.ts';
import { run } from '../backend/connect.ts';
import { DAY, HOUR, MINUTE } from '../shared/door.ts';

beforeEach(() => begin(true)); afterEach(end);
let n = 0; const come = async (clean: any, channel = 'linkedin') => { await receive(T.h, channel, [{ ref: `t${++n}`, raw: { a: 1 }, clean: { source: 'linkedin', ...clean } }]); await work(T.h); return one('select * from intake order by id desc limit 1'); };
const count = async (sql: string) => (await one(`select count(*)::int as n from ${sql}`)).n;

test('messy form entries become tidy', () => {
  expect(tidy({ name: ' Pawan  +91 98765-43210 ', phone: '', email: ' PAWAN@Example.COM ' })).toMatchObject({ name: 'Pawan', phone: '+919876543210', email: 'pawan@example.com' });
  expect(tidy({ name: 'A', phone: '0091 90000 70006' }).phone).toBe('+919000070006'); expect(tidy({ name: '', email: 'x@y.in' }).name).toBe('x'); expect(tidy({ name: 'A', email: 'not an email', website: 'javascript:alert(1)' })).toMatchObject({ email: null, website: '' });
});
test('a new lead is added, given to a member, and the raw copy is kept', async () => {
  const i = await come({ name: 'New Person', email: 'np@example.com', phone: '9000012345' }), l = await one('select * from leads where id = $1', [i.lead_id]);
  expect(i.status).toBe('added'); expect(i.raw).toEqual({ a: 1 }); expect(l).toMatchObject({ status: 'open', phone: '+919000012345' }); const dev = await signIn('Dev'); expect((await dev.ok('/api/me')).messages.map((m: any) => m.title)).toContain('New lead for you');
});
test('the same entry from two ways is saved once', async () => {
  const e = [{ ref: 'same', raw: {}, clean: { name: 'Twice', email: 'tw@example.com' } }]; expect(await receive(T.h, 'meta', e)).toEqual({ got: 1, fresh: 1, known: 0 }); expect(await receive(T.h, 'meta', e)).toEqual({ got: 1, fresh: 0, known: 1 }); await work(T.h); await work(T.h); expect(await count("leads where name = 'Twice'")).toBe(1);
});
test('somebody we know is held, also a rejected person; nobody gets the lead until the Admin decides', async () => {
  const before = await count('leads'), riya = await one("select phone from leads where name = 'Riya Shah'"), ravi = await one("select email from leads where name = 'Ravi Kumar'");
  expect((await come({ name: 'Riya', phone: riya.phone, email: 'other@example.com' })).status).toBe('held'); expect((await come({ name: 'Ravi K', email: ravi.email.toUpperCase() })).status).toBe('held'); expect(await count('leads')).toBe(before);
  expect((await (await signIn('Asha')).ok('/api/me')).messages.map((m: any) => m.body)).toContain('We said no to this person before, and they came again.');
});
test('no phone and no email: held for a look. A wrong phone with an email: added, with a note', async () => {
  expect((await come({ name: 'Nobody', phone: '12345' })).status).toBe('bad'); const i = await come({ name: 'Half', phone: '900000008', email: 'half@example.com' }); expect(i.status).toBe('added');
  expect((await one('select phone, phone_raw from leads where id = $1', [i.lead_id]))).toEqual({ phone: null, phone_raw: '900000008' }); expect(await count(`events where lead_id = ${i.lead_id} and what = 'The phone number looks wrong'`)).toBe(1);
});
test('our own people and test entries are left out', async () => { expect((await come({ name: 'Boss', email: 'x@samvedanam.com' })).status).toBe('ignored'); expect((await come({ name: '<test lead: dummy data>', email: 'test@fb.com' })).status).toBe('ignored'); });
test('join, with ticks for what to keep, and undo brings everything back', async () => {
  const asha = await signIn('Asha'), t = (await asha.ok('/api/twins')).door.find((d: any) => d.b.name === 'Dev Menon'), old = await one('select * from leads where id = $1', [t.a.id]);
  await asha.ok(`/api/twins/${t.id}/join`, { keep: { name: 'a', company: 'a', phone: 'a', email: 'b' } }); expect((await one('select email from leads where id = $1', [t.a.id])).email).toBe('devm@example.com');
  expect((await asha.post(`/api/twins/${t.id}/join`, { keep: { name: 'a', company: 'a', phone: 'a', email: 'b' } })).status).toBe(409);
  await asha.ok(`/api/twins/${t.id}/undo`, {}); expect((await one('select email from leads where id = $1', [t.a.id])).email).toBe(old.email); expect((await asha.ok('/api/twins')).door.map((d: any) => d.id)).toContain(t.id);
});
test('joining two leads we have: calls add up, the other one is out of the lists, undo works', async () => {
  const asha = await signIn('Asha'), t = (await asha.ok('/api/twins')).list.find((x: any) => x.why === 'Same name and company'); expect(t.why).toBe('Same name and company'); const who = t.a.owner;
  await T.db.q("insert into calls (lead_id, person_id, at, result) select id, owner_id, now(), 'busy' from leads where id = $1", [t.b.id]);
  await asha.ok(`/api/twins/${t.id}/join`, { keep: { name: 'a', company: 'a', phone: 'b', email: 'a' } }); expect(await one('select status, joined_into from leads where id = $1', [t.b.id])).toEqual({ status: 'joined', joined_into: t.a.id }); expect(await one('select calls, last_result, phone from leads where id = $1', [t.a.id])).toEqual({ calls: 1, last_result: 'busy', phone: t.b.phone });
  const m = await signIn(who); expect((await m.ok('/api/leads/mine')).list.map((l: any) => l.id)).not.toContain(t.b.id); expect((await m.ok(`/api/leads/${t.a.id}`)).story.some((s: any) => s.what.includes('called'))).toBe(true);
  await asha.ok(`/api/twins/${t.id}/undo`, {}); expect((await one('select status, phone, calls from leads where id = $1', [t.b.id]))).toEqual({ status: 'open', phone: t.b.phone, calls: 1 }); expect((await one('select calls from leads where id = $1', [t.a.id])).calls).toBe(0);
});
test('a different person: added as new, with the note about the same phone', async () => {
  const asha = await signIn('Asha'), t = (await asha.ok('/api/twins')).door[0], r = await asha.ok(`/api/twins/${t.id}/different`, {}); expect((await one('select phone, email, status from leads where id = $1', [r.id]))).toEqual({ phone: null, email: 'devm@example.com', status: 'open' });
  expect((await (await signIn('Rohan')).get('/api/twins')).status).toBe(403);
});
// ---- Platform Match: nobody is joined by itself
const signUp = async (ref: string, clean: any, profile = 40) => come({ source: 'platform', ...clean, platform: { ref, profile, phases: [], ...clean.platform } }, 'platform');
const KEEP = { name: 'a', company: 'a', phone: 'a', email: 'a' }, matchOf = async (b: any, name: string) => (await b.ok('/api/twins')).platform.find((t: any) => t.b.name === name);
test('Platform Match: an open lead signs up. The Admin decides, then the member is told, and later news comes in quietly', async () => {
  const riya = await one("select * from leads where name = 'Riya Shah'"), leads = await count('leads'), a = await signIn('Asha'), start = (await a.ok('/api/admin/dashboard')).waiting; expect(await signUp('p1', { name: 'Riya Shah', email: riya.email.toUpperCase() })).toMatchObject({ status: 'held', lead_id: riya.id });
  expect(await one('select * from leads where id = $1', [riya.id])).toEqual({ ...riya, version: expect.any(Number) }); expect(await count('leads')).toBe(leads); expect(await count("clients where platform_ref = 'p1'")).toBe(0); expect((await a.ok('/api/me')).messages.find((m: any) => m.title === 'Platform Match: Riya Shah')).toMatchObject({ body: 'Same email as Riya Shah', page: 'duplicates/platform' });
  expect((await a.ok('/api/admin/dashboard')).waiting).toMatchObject({ match: start.match + 1, twins: start.twins }); const r = await signIn('Rohan'); expect((await r.ok('/api/me')).messages.map((m: any) => m.title)).not.toContain('Riya Shah is on FundRaiseo now');
  await signUp('p1', { name: 'Riya Shah', email: riya.email }, 65); expect((await a.ok('/api/twins')).platform.filter((t: any) => t.b.name === 'Riya Shah')).toHaveLength(1); const t = await matchOf(a, 'Riya Shah'); expect(t).toMatchObject({ why: 'Same email', b: { profile: 65 } });
  await a.ok(`/api/twins/${t.id}/join`, { keep: KEEP }); expect((await one('select profile, platform_ref from clients where lead_id = $1', [riya.id]))).toEqual({ profile: 65, platform_ref: 'p1' }); expect(await one('select on_platform, owner_id, status from leads where id = $1', [riya.id])).toEqual({ on_platform: true, owner_id: riya.owner_id, status: 'open' });
  expect((await r.ok('/api/me')).messages.map((m: any) => m.title)).toContain('Riya Shah is on FundRaiseo now'); expect((await a.ok('/api/me')).messages.some((m: any) => m.title.includes('Riya Shah'))).toBe(false);
  expect(await signUp('p1', { name: 'Riya S', email: 'new.address@example.com' }, 90)).toMatchObject({ status: 'noted', lead_id: riya.id }); expect((await one('select profile from clients where lead_id = $1', [riya.id])).profile).toBe(90); expect((await a.ok('/api/twins')).platform.some((t: any) => t.a.id === riya.id)).toBe(false);
});
test('Platform Match looks at everybody: clients, people we said no to, new ones, and the old phone of two who were joined', async () => {
  const leads = await count('leads'), who: [string, string][] = [['Zoya Khan', 'client'], ['Ravi Kumar', 'rejected'], ['Leela Nair', 'asked'], ['Priya Das', 'review']];
  for (const [name, status] of who) { const l = await one('select id, phone, status from leads where name = $1', [name]); expect(l.status).toBe(status); expect(await signUp('ref ' + name, { name: 'Somebody', phone: l.phone, email: `${l.id}@other.example.com` }), name).toMatchObject({ status: 'held', lead_id: l.id, why: 'Same phone' }); }
  expect(await signUp('old', { name: 'Nia', phone: '+919000000993', email: 'nia@example.com' })).toMatchObject({ status: 'held', lead_id: await leadId('Neha Jain'), why: 'Same old phone' }); expect(await count('leads')).toBe(leads);
  const a = await signIn('Asha'), t = (await a.ok('/api/twins')).platform.find((x: any) => x.a.name === 'Ravi Kumar'); await a.ok(`/api/twins/${t.id}/join`, { keep: KEEP }); expect(await one("select status, on_platform from leads where name = 'Ravi Kumar'")).toEqual({ status: 'rejected', on_platform: true }); expect((await a.ok('/api/me')).messages.map((m: any) => m.title)).toContain('Ravi Kumar came again');
});
test('only the same name or company: "maybe", held for the Admin. A word that many have is not held', async () => {
  expect(await signUp('m1', { name: 'TARA  IYER', phone: '9000055501', email: 'm1@example.com' })).toMatchObject({ status: 'held', why: 'Same name' }); expect(await signUp('m2', { name: 'Else', company: 'Tin Robot Private Limited', email: 'm2@example.com' })).toMatchObject({ status: 'held', why: 'Same company' });
  expect(await come({ name: 'Asif Khan', company: 'Moon-Bakery Pvt. Ltd.', email: 'm3@example.com' })).toMatchObject({ status: 'held', why: 'Same name and company' }); // every door, not only FundRaiseo
  await T.db.q("update leads set company = 'Startup' where id in (select id from leads order by id limit 3)"); expect((await signUp('m4', { name: 'Fine', company: 'Startup', email: 'm4@example.com' })).status).toBe('added'); expect((await signUp('m5', { name: 'Tara', company: 'Co', email: 'm5@example.com' })).status).toBe('added');
});
test('Platform Match, a different person: a new lead with its own account, and nobody asks again at night', async () => {
  const { findTwins } = await import('../backend/intake.ts'), a = await signIn('Asha'), tara = await one("select * from leads where name = 'Tara Iyer'"); await signUp('d1', { name: 'Tara Iyer', phone: '9000055501', email: 'd1@example.com' }); const t = await matchOf(a, 'Tara Iyer'), { id } = await a.ok(`/api/twins/${t.id}/different`, {});
  expect(await one('select name, phone, on_platform, status from leads where id = $1', [id])).toEqual({ name: 'Tara Iyer', phone: '+919000055501', on_platform: true, status: 'open' }); expect(await one('select * from leads where id = $1', [tara.id])).toEqual(tara); await T.db.tx((q) => findTwins(T.h, q)); expect((await a.ok('/api/twins')).platform.filter((x: any) => x.b.name === 'Tara Iyer')).toEqual([]);
  expect(await signUp('d1', { name: 'Tara Iyer', email: 'd1@example.com' }, 77)).toMatchObject({ status: 'noted', lead_id: id }); expect((await one('select profile from clients where lead_id = $1', [id])).profile).toBe(77);
  const riya = await one("select email from leads where name = 'Riya Shah'"); await signUp('d2', { name: 'Not Riya', email: riya.email }); expect((await a.post(`/api/twins/${(await matchOf(a, 'Not Riya')).id}/different`)).status).toBe(409); // one email cannot be two people
});
test('put away: no more questions, until the Admin wants to look again', async () => {
  const a = await signIn('Asha'), riya = await one("select email from leads where name = 'Riya Shah'"); await signUp('i1', { name: 'Riya', email: riya.email }); const t = await matchOf(a, 'Riya'); await a.ok(`/api/twins/${t.id}/ignore`, {}); expect((await signUp('i1', { name: 'Riya', email: riya.email }, 80)).status).toBe('ignored');
  const all = await a.ok('/api/twins'); expect(all.platform.some((x: any) => x.id === t.id)).toBe(false); expect(all.away).toMatchObject([{ id: t.id, name: 'Riya', like: 'Riya Shah' }]); await a.ok(`/api/twins/${t.id}/again`, {}); expect((await matchOf(a, 'Riya')).b.profile).toBe(80); expect((await a.post(`/api/twins/${t.id}/again`)).status).toBe(409);
  expect((await (await signIn('Rohan')).post(`/api/twins/${t.id}/join`, { keep: KEEP })).status).toBe(403);
});
test('undo a Platform Match: the account goes away from the lead and waits again. Not when the lead is a client now', async () => {
  const a = await signIn('Asha'), riya = await one("select * from leads where name = 'Riya Shah'"); await signUp('u1', { name: 'Riya S', email: 'riya.new@example.com', phone: riya.phone, website: 'https://mango.example.com' }); const t = await matchOf(a, 'Riya S'); await a.ok(`/api/twins/${t.id}/join`, { keep: { ...KEEP, email: 'b' } });
  expect(await one('select email, website from leads where id = $1', [riya.id])).toEqual({ email: 'riya.new@example.com', website: 'https://mango.example.com' }); expect(await one("select value from also_known where lead_id = $1 and kind = 'email'", [riya.id])).toEqual({ value: riya.email }); await signUp('u1', { name: 'Riya S', email: 'riya.new@example.com' }, 99);
  await a.ok(`/api/twins/${t.id}/undo`, {}); expect(await one('select * from leads where id = $1', [riya.id])).toEqual({ ...riya, version: expect.any(Number) }); expect(await count(`clients where lead_id = ${riya.id}`)).toBe(0); expect(await count(`also_known where lead_id = ${riya.id}`)).toBe(0); expect((await matchOf(a, 'Riya S')).b).toMatchObject({ email: 'riya.new@example.com', profile: 99 });
  await a.ok(`/api/twins/${t.id}/join`, { keep: KEEP }); await T.db.q("update leads set status = 'client' where id = $1", [riya.id]); expect((await a.post(`/api/twins/${t.id}/undo`)).body.message).toContain('is a client now');
});
test('a client with a second account keeps the first one', async () => {
  const a = await signIn('Asha'), zoya = await one("select l.id, l.email, c.* from leads l join clients c on c.lead_id = l.id where name = 'Zoya Khan'"); await signUp('s2', { name: 'Zoya two', email: zoya.email }, 5); await a.ok(`/api/twins/${(await matchOf(a, 'Zoya two')).id}/join`, { keep: KEEP });
  expect(await one('select profile, platform_ref, stage from clients where lead_id = $1', [zoya.id])).toEqual({ profile: zoya.profile, platform_ref: zoya.platform_ref, stage: zoya.stage }); expect(await signUp('s2', { name: 'Zoya two', email: 'other@example.com' }, 6)).toMatchObject({ status: 'noted', lead_id: zoya.id }); expect((await one('select profile from clients where lead_id = $1', [zoya.id])).profile).toBe(zoya.profile);
});
test('a sign-up that looks like two people: the Admin sees both, can compare with each, and the two are looked at next', async () => {
  const a = await signIn('Asha'), riya = await one("select * from leads where name = 'Riya Shah'"), tara = await one("select * from leads where name = 'Tara Iyer'"); await signUp('two', { name: 'Mixed', phone: riya.phone, email: tara.email }); let t = await matchOf(a, 'Mixed'); expect(t).toMatchObject({ a: { id: riya.id }, why: 'Same phone', others: [{ id: tara.id, why: 'Same email' }] });
  await a.ok(`/api/twins/${t.id}/other`, { leadId: tara.id }); t = await matchOf(a, 'Mixed'); expect(t).toMatchObject({ a: { id: tara.id }, why: 'Same email', others: [{ id: riya.id }] }); expect((await a.post(`/api/twins/${t.id}/other`, { leadId: await leadId('Dev Menon') })).status).toBe(409);
  expect((await a.post(`/api/twins/${t.id}/join`, { keep: { ...KEEP, phone: 'b' } })).status).toBe(409); await T.db.q('update leads set phone = null where id = $1', [tara.id]); await a.ok(`/api/twins/${t.id}/join`, { keep: KEEP }); expect(await one('select phone, on_platform from leads where id = $1', [tara.id])).toEqual({ phone: null, on_platform: true });
  expect((await a.ok('/api/twins')).platform.find((x: any) => x.kind === 'list')).toMatchObject({ why: 'Both look like Mixed' }); // one of them is on FundRaiseo now, so it is a Platform Match too
});
test('two in our list, and only one is on FundRaiseo: the one who stays gets the account, also a client we said yes to by hand', async () => {
  const a = await signIn('Asha'), pair = async (x: number, y: number) => (await one("insert into twins (kind, lead_a, lead_b, why, created_at) values ('list',$1,$2,'Same name',now()) returning id", [x, y])).id, riya = await leadId('Riya Shah'), imran = await leadId('Imran Ali');
  await T.db.q("update leads set status = 'client' where id = $1", [riya]); await T.db.q('insert into clients (lead_id, onboarded_at, next_says) values ($1, now(), $2)', [riya, 'Call her']); const b = await signUp('acc', { name: 'Someone', email: 'acc@example.com', platform: { asked: '2026-12-23T05:00:00Z' } }); expect(b.status).toBe('added');
  const id = await pair(riya, b.lead_id); expect((await a.ok('/api/twins')).platform.find((x: any) => x.id === id)).toMatchObject({ kind: 'list', b: { platform: true } }); await a.ok(`/api/twins/${id}/join`, { keep: KEEP }); expect(await one('select platform_ref, profile, next_says from clients where lead_id = $1', [riya])).toEqual({ platform_ref: 'acc', profile: 40, next_says: 'Call her' }); expect((await a.ok('/api/me')).messages.map((m: any) => m.title)).toContain('Riya Shah asks for a Roadshow');
  expect(await signUp('acc', { name: 'Someone', email: 'acc@example.com' }, 70)).toMatchObject({ status: 'noted', lead_id: riya }); await a.ok(`/api/twins/${id}/undo`, {}); expect(await one('select platform_ref, profile, next_says from clients where lead_id = $1', [riya])).toEqual({ platform_ref: null, profile: 0, next_says: 'Call her' }); expect(await one('select platform_ref, profile from clients where lead_id = $1', [b.lead_id])).toEqual({ platform_ref: 'acc', profile: 70 });
  const two = await pair(imran, b.lead_id); await a.ok(`/api/twins/${two}/join`, { keep: KEEP }); expect((await one('select profile from clients where lead_id = $1', [imran])).profile).toBe(70); expect((await (await signIn('Rohan')).ok('/api/me')).messages.map((m: any) => m.title)).toContain('Imran Ali is on FundRaiseo now'); await a.ok(`/api/twins/${two}/undo`, {}); expect(await count(`clients where lead_id = ${imran}`)).toBe(0); expect((await one('select on_platform from leads where id = $1', [b.lead_id])).on_platform).toBe(true);
});
test('three in a row are joined: no call is lost, and it is taken back step by step', async () => {
  const a = await signIn('Asha'), ids = [await leadId('Riya Shah'), await leadId('Tara Iyer'), await leadId('Imran Ali')] as [number, number, number], pair = async (x: number, y: number) => (await one("insert into twins (kind, lead_a, lead_b, why, created_at) values ('list',$1,$2,'x',now()) returning id", [x, y])).id;
  const first = await pair(ids[1], ids[0]); await a.ok(`/api/twins/${first}/join`, { keep: KEEP }); expect((await one('select calls from leads where id = $1', [ids[1]])).calls).toBe(1); const second = await pair(ids[2], ids[1]); await a.ok(`/api/twins/${second}/join`, { keep: KEEP }); expect((await one('select calls from leads where id = $1', [ids[2]])).calls).toBe(1);
  expect((await a.post(`/api/twins/${first}/undo`)).status).toBe(409); await a.ok(`/api/twins/${second}/undo`, {}); expect((await one('select calls from leads where id = $1', [ids[1]])).calls).toBe(1); await a.ok(`/api/twins/${first}/undo`, {}); expect(await one('select status, calls from leads where id = $1', [ids[0]])).toEqual({ status: 'open', calls: 1 });
});
test('a forgotten person does not come back with the next sync', async () => {
  const { wipe } = await import('../backend/extras.ts'), id = await leadId('Lata Pillai'), { ref } = await one('select platform_ref as ref from clients where lead_id = $1', [id]); await T.db.tx((q) => wipe(q, id)); const leads = await count('leads'); const i = await signUp(ref, { name: 'Lata Pillai', email: 'lata@example.com' }); expect(i).toMatchObject({ status: 'ignored', raw: {}, clean: { forgotten: true } }); expect(await count('leads')).toBe(leads);
});
test('frozen: new leads wait at the door and come in after', async () => {
  const asha = await signIn('Asha'); await asha.ok('/api/freeze', { on: true }); expect((await come({ name: 'Cold', email: 'cold@example.com' })).status).toBe('waiting'); await tick(T.h); expect(await count("leads where name = 'Cold'")).toBe(0);
  await asha.ok('/api/freeze', { on: false }); await tick(T.h); expect(await count("leads where name = 'Cold'")).toBe(1);
});
test('everybody full: the lead waits, the Admin is told one time, and it is given later', async () => {
  await T.db.q('update people set most_a_day = 0'); await come({ name: 'Late', email: 'late@example.com' }); await tick(T.h); await tick(T.h); expect(await count("messages where about = 'full' and done_at is null")).toBe(1);
  await T.db.q('update people set most_a_day = 15'); await tick(T.h); expect((await one("select owner_id from leads where name = 'Late'")).owner_id).toBeTruthy(); expect(await count("messages where about = 'full' and done_at is null")).toBe(0);
});
test('an urgent message that waits for 2 hours is told to the Admin, one time, not at night', async () => {
  const id = await leadId('Omar Sheikh'); void id; await T.db.q('update messages set done_at = now()'); await come({ name: 'Slow', email: 'slow@example.com' }); T.clock += HOUR; await tick(T.h); const told = () => count("messages where title like '%did not open a message'"); expect(await told()).toBe(0);
  T.clock += HOUR + MINUTE; await tick(T.h); await tick(T.h); expect(await told()).toBe(1); await come({ name: 'Night', email: 'night@example.com' }); T.clock += 12 * HOUR; await tick(T.h); expect(await told()).toBe(1); T.clock += 9 * HOUR; await tick(T.h); expect(await told()).toBe(2);
});
test('every change goes to the sheet copy, one line for each lead', async () => {
  await tick(T.h); expect(await count('sheet_wait')).toBe(0); expect(await count('sheet_copy')).toBe(await count('leads')); const id = await leadId('Imran Ali'); await (await signIn('Rohan')).ok(`/api/leads/${id}/call`, { result: 'wrong', note: 'bad num' });
  await tick(T.h); const l = (await one('select line from sheet_copy where lead_id = $1', [id])).line; expect(l.slice(0, 3)).toEqual(['20261221LI1', 'Imran Ali', 'Tin Robot']); expect(l).toContain('Wrong number: bad num');
});

// ---- the real pipes, with a pretend internet
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const real = (routes: (u: string, init: any) => Response | undefined, env: Record<string, string>) => { const calls: string[] = []; T.h.practice = T.h.local = false; T.h.env = env; T.h.fetch = (async (u: any, init: any) => { calls.push(String(u)); return routes(String(u), init) ?? answer({ no: 1 }, 404); }) as any; return calls; };
const LI = { LINKEDIN_CLIENT_ID: 'c', LINKEDIN_CLIENT_SECRET: 's', LINKEDIN_ACCOUNT: '1' };
test('LinkedIn: reads forms and answers; when the key dies it refreshes one time, then asks for a person', async () => {
  const L = await import('../backend/locks.ts'), { keep } = await import('../backend/house.ts'); await T.db.q("update syncs set state = 'good', bookmark = ''"); await keep(T.h, T.db.q, 'linkedin_key', L.lock(JSON.stringify({ access: 'old', refresh: 'r', until: 0 }), T.h.key));
  let alive = true; const lead = { id: 'uuid-1', submittedAt: T.clock - DAY, versionedLeadGenFormUrn: 'urn:li:versionedLeadGenForm:(urn:li:leadGenForm:77,1)', formResponse: { answers: [{ questionId: 1, answerDetails: { textQuestionAnswer: { answer: 'Asha' } } }, { questionId: 2, answerDetails: { textQuestionAnswer: { answer: 'Lal' } } }, { questionId: 3, answerDetails: { textQuestionAnswer: { answer: '90000 70006' } } }, { questionId: 4, answerDetails: { multipleChoiceAnswer: { options: [9] } } }] } };
  const calls = real((u, i) => u.includes('/accessToken') ? (alive ? answer({ access_token: 'new', expires_in: 100 }) : answer({}, 400)) : u.includes('/introspect') ? answer({ status: 'revoked' }) : i.headers.authorization !== 'Bearer new' || !alive ? answer({}, 401) : u.includes('/leadForms/77') ? answer({ name: 'Form A', content: { questions: [{ questionId: 1, predefinedField: 'FIRST_NAME' }, { questionId: 2, predefinedField: 'LAST_NAME' }, { questionId: 3, predefinedField: 'PHONE_NUMBER' }, { questionId: 4, question: { localized: { en_US: 'Why money?' } }, questionDetails: { multipleChoiceQuestionDetails: { options: [{ id: 9, text: { localized: { en_US: 'To grow' } } }] } } }] } }) : u.includes('leadFormResponses') ? answer({ elements: [lead] }) : undefined, LI);
  expect(await run(T.h, 'linkedin')).toMatchObject({ got: 1, fresh: 1 }); await work(T.h); expect(await one("select name, phone, about, campaign from leads where name = 'Asha Lal'")).toEqual({ name: 'Asha Lal', phone: '+919000070006', about: 'Why money?: To grow', campaign: 'Form A' });
  expect(await run(T.h, 'linkedin')).toMatchObject({ got: 1, fresh: 0, known: 1 }); expect(calls.filter((u) => u.includes('leadFormResponses')).at(-1)).toContain(`start:${lead.submittedAt - DAY}`); // one day back
  alive = false; await T.db.q("update messages set done_at = now() where about = 'sync:linkedin'"); expect((await run(T.h, 'linkedin')).error).toContain('revoked'); await run(T.h, 'linkedin'); expect(await count("messages where about = 'sync:linkedin' and done_at is null")).toBe(1); expect((await one("select state from syncs where source = 'linkedin'")).state).toBe('broken');
});
test('the platform: page by page, and the place marker moves only at the end', async () => {
  await T.db.q("update syncs set bookmark = ''"); const f = (id: string, x = {}) => ({ id, name: `Founder ${id}`, email: `${id}@example.com`, updated_at: 'u1', profile: { phone: '90000 4000' + id.length, company_name: 'Co ' + id, profile_completion: 55 }, ...x }); let fail = 'net';
  const calls = real((u) => u.includes('cursor=c2') ? (fail === 'net' ? (() => { throw new Error('no internet'); })() : fail === 'old' ? answer({}, 410) : answer({ schema_version: '1.0', data: [f('bbb')], sync: { next_sync_token: 'N' }, pagination: { has_more: false } })) : answer({ schema_version: '1.0', data: [f('aa')], sync: { current_sync_token: 'W', next_sync_token: 'N' }, pagination: { has_more: true, next_cursor: 'c2' } }), { PLATFORM_API_BASE: 'https://p.example.com', PLATFORM_API_KEY: 'k' });
  expect((await run(T.h, 'platform')).error).toBeTruthy(); expect(calls[0]).toContain('changed_since='); fail = 'old'; expect((await run(T.h, 'platform')).error).toBeTruthy(); expect(calls).toHaveLength(3); expect((await one("select bookmark from syncs where source = 'platform'")).bookmark).toBe(''); // no internet: go on with page 2. Page too old: start again
  fail = ''; expect(await run(T.h, 'platform')).toMatchObject({ got: 2, fresh: 1 }); expect(calls.at(-1)).toMatch(/sync_token=W.*cursor=c2/); expect(JSON.parse((await one("select bookmark from syncs where source = 'platform'")).bookmark)).toEqual({ token: 'N' });
  await work(T.h); expect((await one("select count(*)::int as n from leads where name like 'Founder %' and source = 'platform' and on_platform")).n).toBe(2);
});
test('Meta: only a signed notice is kept; the full lead is fetched after', async () => {
  const env = { META_VERSION: 'v1', META_TOKEN: 't', META_PAGE_ID: '5', META_APP_SECRET: 'sec', META_VERIFY_WORD: 'word' }; real((u) => u.includes('/987654?') ? answer({ id: '987654', created_time: '2026-12-24T05:00:00+0000', platform: 'ig', campaign_name: 'Dream big', field_data: [{ name: 'full_name', values: ['Meta Lead'] }, { name: 'phone_number', values: ['+919000022222'] }, { name: 'your_idea?', values: ['Tea'] }] }) : u.includes('leadgen_forms') ? answer({ data: [] }) : undefined, env); T.h.practice = false;
  const body = JSON.stringify({ object: 'page', entry: [{ changes: [{ field: 'leadgen', value: { leadgen_id: '987654', form_id: '1' } }] }] }), send = (sig: string) => T.app.inject({ method: 'POST', url: '/hooks/meta', headers: { host: 'localhost:4170', 'content-type': 'application/json', 'x-hub-signature-256': sig }, payload: body }), good = 'sha256=' + createHmac('sha256', 'sec').update(body).digest('hex');
  expect((await send('sha256=00')).statusCode).toBe(403); expect((await send(good.replace(/.$/, (c) => (c === '0' ? '1' : '0')))).statusCode).toBe(403); expect((await send(good)).statusCode).toBe(200); expect((await send(good)).statusCode).toBe(200);
  const v = (w: string) => T.app.inject({ url: `/hooks/meta?hub.mode=subscribe&hub.verify_token=${w}&hub.challenge=123`, headers: { host: 'localhost:4170' } }); expect((await v('word')).body).toBe('123'); expect((await v('nope')).statusCode).toBe(403);
  await tick(T.h); expect(await one("select source, about, campaign from leads where name = 'Meta Lead'")).toEqual({ source: 'instagram', about: 'your idea?: Tea', campaign: 'Dream big' }); expect(await count("intake where ref = '987654'")).toBe(1);
});
test('the website form needs a fresh signature', async () => {
  T.h.env = { WEBSITE_SECRET: 'w' }; const body = JSON.stringify({ id: 'f1', name: 'Web Lead', email: 'web@example.com', message: 'Hello' }), send = (time: number) => T.app.inject({ method: 'POST', url: '/hooks/website', headers: { host: 'localhost:4170', 'content-type': 'application/json', 'x-timestamp': String(time), 'x-signature': 'sha256=' + createHmac('sha256', 'w').update(`${time}.${body}`).digest('hex') }, payload: body });
  expect((await send(T.clock - 6 * MINUTE)).statusCode).toBe(403); expect((await send(T.clock)).statusCode).toBe(200); await work(T.h); expect((await one("select source from leads where name = 'Web Lead'")).source).toBe('website');
});
test('without keys no pipe is called', async () => { const calls = real(() => undefined, {}); await tick(T.h); expect(calls).toEqual([]); });
test('Connect LinkedIn again brings back the leads we missed', async () => {
  const asha = await signIn('Asha'), before = await count('leads'); expect((await asha.ok('/api/syncs')).list[0]).toMatchObject({ name: 'LinkedIn', state: 'broken' }); expect((await asha.post('/api/syncs/linkedin/run')).status).toBe(409); await asha.ok('/api/syncs/linkedin/connect', {});
  expect((await asha.ok('/api/syncs')).list[0].state).toBe('good'); expect(await count('leads')).toBe(before + 1); expect((await (await signIn('Dev')).get('/api/syncs')).status).toBe(403);
});
test('the sync line in the top bar: only for the Admin, the last good time, and which one stopped', async () => {
  const a = await signIn('Asha'), r = await signIn('Rohan'), line = async () => (await a.get('/api/me')).body.sync; expect((await r.get('/api/me')).body.sync).toBeNull();
  await T.db.q("update syncs set state = 'good', last_ok_at = $1, last_try_at = $1", [new Date(T.clock).toISOString()]); expect(await line()).toMatchObject({ mins: 0, busy: false, stopped: [], sheet: null });
  T.clock += 10 * MINUTE; expect(await line()).toMatchObject({ mins: 10, stopped: [] });
  await T.db.q("update syncs set state = 'broken' where source = 'linkedin'"); expect((await line()).stopped).toEqual(['LinkedIn']);
  T.clock += 40 * MINUTE; expect((await line()).stopped.sort()).toEqual(['LinkedIn', 'Meta']); // Meta looks every 15 minutes, so 50 is too late; the platform looks every hour
});
