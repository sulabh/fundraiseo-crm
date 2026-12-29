// Things many pages share: loading data, words, dates, lists, pop-ups, small forms.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { COLOUR_NAME, COLOUR_TONE, due, RESULT_TONE, waited, type Colour, type Result } from '../../shared/calls.ts';
import { addDays, dayName, daysFrom, indiaDay, indiaTime, lc } from '../../shared/days.ts';
import { ask, go, Oops, useWork } from './lib.ts';
import { Bad, Btn, Face, Icon, Pill, PopUp } from './parts.tsx';

export type Line = { id: number; code: string; name: string; company: string; status: string; source: string; phone: string | null; sector: string; colour: Colour; lastResult: Result | null; lastAt: string | null; nextOn: string | null; since: string; backNote: string; ownerId: number | null; owner: string | null; says: string; workedToday: boolean; important: string; onPlatform: boolean; isHot?: boolean; hotBy?: string[] };
export type Words = Record<'results' | 'sources' | 'stages' | 'sectors' | 'important', { code: string; name: string; fixed: boolean }[]> & { steps: { result: string; says: string; wait: string }[]; waits: { quietLead: number; quietClient: number; tellAdminHours: number } };

let words: Words | null = null; const waiting = new Set<() => void>();
export async function loadWords() { words = await ask<Words>('/api/words'); waiting.forEach((f) => f()); }
export function useWords() {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick((x) => x + 1); waiting.add(f); return () => { waiting.delete(f); }; }, []);
  const say = (kind: 'results' | 'sources' | 'important', code: string | null) => words?.[kind].find((w) => w.code === code)?.name ?? code ?? '';
  return { words, say };
}
/** Loads a page's data, and again whenever something changed. Silent auto-refresh keeps the old data visible so nothing jumps. */
export function useData<T>(url: string | null, body?: unknown) {
  const [data, set] = useState<T | null>(null), [bad, setBad] = useState<Oops | null>(null), key = JSON.stringify(body), n = useRef(0);
  const load = useCallback(async () => {
    if (!url) return; const mine = ++n.current;
    try { const d = await ask<T>(url, body); if (mine === n.current) { set(d); setBad(null); } } catch (e) { if (mine === n.current) setBad(e as Oops); }
  }, [url, key]);
  useEffect(() => {
    set(null); void load();
    const f = () => { void load(); };
    const soft = () => { const el = document.activeElement; if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return; void load(); };
    window.addEventListener('changed', f); window.addEventListener('auto-refresh', soft);
    return () => { window.removeEventListener('changed', f); window.removeEventListener('auto-refresh', soft); };
  }, [load]);
  return { data, bad, load };
}
export const changed = () => { window.dispatchEvent(new Event('changed')); window.dispatchEvent(new Event('reload-me')); };
export const toast = (text: string) => window.dispatchEvent(new CustomEvent('toast', { detail: text }));
export const Wait = ({ bad }: { bad?: Oops | null }) => (bad ? <Bad e={bad} /> : <div className="wait">One moment…</div>);
export const nowDay = () => indiaDay(Date.now());
export const when = (t: string | null, time = true) => (t ? dayName(indiaDay(new Date(t).getTime()), nowDay()) + (time ? ' ' + indiaTime(t) : '') : '-');
export const dayText = (d: string | null) => (d ? dayName(d, nowDay()) : 'Not set');
export const rupees = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');

export const Colour1 = ({ c }: { c: Colour }) => <Pill tone={COLOUR_TONE[c]}>{COLOUR_NAME[c]}</Pill>;
export function ResultPill({ r }: { r: string | null }) { const { say } = useWords(); return r ? <Pill tone={RESULT_TONE[r as Result] ?? 'N'}>{say('results', r)}</Pill> : <span className="mut">No call yet</span>; }
/** The words on the right side of a line: due today, waiting 3 days, 9 days quiet... */
export function lineWhen(l: Line) {
  const t = nowDay(), d = due(l.nextOn, t);
  if (d === 'today') return 'Due today'; if (d === 'late') return `Late, ${lc(dayName(l.nextOn!, t))}`;
  if (l.colour === 'new') return waited(indiaDay(new Date(l.since).getTime()), t);
  const n = daysFrom(indiaDay(new Date(l.lastAt!).getTime()), t); return n === 0 ? 'Called today' : l.colour === 'quiet' ? `${n} days quiet` : n === 1 ? 'Yesterday' : `${n} days ago`;
}
export const LeadLine = ({ l, to = 'lead', extra }: { l: Line; to?: string; extra?: ReactNode }) => (
  <a className="li" href={`/${to}/${l.id}`} onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); go(`/${to}/${l.id}`); }}><Face name={l.name} s={36} />
    <span className="grow"><span className="li-top"><b>{l.name}</b><Code c={l.code} /><span className="mut">{l.company}</span><Colour1 c={l.colour} />{l.backNote ? <Pill tone="A">Sent back</Pill> : null}{l.important === 'high' ? <Pill tone="P">Very important</Pill> : null}{extra}</span><small>{l.backNote || l.says}</small></span>
    <b className="li-when">{lineWhen(l)}</b><Icon n="chevron-right" s={17} /></a>);
