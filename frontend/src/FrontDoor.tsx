// Picture book pages 2 and 3: sign in, and ask to come in.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { checkPassword, DOOR, passwordOk } from '../../shared/door.ts';
import { ask, go, Oops, useFill, usePath, useWork } from './lib.ts';
import { Accent, Bad, Box, Btn, Icon, Pick, Say, SixBoxes } from './parts.tsx';
import { FirstTime, useFirst } from './Here.tsx';

export type Hello = { practice: boolean; build: string; stage: 'code' | 'phone' | 'pin' | 'set-pin' | 'in' | null; name: string | null; email: string | null; google?: boolean; here?: { readAt: string | null } };
type Go = { refresh: () => Promise<void>; hello: Hello };

const CARDS = [['inbox', 'Get leads', 'From LinkedIn, Meta and our platform.'], ['phone-call', 'Call them', 'The most important person is always on top.'], ['star', 'Look after them', 'Help every client grow with FundRaiseo.']] as const;
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let came = false, turn = 0; // the big entrance plays one time, not at every step

/** The card leans a little towards the mouse. Not on phones, and not for people who want less motion. */
function useTilt() {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const c = card.current;
    if (!c || calm() || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const move = (e: MouseEvent) => {
      const r = c.getBoundingClientRect(); if (!r.width || !r.height) return;
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      c.style.transform = `perspective(900px) rotateX(${(y * -8).toFixed(2)}deg) rotateY(${(x * 8).toFixed(2)}deg) translateY(-2px)`;
    };
    const rest = () => { c.style.transform = ''; };
    c.addEventListener('mousemove', move); c.addEventListener('mouseleave', rest);
    return () => { c.removeEventListener('mousemove', move); c.removeEventListener('mouseleave', rest); };
  }, []);
  return card;
}

export function Half({ big, small, busy, children }: { big?: ReactNode; small?: string; busy?: boolean; children: ReactNode }) {
  const [enter] = useState(() => !came), [on, setOn] = useState(turn), card = useTilt();
  const [night, setNight] = useState(() => document.documentElement.dataset.night === 'true' || localStorage.getItem('fr_night') === 'true');
  useEffect(() => { came = true; if (calm()) return; const t = setInterval(() => { turn = (turn + 1) % 3; setOn(turn); }, 3600); return () => clearInterval(t); }, []);
  const toggleNight = () => { const next = !night; setNight(next); document.documentElement.dataset.night = String(next); localStorage.setItem('fr_night', String(next)); };
  return (
    <>
      <button type="button" className="round tone door-tone" aria-label={night ? 'Light mode' : 'Dark mode'} title={night ? 'Light mode' : 'Dark mode'} onClick={toggleNight}><Icon n={night ? 'sun' : 'moon'} s={16} /></button>
      <main className={'door' + (enter ? ' enter' : '')}>
        <section className="hi">
          <span className="orb one" aria-hidden /><span className="orb two" aria-hidden />
          <div className="logo-card"><img src="/logo.webp" alt="FundRaiseo, initiative by Samvedanam" width="640" height="141" /></div>
          <div className="hi-mid">
            <p className="hi-big">{big ?? <>Lead Management &amp;<br />Onboarding <span className="accent">System</span></>}</p>
            <p className="hi-small">{small ?? 'Every founder. Every call. One place.'}</p>
            <ol className="cards3">{CARDS.map(([i, t, s], n) => <li key={t} className={n === on ? 'on' : ''}><span className="num2">0{n + 1}</span><span><b>{t}</b><small>{s}</small></span><Icon n={i} s={22} w={1.8} /></li>)}</ol>
          </div>
          <p className="hi-foot"><Icon n="lock" s={15} />Only for the FundRaiseo team</p>
        </section>
        <section className="card-side"><div ref={card} className={'card door-card' + (busy ? ' saving' : '')}><div className={enter ? '' : 'step-in'}>{children}</div></div></section>
      </main>
    </>
  );
}
/** Minutes left, as a ring that gets shorter. */
function Ring({ left, all }: { left: number; all: number }) {
  const R = 62, C = 2 * Math.PI * R, part = Math.min(1, Math.max(0, left / all)), a = 2 * Math.PI * part - Math.PI / 2;
  return <div className="ring" role="timer" aria-label={`${Math.ceil(left / 60)} minutes left`}>
    <svg viewBox="0 0 148 148" width="148" height="148" aria-hidden><defs><linearGradient id="ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#560591" /><stop offset=".55" stopColor="#7e22ce" /><stop offset="1" stopColor="#bf9000" /></linearGradient></defs>
      <circle className="ring-dash" cx="74" cy="74" r={R} fill="none" stroke="#7e22ce" strokeOpacity=".28" strokeWidth="7" />
      <circle cx="74" cy="74" r={R} fill="none" stroke="url(#ring)" strokeWidth="7" strokeLinecap="round" strokeDasharray={`${C * part} ${C}`} transform="rotate(-90 74 74)" />
      <circle className="ring-tip" cx={74 + R * Math.cos(a)} cy={74 + R * Math.sin(a)} r="6.5" fill="#f5c451" stroke="#fff" strokeWidth="2" /></svg>
    <p className="clock">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}<small>minutes left</small></p></div>;
}
const T = ({ h, s }: { h: string; s: string }) => <><h1><Accent t={h} /></h1><p className="sub">{s}</p></>;
const form = (work: () => void) => (e: FormEvent) => { e.preventDefault(); work(); };

