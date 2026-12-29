// Only for the real app on this computer: the first sign-in, the line at the bottom, door links on the screen, and what came from the Google Sheet.
import { useEffect, useState } from 'react';
import { lc } from '../../shared/days.ts';
import { ask, go, place, useWork } from './lib.ts';
import { Accent, Bad, Btn, Card, Face, Icon, Pill, PopUp, Say } from './parts.tsx';
import { Table, useData, Wait, when } from './common.tsx';

export const HereBar = ({ readAt }: { readAt: string | null }) => <div className="strip here"><span><b>Real leads, on this Mac only</b>{readAt ? <> · from the Google Sheet, {lc(when(readAt))}</> : ' · no reading of the Google Sheet yet'}<span className="wide-only"> · No letters go out. What you type here is for trying: the next reading takes its place.</span></span></div>;

/** The very first time: no letters go out from here, so an Admin picks the own name and makes a password. */
export function useFirst(on: boolean) { const [list, set] = useState<{ id: number; name: string }[]>([]); useEffect(() => { if (on) void ask('/api/first').then((r) => set(r.people), () => {}); }, [on]); return list; }
export function FirstTime({ list }: { list: { id: number; name: string }[] }) {
  const { busy, bad, run } = useWork();
  return <div><h1><Accent t="Who are you?" /></h1><p className="sub">The first time only: press your name, pick a password, and connect your phone.</p><Bad e={bad} />
    <div className="col first-list">{list.map((p) => <button key={p.id} type="button" className="card four-card" disabled={busy} onClick={() => run(async () => { location.assign((await ask('/api/first', { id: p.id })).link); })}><Face name={p.name} s={34} /><span><b>{p.name}</b><small>Admin</small></span><Icon n="chevron-right" /></button>)}</div>
    <p className="hint">Only an Admin can start. The others get their door link from the Admin later.</p></div>;
}

export function DoorLink({ id, name, close }: { id: number; name: string; close: () => void }) {
  const [d, set] = useState<{ link: string; hours: number } | null>(null), [copied, setCopied] = useState(false), { busy, bad, run } = useWork();
  return <PopUp close={close} label={`A door link for ${name}`} wide><h2><Accent t={`A door link for ${name}`} /></h2><p className="sub">No letters go out from this Mac. So the link is shown here. It works one time, and only on this Mac.</p><Bad e={bad} />
    {d ? <><div className="quote link-look">{d.link}</div><Say tone="A" icon="clock">It works for {d.hours < 1 ? '30 minutes' : `${d.hours} hours`}. Open it in another browser window, or sign out first.</Say><div className="row"><Btn onClick={() => { void navigator.clipboard.writeText(d.link).then(() => setCopied(true), () => {}); }}><Icon n="copy" s={15} />{copied ? 'Copied' : 'Copy the link'}</Btn><Btn kind="white" onClick={close}>Close</Btn></div></>
      : <div className="row"><Btn busy={busy} onClick={() => run(async () => set(await ask(`/api/people/${id}/link`, {})))}><Icon n="key-round" s={15} />Make the link</Btn><Btn kind="white" onClick={close}>Not now</Btn></div>}</PopUp>;
}
export const isHere = () => place.here;

export type Reading = { readAt: string; inAt: string; counts: { counts: { what: string; sheet: number; here: number; note?: string; gone?: number }[]; look: { what: string; codes: string[] }[] }; ids: Record<string, number> };
/** The count list: every number of the Google Sheet next to the number here. */
export function FromSheet({ r }: { r: Reading }) {
  const { counts, look } = r.counts;
  return <><Card c="from-sheet"><h2>From the Google Sheet</h2><p className="mut">Read {lc(when(r.readAt))}. The Google Sheet itself was only read, never changed.</p>
    <Table head={['What', <span className="r">In the Sheet</span>, <span className="r">Here</span>, '']} rows={counts.map((c) => ({ key: c.what, cells: [<span className={c.what.startsWith('– ') ? 'part' : ''}><b>{c.what.replace(/^– /, '')}</b>{c.note ? <small>{c.note}</small> : null}</span>, <span className="r">{c.sheet.toLocaleString('en-IN')}</span>, <span className="r">{c.here.toLocaleString('en-IN')}</span>, c.sheet === c.here ? <Pill tone="G">Same</Pill> : c.sheet === c.here + (c.gone ?? 0) ? <Pill tone="A">{c.gone} without a lead</Pill> : <Pill tone="R">Not the same</Pill>] }))} /></Card>
    {look.length ? <Card c="from-sheet"><h2>Please have a look</h2><p className="mut">Nothing is lost. These lines in the Sheet were not clear.</p><div className="lines">{look.map((x) => <div key={x.what} className="li"><Icon n="eye" s={20} c="gold" /><span className="grow"><b>{x.what}</b><small className="codes">{x.codes.map((c) => (r.ids[c] ? <a key={c} className="link" href={`/lead/${r.ids[c]}`} onClick={(e) => { e.preventDefault(); go(`/lead/${r.ids[c]}`); }}>{c}</a> : <span key={c}>{c}</span>))}</small></span></div>)}</div></Card> : null}</>;
}
/** One lead as it was in the old Google Sheet, box by box. */
export function OldLines({ id, name, close }: { id: number; name: string; close: () => void }) {
  const { data: d, bad } = useData<{ list: { tab: string; line: number; code: string; boxes: [string, string][] }[] }>(`/api/admin/old/${id}`);
  return <PopUp close={close} label={`${name} in the old Sheet`} wide><div className="row"><h2 className="grow"><Accent t={`${name} in the old Sheet`} /></h2><button type="button" className="round" aria-label="Close" onClick={close}><Icon n="x" s={16} /></button></div><p className="sub">Exactly as it was. Only the Admin sees this.</p>
    {d ? <div className="old-lines scroll auto">{d.list.length ? d.list.map((x) => <section key={x.tab + x.line}><h3 className="sec">{x.tab}, line {x.line}</h3><dl className="facts">{x.boxes.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>) : <p className="mut">This person was not in the old Sheet.</p>}</div> : <Wait bad={bad} />}</PopUp>;
}
