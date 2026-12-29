// Brings the old Google Sheets into this database: every lead with its own Lead ID, every call, every letter, every line.
// The Google Sheets are only read. A reading is one file with all their lines; this file turns it into our tables, in one go: all of it, or nothing.
// Until we are online the Google Sheet is the boss, so a new reading takes the place of the older one. People, passwords, words, rules and the security log stay.
import type { Q, Row } from './db.ts';
import { cleanEmail, cleanPhone } from '../shared/door.ts';
import { fromIndia, isDay } from '../shared/days.ts';
import { SECTORS, type Result } from '../shared/calls.ts';
import type { Job } from '../shared/jobs.ts';
import { LEVEL_PAPERS } from '../shared/papers.ts';
import { at, note, tell, type House } from './house.ts';
import { recount, whoIsIt } from './leads.ts';
import { tidy } from './intake.ts';

type Line = [number, ...string[]]; // the number of the line in the tab, then its boxes
export type Reading = { kind: 'fundraiseo-reading'; readAt: string; books: Record<string, Record<string, Line[]>> };
export type Count = { what: string; sheet: number; here: number; note?: string; gone?: number }; // gone: lines about a lead that is not in the Sheet any more
export type Look = { what: string; codes: string[] };
export class Different extends Error {} // the reading is not what we expect. Nothing is changed

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], two = (s: string | number) => String(s).padStart(2, '0');
/** Reads the ways a day is written in the Sheets: 25-Nov-2026, 25/11/2026 14:05, 2026-11-25 14:05, Nov 25, 2026, 14:05. The clock is India's. */
export function readTime(s: string, clock = '12:00', india = true): { day: string; at: string } | null {
  let d = '', t = ''; const x = s.trim(); let m: RegExpExecArray | null;
  if (/^\d{4}-\d\d-\d\dT.*([+-]\d\d:?\d\d|Z)$/.test(x)) { const ms = Date.parse(x.replace(/([+-]\d\d)(\d\d)$/, '$1:$2')); return Number.isNaN(ms) ? null : { day: new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 10), at: at(ms) }; }
  if ((m = /^(\d{1,2})-([A-Za-z]{3})[a-z]*-(\d{4})(?:[ ,]+(\d{1,2}:\d\d(?::\d\d)?))?$/.exec(x))) { d = `${m[3]}-${two(MONTHS.indexOf(m[2]!.toLowerCase()) + 1)}-${two(m[1]!)}`; t = m[4] ?? ''; }
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}:\d\d(?::\d\d)?))?$/.exec(x))) { d = `${m[3]}-${two(m[2]!)}-${two(m[1]!)}`; t = m[4] ?? ''; }
  else if ((m = /^(\d{4}-\d\d-\d\d)(?:[ T]+(\d{1,2}:\d\d(?::\d\d)?))?(?: IST)?$/.exec(x))) { d = m[1]!; t = m[2] ?? ''; }
  else if ((m = /^([A-Za-z]{3})[a-z]* (\d{1,2}), (\d{4})(?:,? +(\d{1,2}:\d\d(?::\d\d)?))?$/.exec(x))) { d = `${m[3]}-${two(MONTHS.indexOf(m[1]!.toLowerCase()) + 1)}-${two(m[2]!)}`; t = m[4] ?? ''; }
  if (!isDay(d)) return null; const [hh, mm, ss] = (t || clock).split(':'); if (Number(hh) > 23 || Number(mm) > 59) return null;
  const ms = Date.parse(india ? fromIndia(d, `${two(hh!)}:${mm}`) : `${d}T${two(hh!)}:${mm}:00Z`) + Number(ss ?? 0) * 1000; return { day: new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 10), at: at(ms) };
}
const time = (s: string, clock?: string) => readTime(s, clock)?.at ?? null, day = (s: string) => readTime(s)?.day ?? null, whole = (s: string, max = 100) => Math.min(max, Math.max(0, Math.round(Number(s.replace(/[%,]/g, '')) || 0)));
const CODE = /\b\d{8}(?:LI|FB|IG|FR|PREL|AD|EX)\d+\b/g, letters = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** What a status of the Sheet means here: what the last call said, and where the lead is now. */
const STATUS: [RegExp, Result | null, string][] = [[/^new$/i, null, 'open'], [/no answer/i, 'no_answer', 'open'], [/busy/i, 'busy', 'open'], [/connected - (interested|follow)/i, 'interested', 'open'], [/callback|follow-up pending/i, 'later', 'open'], [/review \/ meeting/i, 'meeting', 'open'],
  [/sent for approval/i, 'join', 'review'], [/converted \/ onboarded/i, 'join', 'client'], [/^not interested$/i, 'not_interested', 'rejected'], [/^invalid contact$/i, 'wrong', 'rejected'], [/^reject lead$/i, 'reject', 'rejected']];
export const statusOf = (s: string): { result: Result | null; status: string; known: boolean } => { const x = s.length > 40 ? undefined : STATUS.find(([r]) => r.test(s)); return x ? { result: x[1], status: x[2], known: true } : { result: 'later', status: 'open', known: false }; };
const STAGE: Record<string, string> = { idea: 'Idea', preseed: 'Pre-seed', seed: 'Seed', preseriesa: 'Pre-Series A', seriesa: 'Series A and later', seriesb: 'Series A and later', seriesc: 'Series A and later', seriescandbeyond: 'Series A and later' };
const stage = (s: string) => STAGE[letters(s)] ?? s, SECTOR = new Map(SECTORS.map((s) => [letters(s), s])), sector = (s: string) => SECTOR.get(letters(s)) ?? s;
const why = (reason: string, before: string): Result => (/wrong (number|person)|invalid|incorrect number|does(n.t| not) exist/i.test(reason) || /invalid/i.test(before) ? 'wrong' : /not interested|no interest/i.test(reason) || /^not interested/i.test(before) ? 'not_interested' : 'reject');

/** The lines of one tab as { heading: box }. */
type Boxes = { line: number; get: (heading: string) => string };
function tab(r: Reading, book: string, name: string, needs: string[]): Boxes[] {
  const rows = r.books[book]?.[name]; if (!rows?.length) throw new Different(`The tab "${name}" is missing.`);
  const heads = new Map<string, number>(); rows[0]!.slice(1).forEach((x, i) => { const k = String(x ?? '').trim(); if (k && !heads.has(k)) heads.set(k, i + 1); });
  for (const n of needs) if (!heads.has(n)) throw new Different(`The tab "${name}" has no "${n}" any more.`);
  return rows.slice(1).map((x) => ({ line: x[0], get: (k) => { const i = heads.get(k); return i === undefined ? '' : String(x[i] ?? '').trim(); } }));
}
/** Puts many lines into a table at once. */
const put = async (q: Q, table: string, cols: string[], rows: Row[]) => { for (let i = 0; i < rows.length; i += 500) await q(`insert into ${table} (${cols.join(', ')}) overriding system value select ${cols.join(', ')} from jsonb_populate_recordset(null::${table}, $1::jsonb)`, [JSON.stringify(rows.slice(i, i + 500))]); };

