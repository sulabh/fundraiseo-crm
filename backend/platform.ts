// What we know about a client from the FundRaiseo platform. The platform is the boss of these facts: we only copy them.
import type { Q, Row } from './db.ts';
import { at, tell, type House } from './house.ts';
import { tellTheirs } from './notices.ts';

const PHASES = ['A', 'B', 'C', 'D', 'E'];
/** One founder from the platform API, in our words. Field names: names-only field check of 24 December 2026. */
export function fromPlatform(f: Row): Row {
  const p = f.profile ?? {}, ask = p.fundraising_ask ?? {}, steps: Row[] = f.milestones ?? f.progress?.milestones ?? [], road = f.roadshow ?? {}, files: Row[] = f.data_room?.files ?? [];
  const phase = (m: Row) => String(m.phase ?? '').replace(/^phase\s*/i, '').charAt(0).toUpperCase(), done = (m: Row) => /complete|done|approved/i.test(String(m.status ?? '')) || !!m.completed_at, use = steps.filter((m) => !m.parked);
  return {
    name: f.name, email: f.email, phone: p.phone, company: p.company_name, website: p.company_website, linkedin: (p.team ?? []).find((t: Row) => t.linkedin_url)?.linkedin_url, raising: ask.amount ? `${ask.amount} ${ask.currency ?? ''}`.trim() : '', source: 'platform', registeredAt: f.created_at,
    platform: { ref: String(f.id), profile: num(p.profile_completion), readiness: num(f.onboarding?.scores?.readiness ?? f.onboarding?.scores?.provisional_readiness), lastActive: f.activity_summary?.last_founder_activity_at ?? f.last_active_at ?? null, nda: f.nda?.signed ? f.nda.signed_at ?? f.created_at : null, questions: !!f.onboarding?.completed_at, regs: Object.fromEntries(['cin', 'gst', 'dpiit'].filter((k) => f[k]?.status).map((k) => [k, String(f[k].status)])),
      phases: PHASES.map((x) => ({ p: x, all: use.filter((m) => phase(m) === x).length, done: use.filter((m) => phase(m) === x && done(m)).length })), late: use.filter((m) => !done(m) && m.target_date && Date.parse(m.target_date) < Date.now()).map((m) => String(m.title ?? 'A step')).slice(0, 20),
      asked: road.requested_at ?? road.created_at ?? (road.status ? f.updated_at ?? null : null), clientSigned: road.founder_signed_at ?? null, weSigned: road.company_signed_at ?? null,
      papers: files.map((x) => ({ kind: /engagement/i.test(`${x.category} ${x.name}`) ? 'letter' : /deck|model|financial|valuation|cin|gst|dpiit|company/i.test(`${x.category} ${x.name}`) ? 'papers' : 'dataRoom', name: String(x.name ?? x.category ?? 'File').slice(0, 120), info: String(x.review_status ?? ''), at: x.updated_at ?? null, ref: x.id ?? null })) },
  };
}
const num = (v: unknown) => Math.min(100, Math.max(0, Math.round(Number(v) || 0)));

