// The notifications: what V1 told, now here. Who hears it, what kind it is, and who has read it.
import { afterEach, beforeEach, expect, test } from 'vitest';
import { begin, end, leadId, one, signIn, T } from './helper.ts';
import { receive, work } from '../backend/intake.ts';
import { heard } from '../backend/mail.ts';
import { checkHealth } from '../backend/extras.ts';
import { savePlatform } from '../backend/platform.ts';
import { tidyNotices } from '../backend/notices.ts';
import { DAY } from '../shared/door.ts';
import { LEVEL_PAPERS } from '../shared/papers.ts';

beforeEach(() => begin(true)); afterEach(end);
const list = async (name: string, query = 'view=work') => (await (await signIn(name)).ok(`/api/notifications?${query}&take=100`)).list as any[];
const titles = async (name: string, query?: string) => (await list(name, query)).map((m) => (m.who ? `${m.who}: ` : '') + m.title);
const personId = async (n: string) => (await one('select id from people where name = $1', [n])).id as number;
const call = (result: string, note = '') => ({ result, note, nextOn: null });

test('a member says no to a lead: the Admin hears it; an Admin says no: the member hears it', async () => {
  const id = await leadId('Imran Ali'), owner = (await one('select p.name from leads l join people p on p.id = l.owner_id where l.id = $1', [id])).name;
  await (await signIn(owner)).ok(`/api/leads/${id}/call`, call('not_interested', 'no money now')); const m = (await list('Asha', 'view=admin')).find((x) => x.title === `${owner} said no to Imran Ali`); expect(m).toMatchObject({ kind: 'done', page: 'all-rejected', unread: true }); expect(m.body).toContain('no money now');
  expect(await titles(owner)).not.toContain(`${owner} said no to Imran Ali`);
  const two = await leadId('Riya Shah'); await (await signIn('Asha')).ok(`/api/leads/${two}/call`, call('wrong', 'wrong number')); expect(await titles('Rohan')).toContain('Riya Shah is in Rejected leads');
});
test('the Admin sees the ones of the team with the name, on pages the Admin has; a member sees only the own ones', async () => {
  const id = await leadId('Imran Ali'), to = await personId('Dev'); await (await signIn('Asha')).ok(`/api/leads/${id}/give`, { ownerId: to });
  expect(await titles('Dev')).toContain('New lead for you'); const mine = await list('Asha', 'view=admin'); expect(mine.find((x) => x.who === 'Dev' && x.title === 'New lead for you')).toMatchObject({ page: `lead/${id}` });
  expect(mine.filter((x) => x.who).map((x) => x.page)).not.toContain('my-leads'); expect((await list('Rohan', 'view=admin')).every((x) => !x.who)).toBe(true); // a member cannot ask for the Admin's list
  const all = await T.db.q('select id from messages where to_person = $1', [await personId('Rohan')]); expect((await list('Rohan', 'view=admin')).map((x) => x.id).sort()).toEqual(all.map((x) => x.id).sort());
});
test('read: only by me, or finished for everybody', async () => {
  const a = await signIn('Asha'), id = await leadId('Imran Ali'), dev = await signIn('Dev'); await a.ok(`/api/leads/${id}/give`, { ownerId: await personId('Dev') });
  const n = async (q = 'view=admin') => (await a.ok(`/api/notifications?${q}`)).counts, before = await n(); const m = (await list('Asha', 'view=admin&show=unread')).find((x) => x.who === 'Dev' && x.title === 'New lead for you'); expect(m).toBeTruthy();
  await a.ok(`/api/messages/${m.id}/done`, {}); expect((await n()).unread).toBe(before.unread - 1); expect((await one('select done_at from messages where id = $1', [m.id])).done_at).toBeNull(); expect((await dev.ok('/api/me')).messages.map((x: any) => x.id)).toContain(m.id); // Dev still has it
  await dev.ok(`/api/messages/${m.id}/done`, {}); expect((await one('select done_at from messages where id = $1', [m.id])).done_at).not.toBeNull(); expect((await list('Asha', 'view=admin&show=done')).map((x) => x.id)).toContain(m.id);
  await a.ok('/api/notifications/read', { view: 'admin' }); const left = await list('Asha', 'view=admin&show=unread'); expect(left.length).toBeGreaterThan(0); expect(left.every((x) => x.kind === 'action' && !x.who)).toBe(true); // what waits for work stays
  const c = await n(); expect(c.all).toBe(c.action + c.soon + c.update + c.done); expect((await (await signIn('Rohan')).ok('/api/me')).messages.length).toBeGreaterThan(0); // the Admin read them; the team still has them
});
test('search, and page by page', async () => {
  const a = await signIn('Asha'), first = await a.ok('/api/notifications?view=admin&take=5'); expect(first.list).toHaveLength(5); expect(first.more).toBe(true); const next = await a.ok(`/api/notifications?view=admin&take=5&before=${first.list[4].id}`); expect(next.list[0].id).toBeLessThan(first.list[4].id);
  expect((await list('Asha', 'view=admin&find=zoya')).every((x) => /zoya/i.test(x.title + x.body))).toBe(true); expect((await list('Asha', 'view=admin&find=zoya')).length).toBeGreaterThan(0); expect(await list('Asha', 'view=admin&find=%25%25%25')).toEqual([]);
});
test('letters: sent, arrived, opened, pressed, held up: quiet, one time each; adverts only when somebody presses', async () => {
  const id = await leadId('Riya Shah'), letter = async (news: boolean, key: string) => T.db.q("insert into mails (to_email, kind, subject, letter, status, created_at, lead_id, news, message_id) values ('riya@example.com','Welcome letter','Hi','{}','sent',now(),$1,$2,$3)", [id, news, key]); await letter(false, 'a'); await letter(true, 'b');
  const rings = (await (await signIn('Rohan')).ok('/api/me')).messages.length; for (const event of ['delivered', 'delivered', 'soft_bounce', 'opened', 'unique_opened', 'click', 'click']) for (const k of ['a', 'b']) await heard(T.h, { event, 'message-id': k });
  const got = (await titles('Rohan')).filter((t) => t.startsWith('Riya Shah: the letter')); const count = (w: string) => got.filter((t) => t.endsWith(w)).length;
  expect([count('arrived'), count('is held up'), count('was opened'), count('link was pressed')]).toEqual([1 + 1, 1, 1 + 1, 2]); // one arrived and one opened are in the practice data
  expect((await (await signIn('Rohan')).ok('/api/me')).messages.length).toBe(rings); await heard(T.h, { event: 'unsubscribed', 'message-id': 'b' }); await heard(T.h, { event: 'unsubscribed', 'message-id': 'b' }); expect((await titles('Rohan')).filter((t) => t === 'Riya Shah said stop to adverts')).toHaveLength(1);
});
test('the platform: a number is approved, late steps, back after two weeks', async () => {
  const id = await leadId('Omar Sheikh'), x = { ref: 'p9', profile: 50, regs: { cin: 'Pending' }, late: [], lastActive: new Date(T.clock - 20 * DAY).toISOString(), phases: [], papers: [] }, save = (y: object) => T.db.tx((q) => savePlatform(T.h, q, id, { ...x, ...y })); await save({});
  const before = await titles('Asha', 'view=admin'); await save({ regs: { cin: 'Approved', gst: 'Approved' }, late: ['Pitch deck', 'Money plan'], lastActive: new Date(T.clock).toISOString() }); const fresh = (await titles('Asha', 'view=admin')).slice(0, -before.length || undefined).map((t) => t.replace(/^\w+: (?=Omar)/, ''));
  expect(fresh.sort()).toEqual(['Omar Sheikh is back on FundRaiseo', 'Omar Sheikh: 2 late steps', 'Omar Sheikh: CIN is approved', 'Omar Sheikh: GST is approved']); await save({ regs: { cin: 'Approved', gst: 'Approved' }, late: ['Pitch deck', 'Money plan'], lastActive: new Date(T.clock).toISOString() }); expect((await titles('Asha', 'view=admin')).length).toBe(before.length + 4); // nothing new, nothing said
});
test('a sign-up on FundRaiseo: the Admin hears about a new lead; the member hears about a match, and when it was somebody else', async () => {
  await receive(T.h, 'platform', [{ ref: 'n1', raw: {}, clean: { name: 'Fresh Face', email: 'fresh@example.com', phone: '90000 77001', source: 'platform', platform: { ref: 'n1' } } }, { ref: 'n2', raw: {}, clean: { name: 'Riya Shah', company: 'Other Shop', email: 'other@example.com', phone: '90000 77002', source: 'platform', platform: { ref: 'n2' } } }]); await work(T.h);
  expect(await titles('Asha', 'view=admin')).toContain('Fresh Face signed up on FundRaiseo'); expect(await titles('Rohan')).toContain('Is Riya Shah on FundRaiseo?');
  const a = await signIn('Asha'), t = (await a.ok('/api/twins')).platform.find((x: any) => x.a.name === 'Riya Shah' && x.b.company === 'Other Shop'); await a.ok(`/api/twins/${t.id}/different`, {}); expect(await titles('Rohan')).toContain('Riya Shah: not the same person');
});
test('Customer Delight, the team, the password, freeze and the doctor', async () => {
  const a = await signIn('Asha'), id = await leadId('Omar Sheikh'), k = await signIn('Kabir'), rings = (await a.ok('/api/me')).messages.length; await k.ok(`/api/clients/${id}/update`, { kind: 'note', note: 'sent the deck', nextOn: null, nextSays: '' }); const m = (await list('Asha', 'view=admin'))[0]; expect(m).toMatchObject({ title: 'Kabir worked on Omar Sheikh', body: 'Note: sent the deck', page: `client/${id}` }); expect((await a.ok('/api/me')).messages.length).toBe(rings); // quiet
  await a.ok('/api/people/add', { name: 'New One', email: 'newone@example.com', phone: '90000 77009', jobs: ['member'], papers: LEVEL_PAPERS.basic }); expect(await titles('Asha', 'view=admin')).toContain('New One is in the team now');
  await a.ok('/api/freeze', { on: true }); expect((await a.ok('/api/me')).messages.map((x: any) => x.title)).toContain('Asha froze everything'); await a.ok('/api/freeze', { on: false }); const now = (await a.ok('/api/me')).messages.map((x: any) => x.title); expect(now).not.toContain('Asha froze everything'); expect(now).toContain('Asha started everything again');
  await checkHealth(T.h); await checkHealth(T.h); const health = async () => (await a.ok('/api/me')).messages.filter((x: any) => x.title.startsWith('Data health')); expect(await health()).toHaveLength(1); expect((await health())[0]).toMatchObject({ kind: 'action', stays: true, page: 'data-health' });
});
test('old news is put away after 30 days, work that waits stays, and after a year it is gone', async () => {
  const n = async (w: string) => (await one(`select count(*)::int as n from messages where ${w}`)).n, waits = await n("done_at is null and (by_itself or kind = 'action')"); T.clock += 31 * DAY; await tidyNotices(T.h); expect(await n("done_at is null and not by_itself and kind <> 'action'")).toBe(0); expect(await n("done_at is null")).toBe(waits);
  T.clock += 366 * DAY; await tidyNotices(T.h); expect(await n('done_at is not null')).toBe(0); expect(await n('done_at is null')).toBe(waits);
});
test('red leads are one line for the Admin, not for a member', async () => {
  const red = (await one("select count(*)::int as n from leads l where l.status = 'open' and lead_colour(l.calls, l.last_call_at, l.last_result, l.missed, l.next_on, $1::date, 7) = 'red'", [new Date(T.clock).toISOString().slice(0, 10)])).n; const m = (await (await signIn('Asha')).ok('/api/me')).messages.find((x: any) => x.id === 'red'); if (red) expect(m).toMatchObject({ title: `${red} red ${red === 1 ? 'lead' : 'leads'}`, page: 'leads?colour=red', admin: true }); expect((await (await signIn('Rohan')).ok('/api/me')).messages.some((x: any) => x.id === 'red')).toBe(false);
});