export function FrontDoor(p: Go) {
  const path = usePath();
  if (path === '/open-my-door' || path === '/new-password') return <PickKey {...p} />;
  if (p.hello.stage === 'set-pin') return <SetPin {...p} />;
  if (p.hello.stage === 'pin') return <PinUnlock {...p} />;
  if (p.hello.stage === 'phone') return <ConnectPhone {...p} />;
  if (p.hello.stage === 'code') return <OneMoreKey {...p} />;
  if (path === '/ask') return <AskToComeIn />;
  if (path === '/forgot') return p.hello.here ? <ForgotHere /> : <Forgot />;
  return <SignIn {...p} />;
}

const FROM_GOOGLE: Record<string, string> = { again: 'Google did not answer in time. Please try again.', unknown: 'This Google email is not in the team. Use your team email, or request access.', letter: 'Open the door with the letter first. After that, Google works too.', locked: 'The door is locked after wrong tries. Please wait 15 minutes.' };
function SignIn({ refresh, hello }: Go) {
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [google, setGoogle] = useState(false), [fromGoogle] = useState(() => FROM_GOOGLE[location.hash.replace('#google-', '')]);
  const { busy, bad, run, setBad } = useWork(), first = useFirst(!!hello.here);
  useFill((d) => { if (d.email) { setEmail(d.email); setPassword(d.password ?? ''); setBad(null); } });
  if (first.length) return <Half><FirstTime list={first} /></Half>;
  if (bad?.locked) return <Locked seconds={bad.locked} email={email} open={() => { setBad(null); setPassword(''); }} />;
  const send = () => run(async () => { try { await ask('/api/sign-in', { email, password }); await refresh(); } catch (e) { setPassword(''); throw e; } });
  return (
    <Half busy={busy}><form onSubmit={form(send)}>
      <T h="Sign in" s="Use your team email." />
      <Bad e={bad} />
      {hello.here ? null : <Btn kind="white" wide busy={busy && google} onClick={() => { setGoogle(true); if (hello.google) void run(async () => { location.href = (await ask('/api/google', {})).go; }); }}>Continue with Google</Btn>}
      {fromGoogle ? <Say tone="A" icon="key-round">{fromGoogle}</Say> : null}{google && !hello.google ? <p className="hint">Google sign-in starts to work when the app moves to its own server. For now, use your email and password.</p> : null}
      {hello.here ? null : <div className="or"><i />or<i /></div>}
      <Box label="Your email" type="email" value={email} set={setEmail} autoComplete="username" required />
      <Box label="Your password" type="password" value={password} set={setPassword} autoComplete="current-password" required />
      <p className="under"><a href="/forgot" onClick={(e) => { e.preventDefault(); go('/forgot'); }}>Forgot password?</a></p>
      <Btn submit wide busy={busy}>Sign in <Icon n="arrow-right" s={16} /></Btn>
      {hello.here ? <p className="foot">New here? The Admin makes a door link for you in “Team &amp; access”.</p> : <p className="foot">New here? <a href="/ask" onClick={(e) => { e.preventDefault(); go('/ask'); }}><b>Request access</b></a></p>}
    </form></Half>
  );
}