export async function savePlatform(h: House, q: Q, leadId: number, x: Row) {
  const [old] = await q('select * from clients where lead_id = $1', [leadId]);
  await q('update leads set on_platform = true where id = $1 and not on_platform', [leadId]);
  await q(`insert into clients (lead_id, platform_ref, profile, readiness, phases, late_steps, last_active_at, nda_at, asked_at, client_signed_at, we_signed_at, papers, checks, regs) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
    on conflict (lead_id) do update set platform_ref = excluded.platform_ref, profile = excluded.profile, readiness = excluded.readiness, phases = excluded.phases, late_steps = excluded.late_steps, last_active_at = excluded.last_active_at, nda_at = excluded.nda_at,
    asked_at = excluded.asked_at, client_signed_at = excluded.client_signed_at, we_signed_at = excluded.we_signed_at, papers = excluded.papers, checks = clients.checks || excluded.checks, regs = excluded.regs`,
    [leadId, x.ref ?? null, x.profile ?? 0, x.readiness ?? 0, JSON.stringify(x.phases ?? []), x.late ?? [], x.lastActive ?? null, x.nda ?? null, x.asked ?? null, x.clientSigned ?? null, x.weSigned ?? null, JSON.stringify(x.papers ?? []), JSON.stringify({ questions: !!x.questions }), JSON.stringify(x.regs ?? {})]);
  const [now] = await q('select c.*, l.name, l.status from clients c join leads l on l.id = c.lead_id where c.lead_id = $1', [leadId]);
  if (old) for (const s of whatIsNew(old, now!)) await q('insert into news (lead_id, at, what) values ($1,$2,$3)', [leadId, at(h.now()), s]);
  if (old) await tellNews(h, q, old, now!);
  if (now!.status === 'client') await roadshowSteps(h, q, now!, !!old?.asked_at, !!(old?.client_signed_at && old?.we_signed_at));
}
const FACTS = ['platform_ref', 'profile', 'readiness', 'phases', 'late_steps', 'last_active_at', 'nda_at', 'asked_at', 'client_signed_at', 'we_signed_at', 'papers', 'regs'];
/** Everything the platform told us about one person, as it is now. */
export const factsOf = async (q: Q, leadId: number): Promise<Row | null> => (await q('select to_jsonb(c) as c from clients c where lead_id = $1', [leadId]))[0]?.c ?? null;
/** Puts older facts back, or the facts of somebody who was joined. What our team wrote (stage, next step) stays. */
export const putFacts = (q: Q, leadId: number, facts: Row) => q(`update clients c set ${FACTS.map((k) => `${k} = r.${k}`).join(', ')} from jsonb_populate_record(null::clients, $2::jsonb) r where c.lead_id = $1`, [leadId, JSON.stringify(facts)]);
/** Two leads were joined, and only the one who goes away has a FundRaiseo account: the one who stays gets it. */
export async function takeAccount(h: House, q: Q, from: number, to: number): Promise<Row | null> {
  const [mine, theirs] = [await factsOf(q, to), await factsOf(q, from)]; if (!theirs || mine?.platform_ref) return null;
  if (!mine) await q('update clients set lead_id = $1 where lead_id = $2', [to, from]);
  else { await q('update clients set platform_ref = null where lead_id = $1', [from]); await putFacts(q, to, theirs); }
  const [now] = await q('select c.*, l.name, l.status from clients c join leads l on l.id = c.lead_id where c.lead_id = $1', [to]); if (now!.status === 'client') await roadshowSteps(h, q, now!, !!mine?.asked_at, !!(mine?.client_signed_at && mine?.we_signed_at));
  return { moved: !mine, theirs };
}
/** What the member or Customer Delight should hear at once: a number was approved, steps are late, or the founder is back after two weeks. */
async function tellNews(h: House, q: Q, a: Row, b: Row) {
  const yes = (x: Row, k: string) => /^approved$/i.test(String(x.regs?.[k] ?? '')), who = b.name as string, say = (m: Omit<Parameters<typeof tellTheirs>[3], 'action'>) => tellTheirs(h, q, b.lead_id, { action: 'See', ...m });
  if (a.regs) for (const [k, name] of [['cin', 'CIN'], ['gst', 'GST'], ['dpiit', 'DPIIT']] as const) if (yes(b, k) && !yes(a, k)) await say({ icon: 'shield-check', tone: 'green', title: `${who}: ${name} is approved`, body: 'On FundRaiseo.' });
  const fresh = (b.late_steps as string[]).filter((s) => !(a.late_steps as string[]).includes(s)); if (fresh.length) await say({ icon: 'clock', tone: 'amber', kind: 'action', title: `${who}: ${b.late_steps.length} late ${b.late_steps.length === 1 ? 'step' : 'steps'}`, body: fresh.slice(0, 3).join(', ') });
  const was = a.last_active_at ? new Date(a.last_active_at).getTime() : 0, is = b.last_active_at ? new Date(b.last_active_at).getTime() : 0, day = 24 * 3_600_000; if (was && is - was > 14 * day && h.now() - is < 2 * day) await say({ icon: 'activity', tone: 'green', kind: 'update', title: `${who} is back on FundRaiseo`, body: 'After more than 2 weeks. A good moment to call.' });
}
function whatIsNew(a: Row, b: Row) {
  const out: string[] = [], names = new Map((a.papers as Row[]).map((p) => [p.name, p.at]));
  for (const p of b.papers as Row[]) if (!names.has(p.name)) out.push(`Added: ${p.name}`); else if (p.at && names.get(p.name) !== p.at) out.push(`New version: ${p.name}`);
  if (!a.nda_at && b.nda_at) out.push('Signed the NDA'); if (b.profile >= a.profile + 10) out.push(`Page is ${b.profile}% ready`);
  for (const p of b.phases as Row[]) { const o = (a.phases as Row[]).find((x) => x.p === p.p); if (o && p.all && p.done === p.all && o.done < o.all) out.push(`Finished phase ${p.p}`); }
  return out.slice(0, 8);
}
/** The platform's own order: the client asks for a Roadshow, then both sides sign, then the Roadshow opens by itself. */
export async function roadshowSteps(h: House, q: Q, c: Row, askedBefore: boolean, signedBefore: boolean) {
  const { addEvent } = await import('./leads.ts');
  if (c.asked_at && !askedBefore) { await addEvent(h, q, c.lead_id, 'presentation', 'gold', `${c.name} asked for a Roadshow`, 'on FundRaiseo'); await tell(h, q, { to: 'admins', icon: 'presentation', tone: 'amber', byItself: true, title: `${c.name} asks for a Roadshow`, body: 'Who helps?', action: 'Give', page: `give/${c.lead_id}`, about: `road:${c.lead_id}` }); }
  if (c.client_signed_at && c.we_signed_at && !signedBefore) {
    await addEvent(h, q, c.lead_id, 'pencil', 'green', 'Engagement letter signed by both sides');
    if (!c.stage) await q("update clients set stage = 'preparation', stage_at = $2 where lead_id = $1", [c.lead_id, at(h.now())]);
    for (const p of await q('select person_id from helpers where lead_id = $1 and roadshow and until_at is null', [c.lead_id])) await tell(h, q, { to: p.person_id, icon: 'presentation', tone: 'green', title: 'The Roadshow is open', body: `${c.name}: both sides signed.`, action: 'See', page: `client/${c.lead_id}/roadshow` });
  }
}
