// Who gets the new lead? Special rules first, then the least busy member who takes that source.
import type { Q, Row } from './db.ts';
import { indiaDay } from '../shared/days.ts';
import type { House } from './house.ts';

export const groupOf = (source: string) => (source === 'facebook' || source === 'instagram' ? 'meta' : source);
const CHOSEN = ['linkedin', 'meta', 'platform']; // the sources the Admin ticks in Team & access. Any other source: everybody.

/** Members who may get a lead now: not away, not full for today. The least busy one is first. */
export async function freeMembers(h: House, q: Q, source?: string): Promise<Row[]> {
  const rows = await q(`select p.id, p.name, p.takes, p.most_a_day as most, (select count(*) from leads l where l.owner_id = p.id and l.status = 'open')::int as open,
      (select count(*) from leads l where l.owner_id = p.id and india_day(l.given_at) = $1::date)::int as today, (select max(l.given_at) from leads l where l.owner_id = p.id) as last
    from people p where p.status = 'active' and 'member' = any(p.jobs) and not p.away order by open, last nulls first, p.id`, [indiaDay(h.now())]);
  const g = source ? groupOf(source) : '';
  return rows.filter((r) => r.today < r.most && (!CHOSEN.includes(g) || r.takes.includes(g)));
}
export async function pickMember(h: House, q: Q, lead: Row): Promise<Row | null> {
  const free = await freeMembers(h, q, lead.source), text = `${lead.sector} ${lead.company} ${lead.about}`.toLowerCase();
  for (const r of await q('select words, person_id from give_rules where works order by id')) {
    if (!r.words.toLowerCase().split(',').map((w: string) => w.trim()).filter(Boolean).some((w: string) => text.includes(w))) continue;
    const all = await freeMembers(h, q), hit = all.find((f) => f.id === r.person_id); if (hit) return hit;
  }
  return free[0] ?? null;
}
/** Leads that wait because everybody was full or away. */
export async function giveWaiting(h: House, q: Q) {
  const { giveLead } = await import('./leads.ts'); let n = 0;
  for (const l of await q("select * from leads where status = 'open' and owner_id is null order by registered_at limit 200")) { const m = await pickMember(h, q, l); if (!m) continue; await giveLead(h, q, l, m, ''); n++; }
  return n;
}