function Locked({ seconds, email, open }: { seconds: number; email: string; open: () => void }) {
  const [end] = useState(() => Date.now() + seconds * 1000), [left, setLeft] = useState(seconds), [told, setTold] = useState(false);
  const { busy, bad, run } = useWork();
  useEffect(() => { const t = setInterval(() => { const s = Math.ceil((end - Date.now()) / 1000); s > 0 ? setLeft(s) : open(); }, 500); return () => clearInterval(t); });
  return (
    <Half busy={busy}><div className="mid">
      <Icon n="lock" s={40} w={1.7} c="red" /><h1><Accent t="Locked for 15 minutes" /></h1><p className="sub">Too many wrong tries.<br />The Admin has been told.</p>
      <Ring left={left} all={DOOR.lockFor / 1000} />
      <Bad e={bad} />
      {told ? <Say tone="G" icon="circle-check">The Admin has your message. Please wait a little.</Say> : <Btn kind="white" busy={busy} onClick={() => run(async () => { await ask('/api/ask-unlock', { email }); setTold(true); })}>Ask the Admin to unlock</Btn>}
      <p className="foot"><button type="button" className="link" onClick={open}>Back to sign in</button></p>
    </div></Half>
  );
}

function SetPin({ refresh, hello }: Go) {
  const [pin, setPin] = useState(''), [again, setAgain] = useState('');
  const { busy, bad, run, setBad } = useWork(), len = DOOR.pinLength;
  const send = () => run(async () => {
    try { await ask('/api/pin/set', { pin, again }); await refresh(); }
    catch (e) { setPin(''); setAgain(''); if (e instanceof Oops && e.status === 401) await refresh(); throw e; }
  });
  return (
    <Half busy={busy}><form className="mid" onSubmit={form(send)}>
      <Icon n="key-round" s={44} w={1.6} c="purple" />
      <h1><Accent t="Set your PIN" /></h1>
      <p className="sub">Welcome{hello.name ? `, ${hello.name}` : ''}. Pick a {len}-digit PIN for quick unlocks today.</p>
      <div className="pin-group"><p className="pin-lbl">Choose your {len}-digit PIN</p>
        <SixBoxes value={pin} set={(v) => { setPin(v); setBad(null); }} length={len} label={`Choose your ${len}-digit PIN`} masked />
      </div>
      <div className="pin-group"><p className="pin-lbl">Type it again</p>
        <SixBoxes value={again} set={(v) => { setAgain(v); setBad(null); }} auto={false} length={len} label="Type your PIN again" masked />
      </div>
      <Bad e={bad} />
      <Btn submit wide busy={busy} off={pin.length < len || again.length < len}>Save PIN and go in</Btn>
      <p className="foot"><button type="button" className="link" onClick={async () => { await ask('/api/sign-out', {}).catch(() => {}); await refresh(); }}>Not me, sign out</button></p>
    </form></Half>
  );
}

