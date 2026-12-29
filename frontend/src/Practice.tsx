// Only in the practice app: people to try, their phone codes, and the letters we did not send.
import { useEffect, useState } from 'react';
import { jobsText, type Job } from '../../shared/jobs.ts';
import { ago, ask, go, useWork } from './lib.ts';
import { Bad, Btn, Face, Icon } from './parts.tsx';
import { changed } from './common.tsx';

type P = { people: { name: string; email: string; jobs: Job[]; password: string | null; code: string | null; newCode: string | null }[]; mails: { id: number; to: string; subject: string; at: string }[]; seconds: number };
const fill = (detail: object) => window.dispatchEvent(new CustomEvent('practice-fill', { detail }));

export function PracticeBar({ stage, restart }: { stage: string | null; restart: () => Promise<void> }) {
  const [open, setOpen] = useState(false), [d, setD] = useState<P | null>(null), [left, setLeft] = useState(30), [sure, setSure] = useState(false); const { busy, bad, run } = useWork();
  useEffect(() => {
    if (!open) return; let on = true, n = 0;
    const load = () => ask<P>('/api/practice').then((x) => { if (on) { setD(x); setLeft(x.seconds); } }, () => {});
    void load(); const t = setInterval(() => { setLeft((s) => { if (s <= 1) { void load(); return 30; } return s - 1; }); if (++n % 4 === 0) void load(); }, 1000);
    return () => { on = false; clearInterval(t); };
  }, [open]);
  return <>
    <div className="strip"><span><b>Practice app</b><span className="wide-only"> · invented people only, nothing is sent</span></span><button type="button" aria-expanded={open} onClick={() => setOpen(!open)}><Icon n="wrench" s={14} />{open ? 'Close the helper' : 'Practice helper'}</button></div>
    {open ? <aside className="helper scroll auto" aria-label="Practice helper">
      <div className="row"><h2 className="grow">Practice helper</h2><button type="button" className="round" aria-label="Close" onClick={() => setOpen(false)}><Icon n="x" s={16} /></button></div>
      <p className="mut">Only here on your computer. The real app does not have this.</p>
      <h3 className="sec">People to try <span className="count">new codes in {left} s</span></h3>
      {d ? null : <p className="mut">One moment…</p>}
      {d?.people.map((p) => <div key={p.email} className="try"><Face name={p.name} s={26} /><div className="grow"><b>{p.name}</b><small>{jobsText(p.jobs)}</small></div><div className="try-btns">
        {p.password === 'own' ? <small>own password</small> : p.password && stage === null ? <button type="button" onClick={() => { if (!['/sign-in', '/forgot'].includes(location.pathname)) go('/sign-in'); setTimeout(() => fill({ email: p.email, password: p.password })); }}>Fill in</button> : null}
        {p.code ? <button type="button" className="num" title="Put this code in the 6 boxes" onClick={() => fill({ code: p.code })}>{p.code.slice(0, 3)} {p.code.slice(3)}</button> : null}
        {p.newCode ? <button type="button" className="num new" title="Code of the new phone" onClick={() => fill({ code: p.newCode })}>new: {p.newCode.slice(0, 3)} {p.newCode.slice(3)}</button> : null}</div></div>)}
      <NewLead />
      <h3 className="sec">Letters (not sent)</h3>
      {d?.mails.length ? d.mails.map((m) => <button key={m.id} type="button" className="mail-row" onClick={() => { setOpen(false); go(`/practice-letter/${m.id}`); }}><Icon n="mail" s={17} /><span><b>{m.subject}</b><small>to {m.to} · {ago(m.at)}</small></span></button>) : <p className="mut">No letters yet.</p>}
      <h3 className="sec">Start over</h3><Bad e={bad} />
      {sure ? <div className="row"><Btn small kind="red" busy={busy} onClick={() => run(async () => { await ask('/api/practice/start-over', {}); setSure(false); setOpen(false); await restart(); })}>Yes, clean everything</Btn><Btn small kind="white" onClick={() => setSure(false)}>No</Btn></div> : <Btn small kind="white" onClick={() => setSure(true)}><Icon n="refresh-cw" s={14} />Start with a clean practice app</Btn>}
    </aside> : null}
  </>;
}

/** A pretend lead comes in through the real front door. */
function NewLead() {
  const { busy, bad, run } = useWork(), [said, setSaid] = useState('');
  const come = (source: string, again = false) => run(async () => { const r = await ask('/api/practice/lead', { source, again }); setSaid(`${r.name} came in.`); changed(); });
  return <><h3 className="sec">A new lead comes in</h3><div className="try-btns left">{([['linkedin', 'LinkedIn'], ['facebook', 'Facebook'], ['instagram', 'Instagram'], ['platform', 'Our platform']] as const).map(([s, w]) => <button key={s} type="button" disabled={busy} onClick={() => come(s)}>{w}</button>)}<button type="button" disabled={busy} onClick={() => come('facebook', true)}>Somebody we know</button><button type="button" disabled={busy} onClick={() => come('platform', true)}>Somebody we know, on our platform</button></div>{said ? <p className="mut">{said}</p> : null}<Bad e={bad} /></>;
}
type Mail = { to: string; subject: string; letter: { hello: string; lines: string[]; button?: { words: string; link: string }; foot?: string } };
/** Picture book page 3, picture 4: the letter, as the person gets it. */
export function Letter({ id }: { id: string }) {
  const [m, setM] = useState<Mail | null>(null), [bad, setBad] = useState(false);
  useEffect(() => { setM(null); ask<Mail>(`/api/practice/mail/${id}`).then(setM, () => setBad(true)); }, [id]);
  if (bad) return <main className="letter-page"><div className="card letter"><div className="letter-in"><h1>This letter is gone</h1><Btn onClick={() => go('/sign-in')}>Go to sign in</Btn></div></div></main>;
  if (!m) return <main className="letter-page"><span className="wait">One moment…</span></main>;
  const open = () => { const u = new URL(m.letter.button!.link); go(u.pathname + u.hash); };
  return <main className="letter-page"><article className="card letter"><header><Icon n="mail-open" s={21} c="purple" /><div><b>{m.subject}</b><small>From FundRaiseo · to {m.to}</small></div></header>
    <div className="letter-in"><img src="/logo.webp" alt="FundRaiseo" width="640" height="141" /><h1>{m.letter.hello}</h1><p>{m.letter.lines.map((l) => <span key={l}>{l}<br /></span>)}</p>
      {m.letter.button ? <Btn onClick={open}>{m.letter.button.words} <Icon n={m.letter.button.words.includes('door') ? 'door-open' : 'arrow-right'} s={16} /></Btn> : <Btn kind="white" onClick={() => go('/sign-in')}>Close the letter</Btn>}
      {m.letter.foot ? <small>{m.letter.foot}</small> : null}</div></article></main>;
}
