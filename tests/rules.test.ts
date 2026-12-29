import { expect, test } from 'vitest';
import { checkPassword, cleanPhone, passwordOk, showPhone } from '../shared/door.ts';
import { canSwitch, firstView, menuFor } from '../shared/jobs.ts';
import { isChanged, LEVEL_PAPERS, papersText } from '../shared/papers.ts';
import { askForm } from '../shared/forms.ts';
import * as L from '../backend/locks.ts';

const names = (jobs: any[], view: any = 'work') => menuFor(jobs, view).map((s) => `${s.name}: ${s.pages.map((p) => p.name).join(', ')}`);

test('each job has its own menu, as in the picture book', () => {
  expect(names(['member'])).toEqual(["Today: Today's calls", 'Lead Conversion: Not called yet, My leads, Onboarded clients, Rejected leads', 'Me: Notifications, My history, Emails, Feedback']);
  expect(names(['delight'])).toEqual(["Today: Today's work", 'Client Management: My clients, Roadshow, Investor MIS, Meetings', 'Me: Notifications, My history, Emails, Feedback']);
  expect(names(['member', 'delight']).map((x) => x.split(':')[0])).toEqual(['Today', 'Lead Conversion', 'Client Management', 'Me']);
  expect(menuFor(['admin'], 'admin').flatMap((s) => s.pages)).toHaveLength(20);
  expect(names(['member'], 'admin')[0]).toContain('Today'); // asking for the Admin menu does not give it
});
test('no page id is used twice in one menu', () => {
  for (const v of ['work', 'admin'] as const) { const ids = menuFor(['member', 'delight', 'admin'], v).flatMap((s) => s.pages.map((p) => p.id)); expect(new Set(ids).size).toBe(ids.length); }
});
test('only an Admin with other work can switch', () => {
  expect(canSwitch(['admin'])).toBe(false); expect(canSwitch(['admin', 'delight'])).toBe(true); expect(canSwitch(['member', 'delight'])).toBe(false);
  expect(firstView(['delight', 'admin'])).toBe('admin'); expect(firstView(['member'])).toBe('work');
});
test('the engagement letter is shut at every level', () => {
  for (const l of Object.values(LEVEL_PAPERS)) expect(l.letter).toBe('no');
  expect(isChanged({ ...LEVEL_PAPERS.roadshow, letter: 'look' })).toBe(true);
  expect(papersText({ ...LEVEL_PAPERS.roadshow, letter: 'look' })).toBe('Roadshow, changed');
});
test('passwords', () => {
  const ok = (p: string, again = p) => passwordOk(checkPassword(p, again, ['Meera', 'meera@example.com']));
  expect(ok('blue kettle sings')).toBe(true);
  for (const bad of ['short', 'password1234', 'fundraiseo2026', 'aaaaaaaaaaaaaa', 'meera1234567', 'Qwerty123456']) expect(ok(bad), bad).toBe(false);
  expect(ok('blue kettle sings', 'blue kettle sing')).toBe(false);
});
test('phone numbers get one shape', () => {
  for (const x of ['9000000088', ' 90000 00088', '+91 90000-00088', '919000000088', '00919000000088', '09000000088']) expect(cleanPhone(x), x).toBe('+919000000088');
  expect(cleanPhone('+971 50 123 4567')).toBe('+971501234567');
  for (const x of ['900000008', '12345', 'Meera', '', '+91 12345 67890', '+0123456789']) expect(cleanPhone(x), x).toBe(null);
  expect(showPhone('+919000000088')).toBe('+91 90000 00088');
});
test('nobody can ask to be Admin on the form', () => {
  const base = { name: 'Meera', email: 'Meera@Example.com ', phone: '9000000088', note: '' };
  expect(askForm.parse({ ...base, jobs: ['member'] }).email).toBe('meera@example.com');
  expect(askForm.safeParse({ ...base, jobs: ['admin'] }).success).toBe(false);
  expect(askForm.safeParse({ ...base, jobs: ['member'], status: 'yes' }).success).toBe(false);
});
test('phone codes follow the world standard (RFC 6238 examples)', () => {
  const key = L.toBase32(Buffer.from('12345678901234567890'));
  expect(L.fromBase32(key).toString()).toBe('12345678901234567890');
  for (const [t, c] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']] as const)
    expect(L.codeFor(key, L.stepAt(t * 1000))).toBe(c);
  expect(L.checkCode(key, '287082', 59_000 + 30_000)).toBe(1); // one step late is fine
  expect(L.checkCode(key, '287082', 59_000 + 90_000)).toBe(null);
});
test('locked secrets cannot be changed or read with another key', () => {
  const a = Buffer.alloc(32, 1), b = Buffer.alloc(32, 2), x = L.lock('secret', a);
  expect(L.unlock(x, a)).toBe('secret'); expect(() => L.unlock(x, b)).toThrow(); expect(() => L.unlock(x.slice(0, -2) + 'AA', a)).toThrow();
});
