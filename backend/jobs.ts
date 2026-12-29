// Work that happens by itself, every few seconds: new leads, reminders, the sheet copy, the nightly check.
import type { Row } from './db.ts';
import { HOUR, MINUTE } from '../shared/door.ts';
import { indiaDay, indiaTime } from '../shared/days.ts';
import { at, keep, setting, tell, type House } from './house.ts';
import { waits } from './lists.ts';
import { fetchNotices, PIPES, ready, run } from './connect.ts';
import { findTwins, tellAboutWaiting, work } from './intake.ts';
import { makeLinks } from './calendar.ts';
import { copySheet } from './sheet.ts';
import { tellQuiet } from './clients.ts';
import { advertMoney, checkHealth } from './extras.ts';
import { sendLetters } from './mail.ts';
import { tidyNotices } from './notices.ts';
import { morningBuzz, sendBuzz } from './buzz.ts';

type Job = [string, (h: House) => Promise<unknown>];
export const JOBS: Job[] = [
  ['read the pipes', async (h) => { for (const [name, p] of Object.entries(PIPES)) { if (!h.practice && !ready(h, p)) continue; const [s] = await h.db.q('select last_try_at, state from syncs where source = $1', [name]); if (!s?.last_try_at || h.now() - s.last_try_at.getTime() >= p.every * MINUTE) await run(h, name); } }],
  ['fetch what Meta told us', fetchNotices],
  ['new leads', work],
  ['leads without anybody', async (h) => { const f = await setting<Row>(h.db.q, 'frozen', {}); if (!f.on) await h.db.tx((q) => tellAboutWaiting(h, q)); }],
  ['tell the Admin after 2 hours', adminAfterHours],
  ['meeting reminders', meetingSoon],
  ['the sheet copy', copySheet],
  ['Google Meet links', makeLinks],
  ['letters', sendLetters],
  ['the phone buzz', sendBuzz],
  ['the morning buzz', morningBuzz],
  ['money of the adverts', advertMoney],
  ['once a day', async (h) => { const t = indiaDay(h.now()); if (indiaTime(h.now()) < '02:00' || (await setting(h.db.q, 'night', '')) === t) return; await keep(h, h.db.q, 'night', t); await night(h); }],
];
export async function tick(h: House) { for (const [name, job] of JOBS) try { await job(h); } catch (e) { console.error(at(h.now()), `Job "${name}" did not work:`, (e as Error).message); } }

/** An urgent message that nobody opened for 2 hours, between 9 and 20 o'clock. */
async function adminAfterHours(h: House) {
  const t = indiaTime(h.now()); if (t < '09:00' || t > '20:00') return;
  const { tellAdminHours } = await waits(h.db.q);
  for (const m of await h.db.q('select m.id, m.title, m.body, p.name from messages m join people p on p.id = m.to_person where m.urgent and m.icon is distinct from \'video\' and m.done_at is null and m.told_at is null and m.created_at < $1 order by m.id limit 50', [at(h.now() - tellAdminHours * HOUR)])) await h.db.tx(async (q) => {
    await q('update messages set told_at = $1 where id = $2', [at(h.now()), m.id]); await tell(h, q, { to: 'admins', icon: 'clock', tone: 'amber', title: `${m.name} did not open a message`, body: `${m.title}: ${m.body}`, action: 'OK' }); });
}
async function meetingSoon(h: House) {
  for (const m of await h.db.q("select m.id, m.person_id, m.starts_at, m.how, l.id as lead, l.name, l.status, i.name as investor from meetings m join leads l on l.id = m.lead_id left join investors i on i.id = m.investor_id where m.status = 'booked' and m.reminded_at is null and m.starts_at between $1 and $2", [at(h.now()), at(h.now() + 30 * MINUTE)])) await h.db.tx(async (q) => {
    await q('update meetings set reminded_at = $1 where id = $2', [at(h.now()), m.id]); await tell(h, q, { to: m.person_id, icon: 'video', tone: 'amber', urgent: true, kind: 'soon', title: `Meeting at ${indiaTime(m.starts_at)}`, body: [m.name, m.investor].filter(Boolean).join(' and '), action: 'Join', page: `${m.status === 'client' ? 'client' : 'lead'}/${m.lead}` }); });
}
export const nightly: Job[] = [['old notifications', tidyNotices], ['quiet clients', tellQuiet], ['data health', checkHealth], ['the same person two times?', (h) => h.db.tx((q) => findTwins(h, q))], ['old sign-ins', async (h) => { await h.db.q('delete from sessions where expires_at < $1', [at(h.now())]); await h.db.q('delete from computers where expires_at < $1', [at(h.now())]); }]];
async function night(h: House) { for (const [name, job] of nightly) try { await job(h); } catch (e) { console.error(at(h.now()), `Night job "${name}" did not work:`, (e as Error).message); await tell(h, h.db.q, { to: 'admins', icon: 'heart-pulse', tone: 'red', title: `The night check did not work: ${name}`, body: 'It tries again tomorrow night. You can press Check now.', action: 'Look', page: 'data-health' }).catch(() => {}); } }
