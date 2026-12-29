// Picture book page 15: the phone. The menu at the bottom, "put it on your phone", and today's list without internet.
import { useEffect, useState } from 'react';
import type { Job, View } from '../../shared/jobs.ts';
import { due } from '../../shared/calls.ts';
import { showPhone } from '../../shared/door.ts';
import { nowDay, Colour1, lineWhen, useWords, type Line } from './common.tsx';
import { ago, go, useWork } from './lib.ts';
import { Accent, Bad, Btn, Card, Face, Head, Icon, Pill, Say } from './parts.tsx';
import { CallBox } from './Leads.tsx';
import { buzzOff, buzzOn, buzzState, readToday, throwAway, waitingCalls, type Kept, type KeptLine } from './offline.ts';

export function useKept() { const [k, set] = useState<Kept[]>(waitingCalls); useEffect(() => { const f = () => set(waitingCalls()); window.addEventListener('kept', f); return () => window.removeEventListener('kept', f); }, []); return k; }
type Item = [id: string, name: string, icon: string];
export function Bottom({ jobs, view, spot, more }: { jobs: Job[]; view: View; spot: string; more: () => void }) {
  const m = jobs.includes('member'), d = jobs.includes('delight'), list: Item[] = view === 'admin' ? [['dashboard', 'Home', 'layout-dashboard'], ['leads', 'Leads', 'list'], ['clients', 'Clients', 'star'], ['roadshows', 'Roadshows', 'presentation']] : m && d ? [['today', 'Today', 'sun'], ['my-leads', 'Leads', 'list'], ['my-clients', 'Clients', 'star'], ['roadshow', 'Roadshow', 'presentation']] : d ? [['today', 'Today', 'sun'], ['my-clients', 'Clients', 'star'], ['roadshow', 'Roadshow', 'presentation'], ['investor-mis', 'MIS', 'table-2']] : [['today', 'Today', 'phone'], ['not-called', 'Not called', 'circle-dashed'], ['my-leads', 'Leads', 'list'], ['onboarded', 'Clients', 'star']];
  return <nav className="bottom" aria-label="Quick menu">{list.map(([id, n, i]) => <a key={id} href={'/' + id} className={spot === id ? 'on' : ''} aria-current={spot === id ? 'page' : undefined} onClick={(e) => { e.preventDefault(); go('/' + id); }}><Icon n={i} s={20} />{n}</a>)}<button type="button" onClick={more}><Icon n="menu" s={20} />More</button></nav>;
}

export function GetApp() {
  const [buzz, setBuzz] = useState<'on' | 'off' | 'no' | 'later' | null>(null), w = useWork(), apple = /iPhone|iPad/.test(navigator.userAgent), there = window.matchMedia('(display-mode: standalone)').matches; useEffect(() => { void buzzState().then(setBuzz, () => setBuzz('no')); }, []);
  return <><Head title="Put it on your phone" sub="Like any other app" /><div className="two"><Card><h2>{there ? 'It is on your phone' : 'Three steps'}</h2>{there ? <p className="mut">Good! You opened it from there.</p> : <ol className="three app-steps">{(apple ? ['Press Share, the square with the arrow', 'Press "Add to Home Screen"', 'Open it from there'] : ['Open this page on your phone, in Chrome or Safari', 'Press the menu (or Share), then "Add to Home Screen"', 'Open it from there']).map((t) => <li key={t}>{t}</li>)}</ol>}<Say tone="A" icon="smartphone">Do not skip this on an iPhone. It can only buzz after it.</Say></Card>
    <Card><h2>Buzz for urgent things</h2><p className="mut">At 10 in the morning: who to call today. And at once: a new lead, a meeting in 30 minutes, work that came back to you.</p><Bad e={w.bad} />{buzz === 'later' ? <Say tone="A" icon="clock">The buzz starts when the app is on its own server. The practice app sends nothing out.</Say> : buzz === 'no' ? <Say tone="A" icon="bell">This browser cannot buzz. {apple ? 'Put the app on your home screen first.' : ''}</Say> : buzz ? <Btn busy={w.busy} kind={buzz === 'on' ? 'white' : 'main'} onClick={() => w.run(async () => { await (buzz === 'on' ? buzzOff() : buzzOn()); setBuzz(await buzzState()); })}><Icon n="bell" s={15} />{buzz === 'on' ? 'Stop the buzz' : 'Yes, buzz me'}</Btn> : null}</Card></div>
    <Card><h2>What works without internet?</h2><ul className="ticks"><li className="ok"><Icon n="circle-check" s={15} />Today's list, and calling from it</li><li className="ok"><Icon n="circle-check" s={15} />Saving what happened. It goes out by itself later</li></ul><p className="mut">Only today's list is kept on the phone. Sign out, and it is gone. Downloads, sending to many, forgetting a person and rules are only on a computer.</p></Card></>;
}

