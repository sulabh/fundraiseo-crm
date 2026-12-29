import { afterEach, beforeEach, expect, test } from 'vitest';
import type { Db } from '../backend/db.ts';
import { begin, Browser, codeOf, end, signIn, T } from './helper.ts';
import { build } from '../backend/app.ts';
import { PRACTICE_PASSWORD } from '../backend/practice.ts';
import type { House } from '../backend/house.ts';
import { DAY, HOUR, MINUTE } from '../shared/door.ts';
import { LEVEL_PAPERS } from '../shared/papers.ts';

let db: Db, h: House;
const lastMail = async () => (await db.q('select * from mails order by id desc limit 1'))[0]!;
const tokenIn = (m: any) => m.letter.button.link.split('#')[1];
const wait = (id: any) => ({ jobs: ['member'], papers: LEVEL_PAPERS.basic, ...id });

beforeEach(async () => { await begin(false); db = T.db; h = T.h; });
afterEach(end);

test('sign in: password, then phone code, then in', async () => {
  const b = new Browser();
  expect((await b.get('/api/me')).status).toBe(401);
  expect((await b.post('/api/sign-in', { email: ' Rohan@Example.com', password: PRACTICE_PASSWORD })).body).toEqual({ stage: 'code' });
  expect((await b.get('/api/me')).status).toBe(401); // the password alone is not enough
  expect((await b.post('/api/code', { code: '000000' })).status).toBe(400);
  const r = await b.post('/api/code', { code: await codeOf('rohan@example.com'), remember: true });
  expect(r.body).toEqual({ stage: 'in' });
  for (const c of r.cookies) { expect(c.httpOnly).toBe(true); expect(c.sameSite).toBe('Strict'); }
  const me = await b.get('/api/me');
  expect(me.body.name).toBe('Rohan'); expect(JSON.stringify(me.body)).not.toMatch(/argon2|phone_key|v1\./);
});
test('a phone code works one time only', async () => {
  const a = new Browser(), b = new Browser();
  for (const x of [a, b]) await x.post('/api/sign-in', { email: 'rohan@example.com', password: PRACTICE_PASSWORD });
  const code = await codeOf('rohan@example.com');
  expect((await a.post('/api/code', { code })).status).toBe(200);
  expect((await b.post('/api/code', { code })).body.message).toContain('used already');
});
test('this computer is remembered for 30 days, another computer is not', async () => {
  const b = await signIn('rohan'); await b.post('/api/sign-out');
  expect((await b.get('/api/me')).status).toBe(401);
  T.clock += 29 * DAY;
  expect((await b.post('/api/sign-in', { email: 'rohan@example.com', password: PRACTICE_PASSWORD })).body).toEqual({ stage: 'in' });
  expect((await new Browser().post('/api/sign-in', { email: 'rohan@example.com', password: PRACTICE_PASSWORD })).body).toEqual({ stage: 'code' });
  await b.post('/api/sign-out'); T.clock += 2 * DAY;
  expect((await b.post('/api/sign-in', { email: 'rohan@example.com', password: PRACTICE_PASSWORD })).body).toEqual({ stage: 'code' });
  // and one person's computer does not help another person
  const c = await signIn('dev'); await c.post('/api/sign-out');
  expect((await c.post('/api/sign-in', { email: 'kabir@example.com', password: PRACTICE_PASSWORD })).body).toEqual({ stage: 'code' });
});
test('not ticking "remember" asks again next time', async () => {
  const b = await signIn('rohan', new Browser(), false); await b.post('/api/sign-out');
  expect((await b.post('/api/sign-in', { email: 'rohan@example.com', password: PRACTICE_PASSWORD })).body).toEqual({ stage: 'code' });
});
test('12 quiet hours or 7 days end the sign-in', async () => {
  const b = await signIn('rohan');
  for (let i = 0; i < 6; i++) { T.clock += 11 * HOUR; expect((await b.get('/api/me')).status).toBe(200); }
  T.clock += 13 * HOUR; expect((await b.get('/api/me')).status).toBe(401);
  const c = await signIn('dev');
  let status = 200, n = 0; while (status === 200 && n++ < 40) { T.clock += 6 * HOUR; status = (await c.get('/api/me')).status; }
  expect(n).toBe(28);
});
test('5 wrong tries lock the door for 15 minutes, and the Admin is told', async () => {
  const b = new Browser(), bad = { email: 'rohan@example.com', password: 'wrong' };
  for (let i = 0; i < 4; i++) expect((await b.post('/api/sign-in', bad)).status).toBe(401);
  const r = await b.post('/api/sign-in', bad);
  expect(r.status).toBe(423); expect(r.body.locked).toBe(900);
  expect((await b.post('/api/sign-in', { ...bad, password: PRACTICE_PASSWORD })).status).toBe(423); // also with the right password
  await b.post('/api/ask-unlock', { email: bad.email }); await b.post('/api/ask-unlock', { email: bad.email });
  const asha = await signIn('asha', new Browser('10.0.0.2'));
  const titles = (await asha.get('/api/me')).body.messages.map((m: any) => m.title);
  expect(titles.filter((t: string) => t.includes('please unlock'))).toHaveLength(1);
  expect(titles).toContain('Rohan is locked out');
  const p = (await asha.get('/api/team')).body.people.find((x: any) => x.name === 'Rohan');
  expect(p.lockedUntil).toBeTruthy();
  await asha.post(`/api/people/${p.id}/unlock`);
  expect((await asha.get('/api/me')).body.messages.map((m: any) => m.title).join()).not.toContain('Rohan');
  expect((await b.post('/api/sign-in', { ...bad, password: PRACTICE_PASSWORD })).body.stage).toBe('code');
});
test('the lock opens by itself after 15 minutes', async () => {
  const b = new Browser(), bad = { email: 'rohan@example.com', password: 'wrong' };
  for (let i = 0; i < 5; i++) await b.post('/api/sign-in', bad);
  T.clock += 14 * MINUTE; expect((await b.post('/api/sign-in', bad)).status).toBe(423);
  T.clock += 2 * MINUTE; expect((await b.post('/api/sign-in', bad)).status).toBe(401);
});
test('wrong phone codes lock too, and typing the password again does not reset the count', async () => {
  const b = new Browser(), ok = { email: 'rohan@example.com', password: PRACTICE_PASSWORD };
  let last = 0;
  for (let i = 0; i < 5; i++) { await b.post('/api/sign-in', ok); last = (await b.post('/api/code', { code: '000000' })).status; }
  expect(last).toBe(423); expect((await b.post('/api/sign-in', ok)).status).toBe(423);
});
test('after a lock on the code page, asking to unlock works', async () => {
  const b = new Browser(), ok = { email: 'dev@example.com', password: PRACTICE_PASSWORD };
  await b.post('/api/sign-in', ok); expect((await b.get('/api/hello')).body).toMatchObject({ stage: 'code', email: 'dev@example.com' });
  for (let i = 0; i < 5; i++) await b.post('/api/code', { code: '000000' });
  expect((await b.get('/api/hello')).body.stage).toBe(null);
  await b.post('/api/ask-unlock', { email: ok.email });
  expect((await db.q("select 1 from messages where title like 'Dev asks%'"))).toHaveLength(1);
});
test('lost phone: the Admins get one message, and nobody gets in', async () => {
  const b = new Browser(); await b.post('/api/sign-in', { email: 'dev@example.com', password: PRACTICE_PASSWORD });
  await b.post('/api/lost-phone'); await b.post('/api/lost-phone');
  expect((await db.q("select 1 from messages where title = 'Dev lost the phone' and to_person is null"))).toHaveLength(1); expect((await b.get('/api/me')).status).toBe(401);
});
test('the screen never says if an email is known', async () => {
  const b = new Browser();
  const known = await b.post('/api/sign-in', { email: 'rohan@example.com', password: 'x' }), unknown = await b.post('/api/sign-in', { email: 'nobody@example.com', password: 'x' });
  expect(known.status).toBe(unknown.status); expect(known.body).toEqual(unknown.body);
  expect((await b.post('/api/forgot', { email: 'rohan@example.com' })).body).toEqual((await b.post('/api/forgot', { email: 'nobody@example.com' })).body);
  const ask = { name: 'X Y', phone: '9000000099', jobs: ['member'], note: '' };
  expect((await b.post('/api/ask', { ...ask, email: 'rohan@example.com' })).body).toEqual((await b.post('/api/ask', { ...ask, email: 'new@example.com' })).body);
});
test('the whole way in: ask, yes, email, password, phone, in', async () => {
  const lena = new Browser('10.0.0.9'), asha = await signIn('asha');
  const ask = { name: 'Lena', email: 'lena@example.com', phone: '90000 00077', jobs: ['member'], note: 'Hello' };
  await lena.post('/api/ask', ask); await lena.post('/api/ask', ask);
  const team = (await asha.get('/api/team')).body, r = team.requests.filter((x: any) => x.name === 'Lena');
  expect(r).toHaveLength(1); expect(r[0].phone).toBe('+919000000077');
  expect((await asha.get('/api/me')).body.counts.team).toBe(2);
  expect((await asha.post(`/api/requests/${r[0].id}/yes`, wait({}))).status).toBe(200);
  expect((await asha.post(`/api/requests/${r[0].id}/yes`, wait({}))).status).toBe(409); // only one answer
  const m = await lastMail(), token = tokenIn(m);
  expect(m.to_email).toBe('lena@example.com'); expect(m.status).toBe('practice');
  expect((await db.q('select fingerprint from links')).some((l) => l.fingerprint === token)).toBe(false); // the link itself is not kept
  expect((await lena.post('/api/link', { token })).body).toEqual({ name: 'Lena', email: 'lena@example.com', kind: 'open' });
  expect((await lena.post('/api/link/password', { token, password: 'short', again: 'short' })).status).toBe(400);
  const pw = 'seven blue kettles';
  expect((await lena.post('/api/link/password', { token, password: pw, again: pw })).body).toEqual({ stage: 'phone' });
  expect((await lena.post('/api/link/password', { token, password: pw, again: pw })).status).toBe(410); // one time only
  expect((await lena.get('/api/me')).status).toBe(401);
  const sq = (await lena.get('/api/phone-key')).body; expect(sq.square).toContain('<svg'); expect((await lena.get('/api/phone-key')).body.typed).toBe(sq.typed);
  expect((await lena.post('/api/phone-key', { code: await codeOf('lena@example.com', 'phone_key_new') })).body).toEqual({ stage: 'in' });
  expect((await lena.get('/api/me')).body.jobs).toEqual(['member']);
  await lena.post('/api/sign-out');
  expect((await lena.post('/api/sign-in', { email: 'lena@example.com', password: pw })).body).toEqual({ stage: 'in' });
});
test('the door link stops after 48 hours; the Admin can send a new one', async () => {
  const asha = await signIn('asha'), [r] = (await asha.get('/api/team')).body.requests;
  await asha.post(`/api/requests/${r.id}/yes`, wait({}));
  const old = tokenIn(await lastMail()), b = new Browser();
  const p = (await asha.get('/api/team')).body.people.find((x: any) => x.name === 'Meera');
  await asha.post(`/api/people/${p.id}/send-link`);
  expect((await b.post('/api/link', { token: old })).status).toBe(410);
  const fresh = tokenIn(await lastMail()); expect((await b.post('/api/link', { token: fresh })).status).toBe(200);
  T.clock += 49 * HOUR; expect((await b.post('/api/link', { token: fresh })).status).toBe(410);
});
test('a no: a kind letter, and the door stays shut', async () => {
  const asha = await signIn('asha'), [r] = (await asha.get('/api/team')).body.requests;
  await asha.post(`/api/requests/${r.id}/no`);
  expect((await lastMail()).kind).toBe('no'); expect((await db.q("select 1 from people where name = 'Meera'"))).toHaveLength(0);
  const t = (await asha.get('/api/team')).body; expect(t.requests).toHaveLength(0); expect(t.blocked[0].name).toBe('Meera');
});
test('forgot password: new password, everyone else is signed out, the phone code is asked again', async () => {
  const b = await signIn('rohan'), c = new Browser();
  await c.post('/api/forgot', { email: 'rohan@example.com' });
  const token = tokenIn(await lastMail());
  expect((await c.post('/api/link/password', { token, password: PRACTICE_PASSWORD, again: PRACTICE_PASSWORD })).body.message).toContain('used that one before');
  const pw = 'green umbrella on moon';
  expect((await c.post('/api/link/password', { token, password: pw, again: pw })).body).toEqual({ stage: 'sign-in' });
  expect((await b.get('/api/me')).status).toBe(401);
  expect((await b.post('/api/sign-in', { email: 'rohan@example.com', password: pw })).body).toEqual({ stage: 'code' });
  await c.post('/api/forgot', { email: 'rohan@example.com' }); const late = tokenIn(await lastMail());
  T.clock += 31 * MINUTE; expect((await c.post('/api/link', { token: late })).status).toBe(410);
});
test('ask for Customer Delight: the Admin picks the papers and it works at once', async () => {
  const rohan = await signIn('rohan'), asha = await signIn('asha');
  expect((await rohan.post('/api/me/ask-more', { note: 'I want to run Roadshows too.' })).status).toBe(200);
  expect((await rohan.post('/api/me/ask-more', { note: '' })).status).toBe(409);
  const r = (await asha.get('/api/team')).body.requests.find((x: any) => x.kind === 'more');
  const papers = { ...LEVEL_PAPERS.documents, letter: 'look' };
  await asha.post(`/api/requests/${r.id}/yes`, { jobs: ['member', 'delight'], papers });
  const me = (await rohan.get('/api/me')).body;
  expect(me.jobs).toEqual(['member', 'delight']); expect(me.papers).toEqual(papers);
  expect(me.messages[0]).toMatchObject({ title: 'The Admin said yes', urgent: true });
  await rohan.post(`/api/messages/${me.messages[0].id}/done`);
  expect((await rohan.get('/api/me')).body.messages).toHaveLength(0);
});
test('only Admins open Team & access', async () => {
  for (const n of ['rohan', 'kabir']) {
    const b = await signIn(n);
    expect((await b.get('/api/team')).status).toBe(403);
    for (const u of ['/api/requests/1/yes', '/api/requests/1/no', '/api/people/1/access', '/api/people/1/unlock', '/api/people/1/send-link', '/api/freeze']) expect((await b.post(u, { on: true })).status, u).toBe(403);
  }
  for (const u of ['/api/team', '/api/me']) expect((await new Browser().get(u)).status).toBe(401);
});
test('there are always two Admins', async () => {
  const asha = await signIn('asha'), people = (await asha.get('/api/team')).body.people, id = (n: string) => people.find((x: any) => x.name === n).id;
  expect((await asha.post(`/api/people/${id('Neel')}/access`, wait({}))).status).toBe(409);
  await asha.post(`/api/people/${id('Dev')}/access`, wait({ jobs: ['member', 'admin'] }));
  expect((await asha.post(`/api/people/${id('Neel')}/access`, wait({}))).status).toBe(200);
  const neel = await signIn('neel'); expect((await neel.get('/api/team')).status).toBe(403); // it works at once
});
test('a member cannot close a message of someone else, and a waiting task cannot be waved away', async () => {
  const rohan = await signIn('rohan'), asha = await signIn('asha');
  const m = (await asha.get('/api/me')).body.messages.find((x: any) => x.stays);
  await rohan.post(`/api/messages/${m.id}/done`); await asha.post(`/api/messages/${m.id}/done`);
  expect((await asha.get('/api/me')).body.messages.map((x: any) => x.id)).toContain(m.id);
  // an ordinary message to Kabir, and one to the Admins: Rohan can close neither, the owner can
  const kabir = await signIn('kabir'), team = (await asha.get('/api/team')).body.people, id = team.find((x: any) => x.name === 'Kabir').id;
  await asha.post(`/api/people/${id}/access`, { jobs: ['delight', 'admin'], papers: LEVEL_PAPERS.basic });
  const list = (await kabir.get('/api/me')).body.messages.filter((x: any) => !x.stays); expect(list).toHaveLength(2);
  for (const x of list) await rohan.post(`/api/messages/${x.id}/done`);
  expect((await kabir.get('/api/me')).body.messages.filter((x: any) => !x.stays)).toHaveLength(2);
  for (const x of list) await kabir.post(`/api/messages/${x.id}/done`);
  expect((await kabir.get('/api/me')).body.messages.filter((x: any) => !x.stays)).toHaveLength(0);
});
test('change my password, and connect a new phone', async () => {
  const b = await signIn('rohan'), other = await signIn('rohan', new Browser('10.0.0.3')), pw = 'paper boat in the rain';
  expect((await b.post('/api/me/password', { current: 'nope', password: pw, again: pw })).status).toBe(400);
  expect((await b.post('/api/me/password', { current: PRACTICE_PASSWORD, password: pw, again: pw })).status).toBe(200);
  expect((await b.get('/api/me')).status).toBe(200); expect((await other.get('/api/me')).status).toBe(401);
  T.clock += 60_000; const old = (await db.q("select phone_key from people where name = 'Rohan'"))[0]!.phone_key;
  expect((await b.post('/api/me/new-phone', { code: await codeOf('rohan@example.com') })).body.square).toContain('<svg');
  expect((await db.q("select phone_key from people where name = 'Rohan'"))[0]!.phone_key).toBe(old); // the old phone works until the new one is ready
  expect((await b.post('/api/me/new-phone/finish', { code: await codeOf('rohan@example.com', 'phone_key_new') })).status).toBe(200);
  expect((await db.q("select phone_key from people where name = 'Rohan'"))[0]!.phone_key).not.toBe(old);
});
test('freeze and unfreeze', async () => {
  const asha = await signIn('asha'), rohan = await signIn('rohan');
  await asha.post('/api/freeze', { on: true }); expect((await rohan.get('/api/me')).body.frozen).toMatchObject({ on: true, by: 'Asha' });
  await asha.post('/api/freeze', { on: false }); expect((await rohan.get('/api/me')).body.frozen.on).toBe(false);
});
test('nobody can change or empty the security log', async () => {
  await signIn('rohan'); expect((await db.q('select 1 from security_log')).length).toBeGreaterThan(0);
  for (const s of ["update security_log set what = 'x'", 'delete from security_log', 'truncate security_log']) await expect(db.q(s)).rejects.toThrow(/cannot be changed/);
});
test('other websites, other addresses and strange input are refused', async () => {
  const b = await signIn('asha');
  expect((await b.go('POST', '/api/freeze', { on: true }, { origin: 'https://evil.example' })).status).toBe(403);
  expect((await b.go('POST', '/api/freeze', { on: true }, { origin: '' })).status).toBe(403);
  expect((await b.go('GET', '/api/me', undefined, { host: 'evil.example' })).status).toBe(421);
  expect((await b.post('/api/people/1%20or%201=1/access', wait({}))).status).toBe(400);
  expect((await b.post('/api/people/1/access', { ...wait({}), jobs: ['boss'] })).status).toBe(400);
  expect((await b.post('/api/people/1/access', { ...wait({}), extra: 1 })).status).toBe(400);
  expect((await b.post('/api/ask', { name: 'a'.repeat(40_000) })).status).toBe(413);
  const r = await b.get('/api/hello');
  expect(r.headers['content-security-policy']).toContain("script-src 'self'"); expect(r.headers['x-frame-options']).toBe('DENY');
});
test('too many tries from one address are slowed down', async () => {
  const b = new Browser('10.9.9.9'); let s = 0;
  for (let i = 0; i < 12; i++) s = (await b.post('/api/ask', { name: 'X Y', email: `x${i}@example.com`, phone: '9000000099', jobs: ['member'], note: '' })).status;
  expect(s).toBe(429); expect((await new Browser('10.9.9.8').post('/api/forgot', { email: 'a@example.com' })).status).toBe(200);
});
test('the practice helper does not exist on the real server, and cookies are stricter there', async () => {
  const real = await build({ ...h, practice: false, local: false, address: 'https://crm.example.com' });
  const go = (method: 'GET' | 'POST', url: string, payload?: object) => real.inject({ method, url, headers: { host: 'crm.example.com', origin: 'https://crm.example.com' }, ...(payload ? { payload } : {}) });
  for (const u of ['/api/practice', '/api/practice/mail/1']) expect((await go('GET', u)).statusCode).toBe(404);
  expect((await go('POST', '/api/practice/start-over', {})).statusCode).toBe(404);
  const r = await go('POST', '/api/sign-in', { email: 'rohan@example.com', password: PRACTICE_PASSWORD });
  expect(r.cookies[0]).toMatchObject({ name: '__Host-fr_in', secure: true, httpOnly: true, sameSite: 'Strict' });
  expect(r.headers['strict-transport-security']).toBeTruthy(); await real.close();
});
test('every page address opens the app, a missing file does not, and new files work without a restart', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs'), { tmpdir } = await import('node:os'), { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'fr-')); mkdirSync(join(dir, 'assets')); writeFileSync(join(dir, 'index.html'), '<title>FundRaiseo CRM</title>');
  const a = await build(h, dir), get = (url: string) => a.inject({ url, headers: { host: 'localhost:4170' } });
  for (const u of ['/', '/team/person/3', '/today']) expect((await get(u)).body, u).toContain('FundRaiseo CRM');
  expect((await get('/assets/new.js')).statusCode).toBe(404); writeFileSync(join(dir, 'assets/new.js'), '1');
  const r = await get('/assets/new.js'); expect(r.statusCode).toBe(200); expect(r.headers['cache-control']).toContain('immutable'); expect(r.headers['content-security-policy']).toBeTruthy();
  expect((await get('/../package.json')).body).not.toContain('fastify'); expect((await get('/%2e%2e/%2e%2e/etc/passwd')).body).not.toContain('root:'); await a.close();
});
test('start over brings back the invented team', async () => {
  const asha = await signIn('asha'); await asha.post('/api/freeze', { on: true });
  expect((await asha.post('/api/practice/start-over')).status).toBe(200);
  expect((await asha.get('/api/me')).status).toBe(401);
  const p = (await asha.get('/api/practice')).body; expect(p.people).toHaveLength(6); expect(p.people[0]).toMatchObject({ name: 'Asha', password: PRACTICE_PASSWORD }); expect(p.people[0].code).toMatch(/^\d{6}$/);
});
