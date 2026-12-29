// Makes the Google Meet link for a meeting, on the shared team calendar. Then the letter with the link goes out.
import type { Row } from './db.ts';
import { HOUR } from '../shared/door.ts';
import { at, type House } from './house.ts';
import { googleKey } from './google-key.ts';
import { meetingLetter } from './leads.ts';

export const calendarOn = (h: House) => !h.local && !!h.env.CALENDAR_USER && !!h.env.GOOGLE_KEY;
export async function makeLinks(h: House) {
  if (!calendarOn(h)) return; const q = h.db.q, key = () => googleKey(h, 'https://www.googleapis.com/auth/calendar.events', h.env.CALENDAR_USER), url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(h.env.CALENDAR_USER!)}/events`;
  for (const m of await q("select m.*, l.name, l.email, l.bad_email, p.email as mine, p.name as by, i.name as investor from meetings m join leads l on l.id = m.lead_id join people p on p.id = m.person_id left join investors i on i.id = m.investor_id where m.status = 'booked' and m.how = 'Google Meet' and m.event_id is null and m.place = '' and m.starts_at > $1 order by m.id limit 20", [at(h.now())])) {
    const r = await h.fetch(`${url}?conferenceDataVersion=1&sendUpdates=none`, { method: 'POST', signal: AbortSignal.timeout(20_000), headers: { authorization: `Bearer ${await key()}`, 'content-type': 'application/json' }, body: JSON.stringify({ id: `crm${m.id.toString().padStart(6, '0')}`, summary: `FundRaiseo: ${m.name}${m.investor ? ` and ${m.investor}` : ''}`, start: { dateTime: m.starts_at.toISOString(), timeZone: 'Asia/Kolkata' }, end: { dateTime: at(m.starts_at.getTime() + HOUR), timeZone: 'Asia/Kolkata' }, attendees: [{ email: m.mine }, ...(m.email && !m.bad_email ? [{ email: m.email }] : [])], reminders: { useDefault: true }, conferenceData: { createRequest: { requestId: `crm-${m.id}`, conferenceSolutionKey: { type: 'hangoutsMeet' } } } }) });
    let e = r.ok ? ((await r.json()) as Row) : null; if (r.status === 409) { const g = await h.fetch(`${url}/crm${m.id.toString().padStart(6, '0')}`, { headers: { authorization: `Bearer ${await key()}` } }); e = g.ok ? ((await g.json()) as Row) : null; } // made already, only we did not hear the answer
    if (!e?.hangoutLink) throw new Error(`The calendar answered ${r.status}`);
    await h.db.tx(async (q) => { await q('update meetings set event_id = $2, place = $3 where id = $1', [m.id, e!.id, e!.hangoutLink]); await meetingLetter(h, q, m.id); });
  }
  for (const m of await q("select id, event_id from meetings where status = 'cancelled' and event_id is not null and starts_at > $1 limit 20", [at(h.now())])) { const r = await h.fetch(`${url}/${m.event_id}?sendUpdates=all`, { method: 'DELETE', headers: { authorization: `Bearer ${await key()}` } }); if (!r.ok && r.status !== 404 && r.status !== 410) throw new Error(`The calendar answered ${r.status}`); await q('update meetings set event_id = null where id = $1', [m.id]); }
}