type Lead = Row & { code: string };
const LEAD = ['id', 'code', 'name', 'company', 'email', 'phone', 'phone_raw', 'source', 'met_at', 'campaign', 'about', 'stage', 'sector', 'raising', 'website', 'linkedin', 'important', 'status', 'owner_id', 'brought_by', 'registered_at', 'added_at', 'given_at', 'calls', 'missed', 'last_call_at', 'last_result', 'next_on', 'back_note', 'reject_why', 'reject_note', 'rejected_by', 'rejected_at', 'joined_into', 'news_ok', 'bad_email', 'on_platform', 'version'];

/** Reads one whole reading into the database. Everything is counted again at the end: if one number is wrong, nothing is changed. */
export async function bringIn(h: House, r: Reading): Promise<{ counts: Count[]; look: Look[] }> {
  if (r?.kind !== 'fundraiseo-reading' || !r.books || Number.isNaN(Date.parse(r.readAt))) throw new Different('This file is not a reading of the Google Sheet.');
  return h.db.tx((q) => all(h, q, r));
}
async function all(h: House, q: Q, r: Reading) {
  const M = 'Master', F = 'Forms', now = at(h.now()), counts: Count[] = [], look = new Map<string, string[]>(), see = (what: string, code: string) => { look.set(what, [...(look.get(what) ?? []), code]); };
  const L = tab(r, M, 'Leads', ['Lead ID', 'Source', 'Name', 'Company', 'Email', 'Phone', 'Assigned to', 'Status', 'Date received / added', 'Latest remark (type here after each call)', 'Next follow-up date (optional override)', 'Follow-up due', 'Priority', 'Old ID (before 25-Nov rename)', 'Merged lead IDs']).filter((x) => x.get('Lead ID'));
  const R = tab(r, M, 'Rejected Leads', ['Lead ID', 'Name', 'Source', 'Assigned to (at rejection)', 'Status before rejection', 'Reason for rejection', 'Rejected by', 'Rejected on', 'Email', 'Phone']).filter((x) => x.get('Lead ID'));
  const K = tab(r, M, 'Call Log', ['Log ID', 'Date and time', 'Lead ID', 'Team member', 'Status at the time', 'Remark', 'Next follow-up date set', 'Entry type', 'Entered by']).filter((x) => x.get('Lead ID'));
  const A = tab(r, M, 'App Users', ['Name', 'Email', 'Role (admin/member)', 'Active (Y/N)']).filter((x) => x.get('Email')), P = tab(r, M, 'Platform Sync Data', ['Platform ID', 'Email', 'Name']).filter((x) => x.get('Platform ID')), E = tab(r, M, 'Email Log', ['Sent At', 'Lead ID', 'To', 'Type', 'Subject', 'Status']).filter((x) => x.get('Lead ID'));
  const LI = tab(r, F, 'Linkedin Leads', ['lead_id', 'created_time', 'Email address']).filter((x) => x.get('lead_id')), ME = tab(r, F, 'Meta leads', ['L', 'created_time', 'platform', 'email']).filter((x) => x.get('L'));
  const HELD = tab(r, M, 'Held Duplicates', ['Held ID', 'Source', 'Source ID', 'Matches (Lead ID)', 'Status']).filter((x) => x.get('Held ID')), CLEAN = tab(r, M, 'Cleanup Log', ['Lead ID', 'Kept record (ID)']), NOT = tab(r, M, 'Not Duplicates', ['Lead ID A', 'Lead ID B']).filter((x) => x.get('Lead ID A')), FB = tab(r, M, 'Feedback', ['Submitted by', 'Title', 'Details', 'Status']).filter((x) => x.get('Details') || x.get('Title')), GIVEN = tab(r, M, 'Assignment Log', ['Logged at', 'Lead ID', 'Role', 'To']);
  if (new Set(L.map((x) => x.get('Lead ID'))).size !== L.length) throw new Different('One Lead ID is two times in the tab "Leads".');
  for (const x of [...L, ...R]) if (!new RegExp(`^${CODE.source.slice(2, -2)}$`).test(x.get('Lead ID'))) throw new Different(`"${x.get('Lead ID')}" is not a Lead ID.`);

  // ---- the team. Somebody new gets a place here, without a password. Nobody who is here already is changed
  const who = new Map<string, number>(), team = new Map<string, Boxes[]>(); for (const x of A) team.set(cleanEmail(x.get('Email')), [...(team.get(cleanEmail(x.get('Email'))) ?? []), x]); // one person can have two lines there: one as a member, one as an Admin
  for (const [email, all] of team) {
    const yes = (c: string) => all.some((x) => /^y/i.test(x.get(c))), role = (r: string) => all.some((x) => x.get('Role (admin/member)').toLowerCase() === r), jobs = [role('member') && 'member', yes('Customer Delight (Y/N)') && 'delight', role('admin') && 'admin'].filter(Boolean) as Job[], names = all.flatMap((x) => [x.get('Member name (must match "Assigned to")'), x.get('Name'), x.get('Username')]).filter(Boolean);
    let [p] = await q('select id from people where email = $1', [email]);
    if (!p) [p] = await q('insert into people (name, email, status, jobs, papers, takes, most_a_day, created_at) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id', [names[0], email, yes('Active (Y/N)') ? 'active' : 'stopped', jobs, LEVEL_PAPERS.basic,
      ([['Takes LinkedIn Leads (Y/N)', 'linkedin'], ['Takes Meta Leads (Y/N)', 'meta'], ['Takes Founder Directory (Y/N)', 'platform']] as const).filter(([c]) => yes(c)).map(([, s]) => s), Math.min(200, Math.max(0, ...all.map((x) => Number(x.get('Max Daily Leads')) || 0)) || 15), now]);
    for (const n of names) if (!who.has(n.toLowerCase())) who.set(n.toLowerCase(), p!.id);
  }
  const person = (s: string) => who.get(s.toLowerCase()) ?? null;
  /** "Admin (Name)", "Name (Customer Delight)", "Name (auto-saved)", "Name", or nobody we can name: "Admin", "System", "Sheet". */
  const typedBy = (s: string): { id: number | null; job: Job } => { const t = s.replace(/\s*\(auto-saved\)$/i, ''), a = /^Admin\s*\((.+)\)$/i.exec(t), d = /^(.+?)\s*\(Customer Delight\)$/i.exec(t); return a ? { id: person(a[1]!), job: 'admin' } : d ? { id: person(d[1]!), job: 'delight' } : { id: person(t), job: 'member' }; };
  for (const x of L) if (x.get('Assigned to') && !person(x.get('Assigned to'))) throw new Different(`"${x.get('Assigned to')}" has leads, but is not in the tab "App Users".`);

  // ---- the forms, exactly as they came
  type Form = { source: 'linkedin' | 'meta'; ref: string; from: string; row: Row; clean: Row; when: string | null }; const forms: Form[] = [], rowOf = (x: Boxes, heads: string[]) => Object.fromEntries(heads.map((k) => [k, x.get(k)]).filter(([, v]) => v !== '')), headsOf = (b: string, t: string) => r.books[b]![t]![0]!.slice(1).map(String).filter(Boolean);
  for (const x of LI) { const t = readTime(x.get('created_time'), '12:00', !/^[A-Za-z]/.test(x.get('created_time'))); // LinkedIn's own export writes "Nov 25, 2026, 14:05" in world time, our sync writes Indian time
    forms.push({ source: 'linkedin', ref: liRef(x.get('lead_id')), from: 'linkedin', row: rowOf(x, headsOf(F, 'Linkedin Leads')), when: t?.at ?? null, clean: { name: `${x.get('First name')} ${x.get('Last name')}`, email: x.get('Email address'), phone: x.get('Phone number'), campaign: x.get('form_name'), source: 'linkedin', registeredAt: t?.at } }); }
  for (const x of ME) { const t = readTime(x.get('created_time')), from = /ig|insta/i.test(x.get('platform')) ? 'instagram' : 'facebook';
    forms.push({ source: 'meta', ref: x.get('L').replace(/^l:/, ''), from, row: rowOf(x, headsOf(F, 'Meta leads')), when: t?.at ?? null, clean: { name: `${x.get('first_name')} ${x.get('last_name')}`, email: x.get('email'), phone: x.get('phone_number').replace(/^p:/, ''), campaign: x.get('campaign_name'), stage: stage(x.get('funding_stage')), sector: sector(x.get('sector').replace(/_/g, ' ')), raising: x.get('fundraising_target'), source: from, registeredAt: t?.at } }); }
  const formByRef = new Map(forms.map((f) => [f.ref, f])), refOf = (old: string) => liRef(old.replace(/^l:/, ''));
  const emailForm = new Map<string, Form>(), phoneForm = new Map<string, Form>(); for (const f of forms) { f.clean = tidy(f.clean); if (f.clean.email && !emailForm.has(f.clean.email)) emailForm.set(f.clean.email, f); if (f.clean.phone && !phoneForm.has(f.clean.phone)) phoneForm.set(f.clean.phone, f); }
  const accounts = new Map(P.map((x) => [cleanEmail(x.get('Email')), x]));

  // ---- the leads. Every Lead ID stays what it is
  const ids = new Map((await q('select code, id from leads')).map((x) => [x.code as string, x.id as number])), leads = new Map<string, Lead>(), events: Row[] = [], known: Row[] = [], calls: Row[] = [], leadOfForm = new Map<string, Lead>();
  const newId = async (code: string) => ids.get(code) ?? (await q("select nextval(pg_get_serial_sequence('leads','id'))::int8 as id"))[0]!.id as number;
  const sourceOf = (code: string, name: string) => ({ LI: 'linkedin', FB: 'facebook', IG: 'instagram', FR: 'platform', PREL: 'prereg' })[/[A-Z]+/.exec(code)![0]] ?? (/linkedin/i.test(name) ? 'linkedin' : /meta|facebook/i.test(name) ? 'facebook' : /insta/i.test(name) ? 'instagram' : /platform/i.test(name) ? 'platform' : /pre-reg/i.test(name) ? 'prereg' : 'old_list');
  const start = async (code: string, x: Row): Promise<Lead> => {
    const email = cleanEmail(x.email).replace(/^mailto:/, ''), phone = cleanPhone(x.phone), source = sourceOf(code, x.source), form = (x.old && formByRef.get(refOf(x.old))) || (source === 'linkedin' || source === 'facebook' || source === 'instagram' ? emailForm.get(email) ?? (phone ? phoneForm.get(phone) : undefined) : undefined), acc = accounts.get(email), idDay = `${code.slice(0, 4)}-${code.slice(4, 6)}-${code.slice(6, 8)}`;
    const came = (source === 'prereg' ? time(idDay) : source === 'platform' ? time(acc?.get('Registered (IST)') ?? '') : form?.when) ?? time(x.received) ?? time(idDay)!; // pre-registered: the day in the Lead ID
    const l: Lead = { id: await newId(code), code, name: x.name || email.split('@')[0] || 'No name', company: x.company, email: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : null, phone, phone_raw: x.phone, source, met_at: '', campaign: x.campaign, about: x.about ?? '', stage: stage(x.stage), sector: sector(x.sector), raising: x.raising, website: '', linkedin: '',
      important: /high/i.test(x.priority) ? 'high' : /low/i.test(x.priority) ? 'low' : 'normal', status: 'open', owner_id: person(x.owner), brought_by: person(x.owner), registered_at: came, added_at: came, given_at: null, calls: 0, missed: 0, last_call_at: null, last_result: null, next_on: null, back_note: '', reject_why: null, reject_note: '', rejected_by: null, rejected_at: null, joined_into: null, news_ok: true, bad_email: false, on_platform: false, version: 1 };
    if (x.phone && !phone) see('The phone number looks wrong', code); if (x.email && !l.email) see('The email looks wrong', code);
    events.push({ lead_id: l.id, at: came, icon: 'inbox', tone: 'gold', what: source === 'platform' ? `${l.name} signed up on FundRaiseo` : source === 'prereg' ? `${l.name} pre-registered` : source === 'old_list' ? `${l.name} is new in our list` : `${l.name} filled our form`, detail: source === 'prereg' ? `${x.campaign ? `${x.campaign}. ` : ''}Only the day is known` : x.campaign && source !== 'platform' ? `advert "${x.campaign}"` : '' });
    if (x.old && formByRef.has(refOf(x.old))) leadOfForm.set(refOf(x.old), l); leads.set(code, l); return l;
  };
  const live = new Map<string, { x: Boxes; s: ReturnType<typeof statusOf> }>();
  for (const x of L) {
    const code = x.get('Lead ID'), s = statusOf(x.get('Status')), l = await start(code, { name: x.get('Name'), company: x.get('Company'), email: x.get('Email'), phone: x.get('Phone'), source: x.get('Source'), campaign: x.get('Campaign / tier'), stage: x.get('Funding stage'), sector: x.get('Sector'), raising: x.get('Funding target (as entered)'), priority: x.get('Priority'), owner: x.get('Assigned to'), received: x.get('Date received / added'), old: x.get('Old ID (before 25-Nov rename)'), about: [x.get('Funding reason'), x.get('Platform details')].filter(Boolean).join('. ') });
    live.set(code, { x, s }); Object.assign(l, { status: s.status, linkedin: /^https?:/i.test(x.get('LinkedIn profile')) ? x.get('LinkedIn profile') : '', on_platform: /^y/i.test(x.get('On platform')) });
    if (s.status === 'open' && s.result) l.next_on = day(x.get('Next follow-up date (optional override)')) ?? day(x.get('Follow-up due')); else if (s.status === 'open') l.next_on = day(x.get('Next follow-up date (optional override)'));
    if (!s.known) see('The status had other words in it. They are in the story now', code);
  }

  // ---- people we said no to. One person can have more than one Lead ID there: one stays, the others are joined into it, and no Lead ID is lost
  const byCode = new Map<string, Boxes[]>(); for (const x of R) byCode.set(x.get('Lead ID'), [...(byCode.get(x.get('Lead ID')) ?? []), x]); for (const v of byCode.values()) v.sort((a, b) => (time(a.get('Rejected on')) ?? '').localeCompare(time(b.get('Rejected on')) ?? '') || a.line - b.line);
  const mail = (x: Boxes) => cleanEmail(x.get('Email')), tel = (x: Boxes) => cleanPhone(x.get('Phone')) ?? '', alike = (a: Boxes, b: Boxes) => (!!mail(a) && mail(a) === mail(b)) || (!!tel(a) && tel(a) === tel(b)) || (!!letters(a.get('Name')) && letters(a.get('Name')) === letters(b.get('Name')));
  const place = new Map<Boxes, string>(); // which Lead ID a line really belongs to
  for (const [code, list] of byCode) for (const x of list) { let to = code; if (x !== list[0] && !alike(x, list[0]!)) { to = [...byCode].find(([c, v]) => c !== code && alike(v[0]!, x))?.[0] ?? code; see(to === code ? 'Two people had one Lead ID in "Rejected Leads"' : 'A line in "Rejected Leads" had the Lead ID of somebody else. It is with the right person now', code); } place.set(x, to); }
  for (const [code, list] of byCode) {
    if (leads.has(code)) continue; const x = list[0]!; let old = ''; try { old = String(JSON.parse(x.get('Lead data (JSON, used by Restore. Do not edit)')).oldId ?? ''); } catch { /* no older number */ }
    const l = await start(code, { name: x.get('Name'), company: x.get('Company'), email: x.get('Email'), phone: x.get('Phone'), source: x.get('Source'), campaign: x.get('Campaign / tier'), stage: x.get('Funding stage'), sector: x.get('Sector'), raising: x.get('Funding target'), priority: x.get('Priority'), owner: x.get('Assigned to (at rejection)'), received: x.get('Date received / added'), old });
    Object.assign(l, { status: 'rejected', reject_why: why(x.get('Reason for rejection'), x.get('Status before rejection')), reject_note: x.get('Reason for rejection'), rejected_by: person(x.get('Rejected by')), rejected_at: time(x.get('Rejected on')) });
  }
  const boss = new Map<string, string>(), top = (c: string): string => { const b = boss.get(c); return b && b !== c ? top(b) : c; }, worked = new Map<string, number>(); for (const k of K) if (k.get('Entry type') === 'Call') worked.set(k.get('Lead ID'), (worked.get(k.get('Lead ID')) ?? 0) + 1);
  const rank = (c: string) => (live.has(c) ? 1e9 : 0) + (worked.get(c) ?? 0) * 1000, extra = new Map<string, string>(); // extra: Lead IDs that have no line of their own any more
  const join = (a: string, b: string, kept = false) => { const x = top(a), y = top(b); if (x === y || !leads.has(x) || !leads.has(y)) return; if (live.has(x) && live.has(y)) { if (!NOT.some((n) => [x, y].includes(n.get('Lead ID A')) && [x, y].includes(n.get('Lead ID B')))) see('Two open leads look like one person', `${x} and ${y}`); return; } const [stay, go] = live.has(x) || (kept && !live.has(y)) ? [x, y] : live.has(y) ? [y, x] : rank(x) > rank(y) || (rank(x) === rank(y) && x < y) ? [x, y] : [y, x]; boss.set(go, stay); };
  for (const x of L) for (const c of x.get('Merged lead IDs').match(CODE) ?? []) if (leads.has(c)) join(x.get('Lead ID'), c, true); else extra.set(c, x.get('Lead ID'));
  for (const x of CLEAN) if (x.get('Kept record (ID)') && x.get('Kept record (ID)') !== x.get('Lead ID')) join(x.get('Kept record (ID)'), x.get('Lead ID'), true);
  for (const [x, code] of place) for (const c of /duplicate|same person|merged/i.test(x.get('Reason for rejection')) ? x.get('Reason for rejection').match(CODE) ?? [] : []) if (c !== code) join(c, code, true);
  const seen = new Map<string, string>(); for (const l of [...leads.values()].sort((a, b) => Number(live.has(b.code)) - Number(live.has(a.code)))) for (const k of [l.email && `e:${l.email}`, l.phone && `p:${l.phone}`].filter(Boolean) as string[]) { const had = seen.get(k); if (had) join(had, l.code); else seen.set(k, l.code); }
  for (const x of L) for (const v of x.get('Additional emails').split(/[,;\s]+/).filter(Boolean).map((e) => `e:${cleanEmail(e)}`).concat(x.get('Additional phone numbers').split(/[,;|]+/).map((p) => `p:${cleanPhone(p) ?? ''}`))) { const had = seen.get(v); if (had && v.length > 2 && !live.has(had)) join(x.get('Lead ID'), had, true); }
  const main = (code: string) => leads.get(top(code)) ?? (extra.has(code) ? leads.get(top(extra.get(code)!)) : undefined), also = (l: Lead, kind: 'phone' | 'email' | 'platform', value: string | null) => { if (!value || value === (kind === 'phone' ? l.phone : kind === 'email' ? l.email : null) || known.some((k) => k.lead_id === l.id && k.kind === kind && k.value === value)) return; known.push({ lead_id: l.id, twin_id: null, kind, value, at: r.readAt }); };
  const same = (l: Lead) => /^(duplicate of|merged into)/i.test(l.reject_note);
  for (const [go] of boss) { const l = leads.get(go)!, to = leads.get(top(go))!; also(to, 'phone', l.phone); also(to, 'email', l.email); if (!to.phone && l.phone && ![...leads.values()].some((o) => o !== l && o.phone === l.phone)) to.phone = l.phone; if (!to.company) to.company = l.company; Object.assign(l, { status: 'joined', joined_into: to.id, phone: null, email: null, next_on: null }); events.push({ lead_id: to.id, at: l.rejected_at ?? l.registered_at, icon: 'copy', tone: 'purple', what: `${l.name} (${l.code}) is the same person`, detail: [`${l.code} is part of ${to.code}`, same(l) ? l.reject_note : ''].filter(Boolean).join('. ') }); }
  for (const { x } of live.values()) { const l = main(x.get('Lead ID'))!; for (const e of x.get('Additional emails').split(/[,;\s]+/)) if (e.includes('@')) also(l, 'email', cleanEmail(e)); for (const p of x.get('Additional phone numbers').split(/[,;|]+/)) also(l, 'phone', cleanPhone(p)); if (/merged/i.test(x.get('Platform match status'))) also(l, 'email', cleanEmail(x.get('Matched platform email')) || null); }

  // ---- the call log: calls, updates of clients, and what the app wrote down
  const lost = { call: 0, other: 0, mail: 0 }, gone = (k: keyof typeof lost, code: string) => { lost[k]++; see('A line in the logs is about a lead that is gone. It is only kept as it was', code); }, WHAT: Record<string, [string, string]> = { 'Platform Match': ['rocket', 'green'], Cleanup: ['copy', 'purple'], 'Onboarding Approved': ['star', 'green'], Edited: ['pencil', 'purple'], Merged: ['copy', 'purple'], 'Lead Reverted': ['undo-2', 'amber'], 'Lead Rejected': ['ban', 'red'], Removed: ['ban', 'red'], Reassigned: ['user-check', 'purple'], 'Lead Restored': ['archive-restore', 'green'], 'Journey Update': ['pencil', 'green'] };
  const nCalls = { call: 0, journey: 0, event: 0 }, notes = new Map<string, Set<string>>(), onboarded = new Map<string, string>(), saidNo = new Map<string, { at: string; by: number | null }>();
  for (const k of K) {
    const code = k.get('Lead ID'), own = leads.get(code) ?? main(code), when = time(k.get('Date and time')), type = k.get('Entry type'), by = typedBy(k.get('Entered by')), text = k.get('Remark'); if (!own || !when) { gone(type === 'Call' ? 'call' : 'other', code); continue; }
    const s = statusOf(k.get('Status at the time')), member = person(k.get('Team member')); notes.set(code, (notes.get(code) ?? new Set()).add(letters(text)));
    if (type === 'Call') { const p = by.id ?? member ?? own.owner_id; if (!p) { gone('call', code); continue; } nCalls.call++; calls.push({ lead_id: own.id, person_id: p, at: when, job: by.job, kind: 'call', result: s.known ? s.result : null, note: text, next_on: day(k.get('Next follow-up date set')), key: null }); if (s.status === 'rejected') saidNo.set(code, { at: when, by: p }); }
    else if (type === 'Journey Update' && by.id) { nCalls.journey++; calls.push({ lead_id: own.id, person_id: by.id, at: when, job: by.job === 'member' ? 'delight' : by.job, kind: 'journey', result: null, note: text, next_on: day(k.get('Next follow-up date set')), key: null }); }
    else { nCalls.event++; const [icon, tone] = WHAT[type] ?? ['pencil', 'purple']; events.push({ lead_id: own.id, at: when, icon, tone, what: `${type}${k.get('Entered by') ? `, by ${k.get('Entered by')}` : ''}`, detail: text }); if (type === 'Onboarding Approved') onboarded.set(code, when); }
  }
  let olds = 0; // leads that were called before the call log began: their words and their status become one line in the story
  for (const [code, { x, s }] of live) {
    const l = leads.get(code)!, remark = x.get('Latest remark (type here after each call)'), said = [...(notes.get(code) ?? []), s.known ? '' : letters(x.get('Status'))], words = [s.known ? '' : x.get('Status'), said.some((y) => y.includes(letters(remark))) ? '' : remark].filter(Boolean).join(' || '), called = (worked.get(code) ?? 0) > 0, fresh = !s.result; if (!l.owner_id || !(words || (!called && !fresh))) continue;
    const first = calls.filter((c) => c.lead_id === l.id).map((c) => c.at).sort()[0], own = time(x.get('First update done on')) ?? time(x.get('Last call / interaction')) ?? time(x.get('Date received / added'))!, when = first && own >= first ? at(Date.parse(first) - 60_000) : own;
    olds++; calls.push({ lead_id: l.id, person_id: l.owner_id, at: when < l.registered_at ? l.registered_at : when, job: 'member', kind: 'old', result: called || fresh ? null : s.result, note: words, next_on: null, key: null });
  }
  for (const [x, code] of place) { // every "no", also the second and third one
    const l = leads.get(code)!, when = time(x.get('Rejected on')) ?? now, reason = x.get('Reason for rejection'), told = (l.status === 'joined' && /^(duplicate of|merged into)/i.test(reason)) || calls.some((c) => c.lead_id === l.id && c.result && ['reject', 'wrong', 'not_interested'].includes(c.result) && Math.abs(Date.parse(c.at) - Date.parse(when)) < 180_000);
    if (!told) events.push({ lead_id: l.id, at: when, icon: 'ban', tone: 'red', what: `${/^sheet$/i.test(x.get('Rejected by')) ? 'Somebody' : x.get('Rejected by') || 'Somebody'} said no to ${l.name}`, detail: reason });
  }
  for (const [code] of live) { const l = leads.get(code)!; if (l.status !== 'rejected') continue; const n = saidNo.get(code), x = live.get(code)!.x; Object.assign(l, { reject_why: live.get(code)!.s.result, reject_note: x.get('Latest remark (type here after each call)'), rejected_by: n?.by ?? l.owner_id, rejected_at: n?.at ?? time(x.get('Last call / interaction')) ?? l.registered_at }); }
  for (const g of GIVEN) { const l = leads.get(g.get('Lead ID')), when = time(g.get('Logged at')); if (!l || !when) continue; if (g.get('Role') === 'CRM') l.added_at = when; else if (g.get('Role') === 'Calling' && person(g.get('To')) === l.owner_id) { l.given_at = when; events.push({ lead_id: l.id, at: when, icon: 'user-check', tone: 'purple', what: `Given to ${g.get('To')}`, detail: g.get('How') }); } }

  // ---- FundRaiseo: what the platform told us about each person
  const emailLead = new Map<string, Lead>(); for (const l of leads.values()) if (l.email && l.status !== 'joined') emailLead.set(l.email, l); for (const k of known) if (k.kind === 'email' && !emailLead.has(k.value)) emailLead.set(k.value, [...leads.values()].find((l) => l.id === k.lead_id)!);
  const link = (s: string) => (/^https?:\/\//i.test(s) ? s : ''), money = (s: string) => { const m = /^(\d+) ([A-Z]{3})$/.exec(s); return m ? `${m[2]} ${Number(m[1]).toLocaleString(m[2] === 'INR' ? 'en-IN' : 'en-US')}` : /not set/i.test(s) ? '' : s; };
  const facts = (x: Boxes): Row => ({ platform_ref: x.get('Platform ID'), profile: whole(x.get('Profile completion %')), readiness: whole(x.get('Readiness score')), checks: { questions: !!x.get('Profile review') && x.get('Profile review') !== 'not_submitted', steps: { all: whole(x.get('Milestones'), 999), done: whole(x.get('Milestones done'), 999), late: whole(x.get('Milestones overdue'), 999) } }, phases: [], late_steps: [], papers: [], last_active_at: time(x.get('Last active (IST)')), nda_at: /^y/i.test(x.get('NDA signed')) ? time(x.get('NDA signed on (IST)')) : null, level: x.get('Level').replace(/_/g, ' '), raising_when: x.get('Fundraising timeline').replace(/_/g, ' '), review: x.get('Profile review').replace(/_/g, ' '), sfq: x.get('SFQ score') ? whole(x.get('SFQ score')) : null, fit: x.get('Fit score') ? whole(x.get('Fit score')) : null });
  // ---- "do we know this person?": what the Admin decided in the old app, and what still waits. An account that waits for the Admin is not joined with anybody yet
  const agreed = (l: Lead, acc: Boxes) => { const x = live.get(l.code)?.x, e = cleanEmail(acc.get('Email')); return !!x && /^merged$/i.test(x.get('Platform match status')) && [x.get('Email'), x.get('Matched platform email'), ...x.get('Additional emails').split(/[,;\s]+/)].some((y) => cleanEmail(y) === e); }; // the Admin said yes to this account already
  type Question = { key: string; code: string; status: 'waiting' | 'ignored' | 'joined'; at: string; by: number | null; done: string | null }; const questions: Question[] = [], accountClean = new Map<string, Row>();
  const account = (x: Boxes) => { const f = facts(x), key = `${x.get('Platform ID')}:${x.get('Last synced (IST)')}`; accountClean.set(key, { ...tidy({ name: x.get('Name'), email: x.get('Email'), phone: x.get('Phone'), company: x.get('Company'), website: x.get('Website') }), raising: money(x.get('Fundraising ask')), source: 'platform', registeredAt: time(x.get('Registered (IST)')), platform: { ref: f.platform_ref, profile: f.profile, readiness: f.readiness, lastActive: f.last_active_at, nda: f.nda_at, questions: f.checks.questions, phases: [], late: [], papers: [] } }); return key; };
  for (const x of HELD) {
    const code = x.get('Matches (Lead ID)').match(CODE)?.[0] ?? '', l = main(code), st = x.get('Status'), base = { code, status: /^held$/i.test(st) ? 'waiting' as const : /^ignored$/i.test(st) ? 'ignored' as const : 'joined' as const, at: time(x.get('Held on')) ?? now, by: person(x.get('Decided by')), done: time(x.get('Decided on')) }; if (!l) { see('A question about somebody who is gone', code); continue; }
    if (/platform/i.test(x.get('Source'))) { const acc = accounts.get(cleanEmail(x.get('Source ID').replace(/^ADM:/i, ''))); if (acc && base.status !== 'joined' && !agreed(l, acc)) questions.push({ key: account(acc), ...base }); continue; }
    const ref = refOf(x.get('Source ID')); if (!formByRef.has(ref)) { let j: Row = {}; try { j = JSON.parse(x.get('Fields (JSON)')); } catch { /* only the line itself */ } const f: Form = { source: /linkedin/i.test(x.get('Source')) ? 'linkedin' : 'meta', ref, from: '', row: j, when: base.at, clean: tidy({ name: x.get('Name'), email: x.get('Email'), phone: x.get('Phone'), company: x.get('Company'), source: /linkedin/i.test(x.get('Source')) ? 'linkedin' : 'facebook' }) }; forms.push(f); formByRef.set(ref, f); }
    questions.push({ key: ref, ...base });
  }
  for (const [code, { x }] of live) if (/^pending$/i.test(x.get('Platform match status'))) { const acc = accounts.get(cleanEmail(x.get('Matched platform email'))); if (!acc) { see('A Platform Match without the account', code); continue; } const key = account(acc); if (!questions.some((y) => y.key === key)) questions.push({ key, code, status: 'waiting', at: time(x.get('Platform match flagged on')) ?? now, by: null, done: null }); }
  const clients = new Map<number, Row>(), blank: Row = { platform_ref: null, onboarded_at: null, checks: {}, missing: [], profile: 0, readiness: 0, phases: [], late_steps: [], last_active_at: null, nda_at: null, papers: [], level: '', raising_when: '', review: '', sfq: null, fit: null, closed_how: '', next_says: '', next_on: null }; let noLead = 0;
  const open = new Set(questions.filter((x) => accountClean.has(x.key)).map((x) => x.key.split(':')[0]));
  for (const x of P) { const l = emailLead.get(cleanEmail(x.get('Email'))); if (open.has(x.get('Platform ID'))) { if (l) l.on_platform = false; continue; } if (!l) { noLead++; see('A FundRaiseo account without a lead in the Sheet', `Platform Sync Data, line ${x.line}`); continue; } if (clients.has(l.id)) { also(l, 'platform', x.get('Platform ID')); continue; } clients.set(l.id, { ...blank, lead_id: l.id, ...facts(x) }); l.on_platform = true; if (!l.website) l.website = link(x.get('Website')); if (!l.raising) l.raising = money(x.get('Fundraising ask')); if (!l.company) l.company = x.get('Company'); if (!l.phone && cleanPhone(x.get('Phone')) && ![...leads.values()].some((o) => o.phone === cleanPhone(x.get('Phone')))) l.phone = cleanPhone(x.get('Phone')); }
  for (const [code, { x }] of live) { const l = leads.get(code)!; if (l.status !== 'client') continue; const c = clients.get(l.id) ?? { ...blank, lead_id: l.id }; Object.assign(c, { onboarded_at: onboarded.get(code) ?? time(x.get('Admin verified date')) ?? l.registered_at, next_on: day(x.get('Journey next follow-up')), next_says: x.get('Journey status') }); clients.set(l.id, c); }
  for (const [code] of live) { const l = leads.get(code)!; if (l.on_platform && !clients.get(l.id)?.platform_ref && !questions.some((x) => main(x.code) === l)) see('The Sheet says "on platform", but no account has this email', code); }

  // ---- letters
  const stop = new Map<string, string>(), back = new Set<string>(), mails: Row[] = [];
  for (const x of E) { const l = leads.get(x.get('Lead ID')) ?? main(x.get('Lead ID')), sent = time(x.get('Sent At')), st = x.get('Status'); if (!l || !sent) { gone('mail', x.get('Lead ID')); continue; } const to = cleanEmail(x.get('To')), last = time(x.get('Last Event At')) ?? sent;
    mails.push({ to_email: to, kind: x.get('Type'), subject: x.get('Subject'), letter: {}, status: 'sent', created_at: sent, sent_at: sent, lead_id: l.id, by_person: person(x.get('Sent By')), news: false, opened_at: time(x.get('First Opened At')), clicked_at: time(x.get('First Clicked At')), back_at: /bounce/i.test(st) ? last : null, message_id: x.get('Brevo Message ID') || null, tries: 1, error: /bounce/i.test(st) ? x.get('Detail').slice(0, 300) : '' });
    if (/unsubscribed/i.test(st)) stop.set(to, last); if (/^bounced$/i.test(st)) back.add(to); }
  mails.sort((a, b) => a.created_at.localeCompare(b.created_at)); const consents: Row[] = [];
  for (const l of leads.values()) if (l.email) { if (back.has(l.email)) l.bad_email = true; if (stop.has(l.email)) { l.news_ok = false; consents.push({ lead_id: l.id, what: 'email', yes: false, said_in: 'the stop link in a letter', at: stop.get(l.email) }); } }

  // ================ write it down. First the older reading goes away
  await q("delete from messages where about is null or about !~ '^(request|phone|lock|unlock):'");
  for (const t of ['also_known', 'twins', 'intake', 'roadshows_done', 'meetings', 'investor_changes', 'investors', 'helpers', 'news', 'clients', 'calls', 'events', 'sheet_copy', 'sheet_wait', 'to_platform', 'forgotten', 'forgotten_accounts', 'owners', 'consents', 'old_sheet']) await q(`delete from ${t}`);
  await q("delete from mails where lead_id is not null or letter = '{}'"); await q('update leads set joined_into = null where joined_into is not null'); await q('delete from leads'); await q('delete from code_last');
  const list = [...leads.values()], first = list.filter((l) => l.status !== 'joined'); await put(q, 'leads', LEAD, first); await put(q, 'leads', LEAD, list.filter((l) => l.status === 'joined'));
  for (const [c, to] of extra) await q('insert into lead_codes (code, lead_id) values ($1,$2)', [c, leads.get(top(to))!.id]);
  await put(q, 'calls', ['lead_id', 'person_id', 'at', 'job', 'kind', 'result', 'note', 'next_on', 'key'], calls.sort((a, b) => a.at.localeCompare(b.at))); await put(q, 'events', ['lead_id', 'at', 'icon', 'tone', 'what', 'detail'], events.sort((a, b) => a.at.localeCompare(b.at)));
  await put(q, 'clients', ['lead_id', ...Object.keys(blank)], [...clients.values()]); await put(q, 'also_known', ['lead_id', 'twin_id', 'kind', 'value', 'at'], known); await put(q, 'consents', ['lead_id', 'what', 'yes', 'said_in', 'at'], consents);
  await put(q, 'mails', ['to_email', 'kind', 'subject', 'letter', 'status', 'created_at', 'sent_at', 'lead_id', 'by_person', 'news', 'opened_at', 'clicked_at', 'back_at', 'message_id', 'tries', 'error'], mails);
  for (const id of new Set(calls.map((c) => list.find((l) => l.id === c.lead_id)!).map((l) => l.joined_into ?? l.id))) await recount(q, id);
  for (const [code, { s }] of live) if (s.known && s.result) await q('update leads set last_result = $2 where code = $1 and last_result is distinct from $2', [code, s.result]); // the status in the Sheet is the last word

  // ---- the forms and the questions
  const asked = new Map(questions.map((x) => [x.key, x])), phoneLead = new Map<string, Lead>(); for (const l of leads.values()) if (l.phone) phoneLead.set(l.phone, l); for (const k of known) if (k.kind === 'phone' && !phoneLead.has(k.value)) phoneLead.set(k.value, list.find((l) => l.id === k.lead_id)!);
  const intake = forms.map((f) => {
    const x = asked.get(f.ref), l = x ? main(x.code)! : leadOfForm.get(f.ref) ?? emailLead.get(f.clean.email ?? '') ?? phoneLead.get(f.clean.phone ?? ''), test = /<test lead|^test@/i.test(JSON.stringify(f.row)), status = x ? { waiting: 'held', ignored: 'ignored', joined: 'noted' }[x.status] : l ? (leadOfForm.has(f.ref) ? 'added' : 'noted') : 'ignored';
    if (!l && !test) see('A form without a lead in the Sheet', `${f.source === 'linkedin' ? 'LinkedIn' : 'Meta'} ${f.ref}`);
    return { source: f.source, ref: f.ref, raw: f.row, clean: f.clean, got_at: f.when ?? r.readAt, status, lead_id: l ? main(l.code)!.id : null, why: x ? 'Same phone or email' : l ? (leadOfForm.has(f.ref) ? '' : 'We know this person') : test ? 'A test' : 'Not in the list of the old Sheet' };
  });
  await put(q, 'intake', ['source', 'ref', 'raw', 'clean', 'got_at', 'status', 'lead_id', 'why'], [...intake, ...questions.filter((x) => accountClean.has(x.key)).map((x) => ({ source: 'platform', ref: x.key, raw: { id: x.key.split(':')[0] }, clean: accountClean.get(x.key)!, got_at: x.at, status: x.status === 'waiting' ? 'held' : 'ignored', lead_id: main(x.code)!.id, why: '' }))].sort((a, b) => String(a.got_at).localeCompare(String(b.got_at))));
  const intakeId = new Map((await q('select id, ref from intake')).map((x) => [x.ref as string, x.id as number]));
  for (const x of questions) {
    const l = main(x.code)!, clean = accountClean.get(x.key) ?? formByRef.get(x.key)!.clean, reason = (await whoIsIt(q, clean)).find((y) => y.id === l.id)?.why ?? 'The old app found this one', [t] = await q('insert into twins (kind, intake_id, lead_a, why, status, created_at, decided_at, decided_by) values (\'door\',$1,$2,$3,$4,$5,$6,$7) returning id', [intakeId.get(x.key), l.id, reason, x.status, x.at, x.done, x.by]), match = accountClean.has(x.key);
    if (x.status === 'waiting') await tell(h, q, { to: 'admins', icon: match ? 'rocket' : 'copy', tone: 'amber', byItself: true, title: `${match ? 'Platform Match:' : 'Twice?'} ${clean.name}`, body: `${reason} as ${l.name}`, action: 'Look', page: match ? 'duplicates/platform' : 'duplicates', about: `twin:${t!.id}` });
  }
  for (const x of NOT) { const a = main(x.get('Lead ID A')), b = main(x.get('Lead ID B')); if (a && b && a !== b) await q("insert into twins (kind, lead_a, lead_b, why, status, created_at, decided_at, decided_by) values ('list',$1,$2,'The old app asked','different',$3,$3,$4) on conflict do nothing", [Math.min(a.id, b.id), Math.max(a.id, b.id), time(x.get('Marked on')) ?? now, person(x.get('Marked by'))]); }
  for (const l of first.filter((l) => l.status === 'review')) await tell(h, q, { to: 'admins', icon: 'list-checks', tone: 'amber', byItself: true, title: `${l.name} wants to join`, body: `${l.company ? l.company + ', ' : ''}from ${live.get(l.code)!.x.get('Assigned to')}`, action: 'Check', page: `check/${l.id}`, about: `check:${l.id}` });
  for (const x of FB) { const p = person(x.get('Submitted by')), words = [x.get('Title'), x.get('Details')].filter(Boolean).join(': '), st = x.get('Status'); if (p && !(await q('select 1 from feedback where person_id = $1 and words = $2', [p, words])).length) await q('insert into feedback (person_id, words, status, answer, at, changed_at) values ($1,$2,$3,$4,$5,$6)', [p, words, /done|closed|fixed|live/i.test(st) ? 'done' : /progress|planned/i.test(st) ? 'doing' : /review/i.test(st) ? 'looking' : 'new', x.get('Admin reply'), time(x.get('Submitted on')) ?? now, time(x.get('Updated on'))]); }

  // ---- every line of every tab, as it was. Not the four boxes about passwords in "App Users"
  const old: Row[] = []; for (const [book, tabs] of Object.entries(r.books)) for (const [name, rows] of Object.entries(tabs)) { const i = rows[0]?.findIndex((c) => c === 'Lead ID') ?? -1; for (const [line, ...cells] of rows) { const safe = name === 'App Users' ? cells.map((c, n) => ([7, 8, 16, 17].includes(n) ? '' : c)) : cells, code = i > 0 ? String(safe[i - 1] ?? '').match(CODE)?.[0] ?? null : null; old.push({ book, tab: name, line, code, cells: safe }); } }
  await put(q, 'old_sheet', ['book', 'tab', 'line', 'code', 'cells'], old);
  // the highest number of each day and place, also of Lead IDs that are gone: no Lead ID is ever given a second time
  const last = new Map<string, number>(); for (const c of JSON.stringify(r.books).match(CODE) ?? []) { const m = /^(\d{8})([A-Z]+)(\d+)$/.exec(c)!, k = `${m[1]} ${m[2]}`; last.set(k, Math.max(last.get(k) ?? 0, Number(m[3]))); }
  for (const [k, n] of last) await q('insert into code_last as c (day, kind, last) values ($1,$2,$3) on conflict (day, kind) do update set last = greatest(c.last, excluded.last)', [...k.split(' '), n]);

  // ---- count everything again, from the database, and compare with the Sheet
  const n = async (sql: string, p: unknown[] = []) => (await q(`select count(*)::int as n from ${sql}`, p))[0]!.n as number, count = (what: string, sheet: number, here: number, words?: string, gone = 0) => counts.push({ what, sheet, here, ...(words ? { note: words } : {}), ...(gone ? { gone } : {}) }), codes = [...live.keys()], stat = (x: string) => [...live.values()].filter((v) => v.s.status === x).length;
  count('Leads in the tab "Leads"', L.length, await n("leads where code = any($1) and status <> 'joined'", [codes]));
  for (const [s, words] of [['open', 'Open: to call'], ['review', 'Waiting for the Admin'], ['client', 'Onboarded'], ['rejected', 'Not interested or wrong number']] as const) count(`– ${words}`, stat(s), await n('leads where code = any($1) and status = $2', [codes, s]));
  for (const p of [...new Set(L.map((x) => x.get('Assigned to')).filter(Boolean))].sort()) count(`– with ${p}`, L.filter((x) => x.get('Assigned to') === p).length, await n('leads l join people p on p.id = l.owner_id where l.code = any($1) and p.id = $2', [codes, person(p)]));
  count('Not called yet', [...live.values()].filter((v) => /^new$/i.test(v.x.get('Status'))).length, await n("leads where code = any($1) and status = 'open' and calls = 0", [codes]));
  count('Lead IDs in the tab "Rejected Leads"', byCode.size, await n('leads where code = any($1)', [[...byCode.keys()]]), `${R.length} lines, ${new Set([...byCode.keys()].map((c) => top(c))).size} people`);
  count('All Lead IDs, also the joined ones', new Set([...codes, ...byCode.keys(), ...L.flatMap((x) => x.get('Merged lead IDs').match(CODE) ?? [])]).size, await n('lead_codes'));
  count('Calls in the call log', K.filter((x) => x.get('Entry type') === 'Call').length, await n("calls where kind = 'call'"), olds ? `and ${olds} notes from before the call log began` : '', lost.call);
  count('Updates and other lines of the call log', K.filter((x) => x.get('Entry type') !== 'Call').length, await n("calls where kind = 'journey'") + await n('events where what ~ $1', [`^(${Object.keys(WHAT).join('|')})(, by .*)?$`]), '', lost.other);
  count('Letters', E.length, await n("mails where lead_id is not null and letter = '{}'"), '', lost.mail); count('LinkedIn forms', LI.length, await n("intake where source = 'linkedin'")); count('Facebook and Instagram forms', ME.length, await n("intake where source = 'meta'"));
  const linked = await n('clients where platform_ref is not null') + await n("also_known where kind = 'platform'"), wait = await n("intake where source = 'platform'"); count('FundRaiseo accounts', P.length, linked + wait + noLead, `${linked} with a person here, ${wait} are a question for the Admin, ${noLead} have no lead`);
  count('Every line of every tab, kept as it was', Object.values(r.books).flatMap((t) => Object.values(t)).reduce((a, t) => a + t.length, 0), await n('old_sheet'));
  let wrong = 0; const rows = new Map((await q('select l.*, o.id as o from leads l left join people o on o.id = l.owner_id where l.code = any($1)', [codes])).map((l) => [l.code, l]));
  for (const x of L) { const l = rows.get(x.get('Lead ID')); if (!l || (x.get('Name') && l.name !== x.get('Name')) || (cleanEmail(x.get('Email')) || null) !== l.email || (cleanPhone(x.get('Phone')) && l.phone !== cleanPhone(x.get('Phone'))) || l.o !== person(x.get('Assigned to')) || l.status !== statusOf(x.get('Status')).status) { wrong++; see('Not the same as in the Sheet', x.get('Lead ID')); } }
  count('Name, email, phone, member and status, compared lead by lead', L.length, L.length - wrong);
  const bad = counts.filter((c) => c.sheet !== c.here + (c.gone ?? 0)); if (bad.length) throw new Different(`These numbers do not fit, so nothing was changed: ${bad.map((c) => `${c.what}: ${c.sheet} in the Sheet, ${c.here} here`).join('; ')}. ${look.get('Not the same as in the Sheet')?.slice(0, 5).join(', ') ?? ''}`);
  const out = { counts, look: [...look].map(([what, codes]) => ({ what, codes: [...new Set(codes)] })) };
  await q('insert into readings (read_at, in_at, counts) values ($1,$2,$3)', [r.readAt, now, JSON.stringify(out)]); await note(h, q, null, { name: 'The app' }, `Read the Google Sheet into the CRM: ${L.length} leads, ${nCalls.call} calls`, false, 'change');
  return out;
}
/** LinkedIn writes one answer as "uuid-6" in one place and "uuid" in another. The uuid is what counts. */
export const liRef = (id: string) => /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(id)?.[0].toLowerCase() ?? id;
