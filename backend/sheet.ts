// The Master Sheet copy. The app saves in the database first; this job copies every changed lead to the sheet a few seconds later.
// Each lead has its own row (lead number + 1), so writing two times never makes a double row.
import { googleKey } from './google-key.ts';
import type { Q, Row } from './db.ts';
import { indiaDay, indiaTime } from '../shared/days.ts';
import { at, setting, type House } from './house.ts';

export const HEADS = ['Lead ID', 'Name', 'Company', 'Phone', 'Email', 'Came from', 'Status', 'Colour', 'Who calls', 'Calls', 'Last call', 'Last result', 'Next call', 'Came in', 'Stage', 'Sector', 'Website', 'LinkedIn', 'About', 'Brought by', 'Why not', 'Client since', 'With', 'Changed'];
const day = (d: Date | null) => (d ? `${indiaDay(d.getTime())} ${indiaTime(d)}` : '');
const STATUS: Record<string, string> = { asked: 'New, waiting', open: 'Open', review: 'Waiting for the Admin', client: 'Client', rejected: 'Rejected', joined: 'Joined with another', forgotten: 'Forgotten' };
export async function lines(h: House, q: Q, ids: number[]): Promise<{ id: number; line: string[] }[]> {
  const w = new Map((await q('select kind, code, name from words')).map((x) => [x.kind + ':' + x.code, x.name]));
  const rows = await q(`select l.*, o.name as owner, b.name as bringer, c.onboarded_at, lead_colour(l.calls, l.last_call_at, l.last_result, l.missed, l.next_on, $2::date, 7) as colour, (select string_agg(p.name, ', ') from helpers x join people p on p.id = x.person_id where x.lead_id = l.id and x.until_at is null) as with_
    from leads l left join people o on o.id = l.owner_id left join people b on b.id = l.brought_by left join clients c on c.lead_id = l.id where l.id = any($1)`, [ids, indiaDay(h.now())]);
  return rows.map((l: Row) => ({ id: l.id, line: l.status === 'forgotten' ? [l.code, 'Forgotten', ...Array(HEADS.length - 2).fill('')] : [l.code, l.name, l.company, l.phone ?? '', l.email ?? '', w.get('source:' + l.source) ?? l.source, STATUS[l.status], l.status === 'open' ? l.colour : '', l.owner ?? '', String(l.calls), day(l.last_call_at), w.get('result:' + l.last_result) ?? '', l.next_on ?? '', day(l.registered_at), l.stage, l.sector, l.website, l.linkedin, l.about, l.bringer ?? '', l.reject_why ? `${w.get('result:' + l.reject_why) ?? l.reject_why}${l.reject_note ? ': ' + l.reject_note : ''}` : '', day(l.onboarded_at), l.with_ ?? '', day(new Date(h.now()))] }));
}
export async function copySheet(h: House) {
  const q = h.db.q, wait = await q('select lead_id, at::text as at from sheet_wait order by sheet_wait.at limit 400'); if (!wait.length) return 0;
  const all = await lines(h, q, wait.map((w) => w.lead_id));
  if (h.env.SHEET_ID && h.env.GOOGLE_KEY) {
    const last = String.fromCharCode(64 + HEADS.length), data = [...((await setting(q, 'sheet_heads', '')) === HEADS.join() ? [] : [{ range: `Leads!A1:${last}1`, values: [HEADS] }]), ...all.map((x) => ({ range: `Leads!A${x.id + 1}:${last}${x.id + 1}`, values: [x.line] }))];
    const r = await h.fetch(`https://sheets.googleapis.com/v4/spreadsheets/${h.env.SHEET_ID}/values:batchUpdate`, { method: 'POST', headers: { authorization: `Bearer ${await googleKey(h, 'https://www.googleapis.com/auth/spreadsheets')}`, 'content-type': 'application/json' }, body: JSON.stringify({ valueInputOption: 'RAW', data }) }); // RAW: a name can never become a formula
    if (!r.ok) throw new Error(`The sheet answered ${r.status}`);
  }
  await h.db.tx(async (q) => { for (const x of all) await q('insert into sheet_copy (lead_id, line, at) values ($1,$2,$3) on conflict (lead_id) do update set line = excluded.line, at = excluded.at', [x.id, JSON.stringify(x.line), at(h.now())]); for (const w of wait) await q('delete from sheet_wait where lead_id = $1 and at = $2::timestamptz', [w.lead_id, w.at]); });
  return all.length;
}
