// "Password and PIN", from the menu under my name.
import { useState } from 'react';
import { checkPassword, DOOR, passwordOk } from '../../shared/door.ts';
import { ask, useWork } from './lib.ts';
import { Bad, Box, Btn, Card, Head, Icon, Say, SixBoxes } from './parts.tsx';
import { PasswordTicks } from './FrontDoor.tsx';
import type { Me } from './Shell.tsx';

export function MyKeys({ me }: { me: Me }) {
  return <><Head title="Password and PIN" sub="Daily password and your quick unlock PIN" /><div className="two"><Password me={me} /><div className="col"><QuickPin me={me} /><Others /></div></div></>;
}
function Password({ me }: { me: Me }) {
  const empty = { current: '', password: '', again: '' }, [f, set] = useState(empty), [ok, setOk] = useState(false); const { busy, bad, run } = useWork();
  const put = (k: keyof typeof f) => (v: string) => { setOk(false); set({ ...f, [k]: v }); };
  return <Card><form onSubmit={(e) => { e.preventDefault(); void run(async () => { await ask('/api/me/password', f); set(empty); setOk(true); }); }}>
    <h2>Change my password</h2><Bad e={bad} />{ok ? <Say tone="G" icon="circle-check">Saved. Your other computers are signed out.</Say> : null}
    <input type="hidden" name="username" autoComplete="username" value={me.email} readOnly />
    <Box label="My password today" type="password" value={f.current} set={put('current')} autoComplete="current-password" required />
    <Box label="New password" type="password" value={f.password} set={put('password')} autoComplete="new-password" required />
    <Box label="Type it again" type="password" value={f.again} set={put('again')} autoComplete="new-password" required />
    <PasswordTicks password={f.password} again={f.again} about={[me.name, me.email]} />
    <Btn submit busy={busy} off={!f.current || !passwordOk(checkPassword(f.password, f.again, [me.name, me.email]))}>Save</Btn></form></Card>;
}
function QuickPin({ me }: { me: Me }) {
  const len = DOOR.pinLength, [current, setCurrent] = useState(''), [pin, setPin] = useState(''), [again, setAgain] = useState(''), [ok, setOk] = useState(false);
  const { busy, bad, run, setBad } = useWork();
  return <Card><form onSubmit={(e) => { e.preventDefault(); void run(async () => { await ask('/api/me/pin', { current, pin, again }); setCurrent(''); setPin(''); setAgain(''); setOk(true); }); }}>
    <h2>My quick PIN</h2>
    <p className="mut">Unlocks your screen after 5 minutes of inactivity (valid all day after your password sign-in).</p>
    <Bad e={bad} />{ok ? <Say tone="G" icon="circle-check">New PIN saved.</Say> : null}
    <input type="hidden" name="username" autoComplete="username" value={me.email} readOnly />
    <Box label="My password today" type="password" value={current} set={(v) => { setOk(false); setCurrent(v); }} autoComplete="current-password" required />
    <div className="pin-group"><p className="pin-lbl">New {len}-digit PIN</p><SixBoxes value={pin} set={(v) => { setOk(false); setPin(v); setBad(null); }} auto={false} length={len} label={`New ${len}-digit PIN`} masked /></div>
    <div className="pin-group"><p className="pin-lbl">Type it again</p><SixBoxes value={again} set={(v) => { setOk(false); setAgain(v); setBad(null); }} auto={false} length={len} label="Type your new PIN again" masked /></div>
    <Btn submit busy={busy} off={!current || pin.length < len || again.length < len}>Save PIN</Btn>
  </form></Card>;
}
function Others() {
  const [ok, setOk] = useState(false); const { busy, bad, run } = useWork();
  return <Card><h2>My other computers</h2><p className="mut">Did you sign in on a computer that is not yours? Close all other doors.</p><Bad e={bad} />
    {ok ? <Say tone="G" icon="circle-check">Done. Only this computer is signed in.</Say> : <Btn kind="white" busy={busy} onClick={() => run(async () => { await ask('/api/me/sign-out-others', {}); setOk(true); })}><Icon n="log-out" s={16} />Sign out everywhere else</Btn>}</Card>;
}