function PinUnlock({ refresh, hello }: Go) {
  const [pin, setPin] = useState('');
  const { busy, bad, run, setBad } = useWork(), len = DOOR.pinLength;
  const submitting = useRef(false);
  const send = (value = pin) => {
    if (submitting.current || value.length < len) return;
    submitting.current = true;
    void run(async () => {
      try { await ask('/api/pin/unlock', { pin: value }); await refresh(); }
      catch (e) { setPin(''); if (e instanceof Oops && e.status === 401) await refresh(); throw e; }
      finally { submitting.current = false; }
    });
  };
  if (bad?.locked) return <Locked seconds={bad.locked} email={hello.email ?? ''} open={() => { void refresh(); }} />;
  return (
    <Half busy={busy}><form className="mid" onSubmit={form(() => send(pin))}>
      <Icon n="lock" s={44} w={1.6} c="purple" />
      <h1><Accent t={hello.name ? `Welcome back, ${hello.name.split(' ')[0]}` : 'Enter your PIN'} /></h1>
      <p className="sub">Locked after 5 minutes inactive.<br />Enter your {len}-digit PIN to continue.</p>
      <SixBoxes value={pin} set={(v) => { setPin(v); setBad(null); if (v.length === len) send(v); }} length={len} label={`Enter your ${len}-digit PIN`} masked />
      <Bad e={bad} />
      <Btn submit wide busy={busy} off={pin.length < len}>Unlock</Btn>
      <p className="foot"><button type="button" className="link" onClick={async () => { await ask('/api/sign-out', {}).catch(() => {}); await refresh(); go('/sign-in'); }}>Use password instead</button></p>
    </form></Half>
  );
}

function OneMoreKey({ refresh, hello }: Go) {
  const [code, setCode] = useState(''), [remember, setRemember] = useState(true), [told, setTold] = useState(false);
  const { busy, bad, run, setBad } = useWork(), lost = useWork();
  useFill((d) => { if (d.code) { setCode(d.code); setBad(null); } });
  const send = () => run(async () => { try { await ask('/api/code', { code, remember }); await refresh(); } catch (e) { setCode(''); if (e instanceof Oops && e.status === 401) await refresh(); throw e; } });
  if (bad?.locked) return <Locked seconds={bad.locked} email={hello.email ?? ''} open={() => { void refresh(); }} />;
  return (
    <Half busy={busy}><form className="mid" onSubmit={form(send)}>
      <Icon n="smartphone" s={44} w={1.6} c="purple" /><h1><Accent t="One more key" /></h1><p className="sub">Type the 6 numbers<br />from your phone.</p>
      <SixBoxes value={code} set={(v) => { setCode(v); setBad(null); }} />
      <Bad e={bad} />
      <label className="tick"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Remember this computer for 30 days</label>
      <Btn submit wide busy={busy} off={code.length < 6}>Check and go in</Btn>
      {told ? <Say tone="G" icon="circle-check">The Admin has your message.</Say> : <p className="foot">Lost your phone? <button type="button" className="link" disabled={lost.busy} onClick={() => lost.run(async () => { await ask('/api/lost-phone', {}); setTold(true); })}><b>Ask the Admin</b></button></p>}
      <Bad e={lost.bad} />
      <p className="foot"><button type="button" className="link" onClick={async () => { await ask('/api/sign-out', {}).catch(() => {}); await refresh(); }}>Not me, go back</button></p>
    </form></Half>
  );
}

const ForgotHere = () => <Half><div className="mid"><Icon n="key-round" s={52} w={1.6} c="gold" /><h1><Accent t="Forgot password?" /></h1><p className="sub">No letters go out from this Mac.<br />In the app folder, double-click “I cannot sign in”.<br />It makes one new door link for an Admin.</p><p className="sub">You are not an Admin? Then ask one. They make a link for you in “Team &amp; access”.</p><Btn onClick={() => go('/sign-in')}>Back to sign in</Btn></div></Half>;
function Forgot() {
  const [email, setEmail] = useState(''), [sent, setSent] = useState(false); const { busy, bad, run } = useWork();
  useFill((d) => { if (d.email) setEmail(d.email); });
  return (
    <Half busy={busy}><form onSubmit={form(() => run(async () => { await ask('/api/forgot', { email }); setSent(true); }))}>
      <T h="Forgot password?" s="We will send you a safe link." /><Bad e={bad} />
      <Box label="Your email" type="email" value={email} set={(v) => { setEmail(v); setSent(false); }} autoComplete="username" required />
      {sent ? null : <Btn submit wide busy={busy}><Icon n="mail" s={16} />Send me the link</Btn>}
      {sent ? <Say tone="G" icon="circle-check">If we know this email, a letter is on its way. Open it, press the link, pick a new password.</Say> : null}
      <p className="foot"><a href="/sign-in" onClick={(e) => { e.preventDefault(); go('/sign-in'); }}><b>Back to sign in</b></a></p>
    </form></Half>
  );
}