/** Calls that wait for the internet, or that the server refused. */
export function KeptCalls({ id }: { id: number }) {
  const all = useKept().filter((k) => k.who === id); if (!all.length) return null; const bad = all.filter((k) => k.bad), wait = all.length - bad.length;
  return <>{wait ? <Say tone="A" icon="wifi-off">{wait} {wait === 1 ? 'call waits' : 'calls wait'} for the internet. {wait === 1 ? 'It sends' : 'They send'} by {wait === 1 ? 'itself' : 'themselves'}.</Say> : null}{bad.map((k) => <div key={k.form.key} className="card act back-note"><Icon n="circle-x" s={22} c="red" /><p><b>{k.lead.name}: not saved.</b> {k.bad} You wrote: "{k.form.note || 'no words'}"</p><Btn small kind="white" onClick={() => throwAway(k.form.key)}>Throw away</Btn></div>)}</>;
}

/** The whole app without internet: only today's list. */
export function Offline({ again }: { again: () => Promise<void> }) {
  const t = readToday(), kept = useKept(), { say } = useWords(), [call, setCall] = useState<KeptLine | null>(null), w = useWork(); useEffect(() => { const i = setInterval(() => void again(), 10_000), on = () => void again(); window.addEventListener('online', on); return () => { clearInterval(i); window.removeEventListener('online', on); }; }, [again]);
  if (!t) return <main className="wait full"><p>We cannot reach the app. {/^localhost/.test(location.host) ? 'Is it still running?' : 'Is there internet?'}</p><Btn busy={w.busy} onClick={() => w.run(again)}>Try again</Btn></main>;
  const done = new Set(kept.filter((k) => k.who === t.who).map((k) => k.lead.id)), left = t.list.filter((l) => !done.has(l.id));
  return <main className="work offline"><div className="ice" role="status"><Icon n="wifi-off" s={20} /><span className="grow"><b>No internet.</b> You can still work, {t.name}.</span><Btn small kind="white" busy={w.busy} onClick={() => w.run(again)}>Try again</Btn></div><header className="head"><div><h1><Accent t="Today's calls" /></h1><p>{left.length} left{done.size ? ` · ${done.size} saved here` : ''}</p></div></header>
    <div className="lines">{kept.filter((k) => k.who === t.who).map((k) => <div key={k.form.key} className="li done"><span className="face tickface"><Icon n="check" s={18} w={3} /></span><span className="grow"><b>{k.lead.name}</b><small>Saved here, waiting to send: {say('results', k.form.result)}</small></span><b className="li-when">{ago(k.form.at ?? null)}</b></div>)}
      {left.map((l) => <div key={l.id} className="li"><Face name={l.name} s={36} /><span className="grow"><span className="li-top"><b>{l.name}</b><Colour1 c={l.colour} />{due(l.nextOn, nowDay()) ? <Pill tone="R">{lineWhen(l as Line)}</Pill> : null}</span><small>{l.company} · {l.says}</small></span>{l.phone ? <a className="btn green small" href={`tel:${l.phone}`} aria-label={`Call ${l.name}, ${showPhone(l.phone)}`} onClick={() => setTimeout(() => setCall(l), 600)}><Icon n="phone" s={14} />Call</a> : null}<Btn small kind="white" onClick={() => setCall(l)}>What happened?</Btn></div>)}</div>
    <p className="mut under-list">It sends itself when the internet is back. Only today's list is kept here. Sign out, and it is gone.</p>{call ? <CallBox l={call} close={() => setCall(null)} /> : null}</main>;
}