export function Backlog({ title, n, unit, list, pick, on }: { title: string; n: number; unit: string; list: { colour: Colour }[] | Record<Colour, number>; pick?: (c: Colour | null) => void; on?: Colour | null }) {
  const count = (c: Colour) => (Array.isArray(list) ? list.filter((l) => l.colour === c).length : list[c] ?? 0);
  return <div className="card backlog"><div><span className="k">{title}</span><b className="big">{n}</b><span className="mut">{unit}</span></div><div className="chips">{(['new', 'quiet', 'green', 'amber', 'red'] as const).map((c) => <button key={c} type="button" className={`chip ${c}${on === c ? ' on' : ''}`} aria-pressed={on === c} disabled={!pick} onClick={() => pick?.(on === c ? null : c)}>{c === 'quiet' ? 'Quiet 7+ days' : COLOUR_NAME[c]}<b>{count(c)}</b></button>)}</div></div>;
}
export const Tabs = ({ list, on, set }: { list: [string, string][]; on: string; set: (t: string) => void }) => <div className="tabs" role="tablist">{list.map(([t, w]) => <button key={t} type="button" role="tab" aria-selected={t === on} className={t === on ? 'on' : ''} onClick={() => set(t)}>{w}</button>)}</div>;
export const Stat = ({ k, n, s, tone = '', to, onClick }: { k: string; n: ReactNode; s?: string; tone?: string; to?: string; onClick?: () => void }) => {
  const inner = <><span className="k">{k}</span><b>{n}</b>{s ? <small>{s}</small> : null}</>;
  if (to || onClick) return <button type="button" className={'card stat can ' + tone} onClick={onClick ?? (() => go(to!))}>{inner}</button>;
  return <div className={'card stat ' + tone}>{inner}</div>;
};
export const Empty = ({ icon, title, children }: { icon: string; title: string; children?: ReactNode }) => <div className="card soon"><Icon n={icon} s={38} w={1.5} c="purple" /><h2>{title}</h2>{children ? <p>{children}</p> : null}</div>;
export function Table({ head, rows, press }: { head: ReactNode[]; rows: { key: string | number; cells: ReactNode[]; to?: string }[]; press?: (key: string | number) => void }) {
  return <div className="card list scroll auto"><table><thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead><tbody>{rows.map((r) => <tr key={r.key} className={r.to || press ? 'can' : ''} onClick={(e) => { if ((e.target as HTMLElement).closest('button,a,select,input')) return; if (r.to) go(r.to); else press?.(r.key); }}>{r.cells.map((c, i) => <td key={i} data-h={typeof head[i] === 'string' ? (head[i] as string) : undefined} className={typeof c === 'string' && c.length > 34 ? 'wrap' : ''}>{(i === 0 || i === 1) && r.to && typeof c !== 'string' && !(typeof head[i] === 'string' && /action|status|why|last|next|who|phase|colour/i.test(head[i] as string)) ? <a className="row-link" href={r.to} onClick={(e) => { e.preventDefault(); go(r.to!); }}>{c}</a> : c}</td>)}</tr>)}</tbody></table></div>;
}
export const Who = ({ name, sub, face = true }: { name: string; sub?: string; face?: boolean }) => <span className="who-link">{face ? <Face name={name} s={28} /> : null}<span><b>{name}</b>{sub ? <small>{sub}</small> : null}</span></span>;
export function Select({ label, value, set, list, all }: { label: string; value: string; set: (v: string) => void; list: { code: string; name: string }[]; all?: string }) {
  return <label className={'select' + (value ? ' on' : '')}><span className="hide">{label}</span><select value={value} onChange={(e) => set(e.target.value)}>{all !== undefined ? <option value="">{all}</option> : null}{list.map((o) => <option key={o.code} value={o.code}>{o.name}</option>)}</select></label>;
}
export function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="box"><span className="lab">{label}</span><span className="inp">{children}</span></label>; }
export function DayPick({ label, value, set, quick = true }: { label: string; value: string; set: (d: string) => void; quick?: boolean }) {
  const t = nowDay();
  return <div className="box"><span className="lab">{label}</span><div className="inp"><input type="date" aria-label={label} value={value} min={t} max={addDays(t, 366)} onChange={(e) => set(e.target.value)} /></div>
    {quick ? <div className="quick">{([['Today', 0], ['Tomorrow', 1], ['In 2 days', 2], ['In 3 days', 3], ['Next week', 7], ['In 2 weeks', 14], ['In 1 month', 30]] as const).map(([w, n]) => <button key={w} type="button" className={value === addDays(t, n) ? 'on' : ''} onClick={() => set(value === addDays(t, n) ? '' : addDays(t, n))}>{w}</button>)}</div> : null}</div>;
}
export function Sure({ title, text, yes, tone = 'red', close, work, icon = 'circle-x' }: { title: string; text: ReactNode; yes: string; tone?: 'red' | 'main' | 'green'; close: () => void; work: () => Promise<unknown>; icon?: string }) {
  const { busy, bad, run } = useWork();
  return <PopUp close={close} label={title}><div className="mid"><Icon n={icon} s={42} w={1.6} c={tone === 'red' ? 'red' : 'purple'} /><h2>{title}</h2><div className="sub">{text}</div><Bad e={bad} /><div className="row center"><Btn kind={tone} busy={busy} onClick={() => run(async () => { await work(); close(); })}>{yes}</Btn><Btn kind="white" onClick={close}>Go back</Btn></div></div></PopUp>;
}
/** The Lead ID: the number the team works with. */
export const Code = ({ c }: { c?: string | null }) => <span className="lead-id">{c ?? '-'}</span>;