function AskToComeIn() {
  const [f, set] = useState({ name: '', email: '', phone: '', note: '' }), [jobs, setJobs] = useState<string[]>([]), [sent, setSent] = useState(false);
  const { busy, bad, run, setBad } = useWork();
  const put = (k: keyof typeof f) => (v: string) => { set({ ...f, [k]: v }); if (bad?.box === k) setBad(null); };
  if (sent) return (
    <Half><div className="mid">
      <Icon n="hourglass" s={58} w={1.6} c="gold" /><h1><Accent t="Request sent" /></h1><p className="sub">The Admin will say yes or no.<br />We will email you.</p>
      <ol className="steps">{([['check', 'Sent', 'done'], ['hourglass', 'Admin looks', 'now'], ['door-open', 'You are in', '']] as const).map(([i, t, c]) => <li key={t} className={c}><span><Icon n={i} s={17} /></span>{t}</li>)}</ol>
      <p className="foot"><a href="/sign-in" onClick={(e) => { e.preventDefault(); go('/sign-in'); }}><b>Back to sign in</b></a></p>
    </div></Half>
  );
  return (
    <Half busy={busy}><form onSubmit={form(() => run(async () => { await ask('/api/ask', { ...f, jobs }); setSent(true); }))}>
      <T h="Request access" s="Tell the Admin who you are." /><Bad e={bad} />
      <Box label="Your name" value={f.name} set={put('name')} autoComplete="name" required maxLength={80} />
      <Box label="Your email" type="email" value={f.email} set={put('email')} autoComplete="email" required bad={bad?.box === 'email'} />
      <Box label="Your phone number" type="tel" value={f.phone} set={put('phone')} autoComplete="tel" placeholder="+91" required bad={bad?.box === 'phone'} />
      <div className="box" role="group" aria-label="What will you do?"><label>What will you do?</label><div className="row">
        {([['member', 'Convert leads'], ['delight', 'Look after clients']] as const).map(([j, t]) => <Pick key={j} on={jobs.includes(j)} set={(on) => setJobs(on ? [...jobs, j] : jobs.filter((x) => x !== j))}>{t}</Pick>)}</div></div>
      <Box label="A note for the Admin" value={f.note} set={put('note')} maxLength={300} />
      <Btn submit wide busy={busy}>Send my request <Icon n="send" s={15} /></Btn>
      <p className="foot">Already have a login? <a href="/sign-in" onClick={(e) => { e.preventDefault(); go('/sign-in'); }}><b>Sign in</b></a></p>
    </form></Half>
  );
}

export function PasswordTicks({ password, again, about }: { password: string; again: string; about: string[] }) {
  const c = checkPassword(password, again, about);
  return <ul className="ticks">{([[c.long, `Long enough (${DOOR.passwordMin} letters or more)`], [c.long && c.hard, 'Hard to guess'], [c.same, 'Both are the same']] as const).map(([ok, t]) => <li key={t} className={ok ? 'ok' : ''}><Icon n={ok ? 'circle-check' : 'circle'} s={15} />{t}<span className="hide">{ok ? ' (done)' : ' (not yet)'}</span></li>)}</ul>;
}

function PickKey({ refresh }: Go) {
  const token = location.hash.slice(1);
  const [who, setWho] = useState<{ name: string; email: string; kind: string } | null | 'gone'>(null);
  const [password, setPassword] = useState(''), [again, setAgain] = useState(''), [done, setDone] = useState(false); const { busy, bad, run } = useWork();
  useEffect(() => { ask('/api/link', { token }).then(setWho, () => setWho('gone')); }, [token]);
  if (done) return <Half><div className="mid"><Icon n="circle-check" s={58} w={1.6} c="green" /><h1><Accent t="New password saved" /></h1><p className="sub">Now sign in with it.</p><Btn onClick={() => go('/sign-in')}>Sign in <Icon n="arrow-right" s={16} /></Btn></div></Half>;
  if (who === 'gone') return <Half><div className="mid"><Icon n="lock" s={58} w={1.6} c="gold" /><h1><Accent t="This link is used up" /></h1><p className="sub">Every link works one time only.<br />You can ask for a new one.</p><Btn onClick={() => go('/forgot')}>Send me a new link</Btn><p className="foot"><button type="button" className="link" onClick={() => go('/sign-in')}><b>Back to sign in</b></button></p></div></Half>;
  if (!who) return <Half><div className="mid wait">One moment…</div></Half>;
  const first = who.kind === 'open';
  const send = () => run(async () => {
    const r = await ask('/api/link/password', { token, password, again });
    if (r.stage === 'set-pin' || r.stage === 'phone') { await refresh(); } else setDone(true);
  });
  return (
    <Half big={first ? <>Welcome,<br /><span className="accent">{who.name}!</span></> : undefined} small={first ? 'Next time, just sign in.' : undefined} busy={busy}><form onSubmit={form(send)}>
      <T h={first ? 'Pick your key' : 'Pick a new password'} s="Choose a password only you know." /><Bad e={bad} />
      <input type="hidden" name="username" autoComplete="username" value={who.email} readOnly />
      <Box label="New password" type="password" value={password} set={setPassword} autoComplete="new-password" required />
      <Box label="Type it again" type="password" value={again} set={setAgain} autoComplete="new-password" required />
      <PasswordTicks password={password} again={again} about={[who.name, who.email]} />
      <Btn submit wide busy={busy} off={!passwordOk(checkPassword(password, again, [who.name, who.email]))}>{first ? 'Save, next step' : 'Save'} <Icon n="arrow-right" s={16} /></Btn>
    </form></Half>
  );
}

export function Square({ d }: { d: { square: string; typed: string } | null }) {
  const [typed, setTyped] = useState(false);
  return <>
    <div className="square">{d ? <img src={'data:image/svg+xml,' + encodeURIComponent(d.square)} alt="Square code for your code app" width="164" height="164" /> : <span className="wait">One moment…</span>}</div>
    <ol className="three"><li>Open the code app on your phone</li><li>Point it at this square</li><li>Type the 6 numbers it shows</li></ol>
    <p className="under">{typed && d ? <>Type this into the code app: <code>{d.typed}</code></> : <button type="button" className="link" onClick={() => setTyped(true)}>Cannot use the camera?</button>}</p>
  </>;
}
function ConnectPhone({ refresh, hello }: Go) {
  const [d, setD] = useState<{ square: string; typed: string } | null>(null), [code, setCode] = useState(''); const { busy, bad, run, setBad } = useWork();
  useEffect(() => { ask('/api/phone-key').then(setD, () => { void refresh(); }); }, []);
  useFill((x) => { if (x.code) { setCode(x.code); setBad(null); } });
  if (bad?.locked) return <Locked seconds={bad.locked} email={hello.email ?? ''} open={() => { void refresh(); }} />;
  return (
    <Half big={<>Two keys<br />are <span className="accent">safer</span></>} small="One you know. One in your pocket." busy={busy}><form onSubmit={form(() => run(async () => { try { await ask('/api/phone-key', { code }); await refresh(); } catch (e) { setCode(''); throw e; } }))}>
      <T h="Connect your phone" s="You do this one time only." />
      <Square d={d} />
      <SixBoxes value={code} set={(v) => { setCode(v); setBad(null); }} auto={false} /><Bad e={bad} />
      <Btn submit wide busy={busy} off={code.length < 6}>Done, let me in <Icon n="door-open" s={17} /></Btn>
    </form></Half>
  );
}
