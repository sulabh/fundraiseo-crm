// Picture book: Duplicates ("Is this the same person two times?") and Syncs ("Is every pipe open?").
import { useState } from 'react';
import { lc } from '../../shared/days.ts';
import { isHere } from './Here.tsx';
import { showPhone } from '../../shared/door.ts';
import { ask, go, useWork } from './lib.ts';
import { Accent, Bad, Btn, Card, Head, Icon, Pill, PopUp, Say } from './parts.tsx';
import type { Me } from './Shell.tsx';
import { changed, Empty, Table, Tabs, toast, useData, useWords, Wait, when } from './common.tsx';

type Side = { id?: number; code?: string; name: string; company: string; phone: string | null; email: string | null; source: string; since: string | null; owner?: string | null; status?: string; platform?: boolean; profile?: number };
type Pair = { id: number; kind: 'door' | 'list'; why: string; at: string; a: Side; b: Side; others: { id: number; code: string; name: string; company: string; status: string; why: string }[] };
type All = { door: Pair[]; platform: Pair[]; list: Pair[]; away: { id: number; name: string; company: string; like: string; at: string }[]; undo: { id: number; at: string; a: string; b: string; match: boolean; by: string }[]; bad: (Side & { id: number; why: string; at: string })[] };
const BOXES = ['name', 'company', 'phone', 'email'] as const, LABEL = { name: 'Name', company: 'Company', phone: 'Phone', email: 'Email' };
const STATE: Record<string, string> = { rejected: 'We said no before', client: 'Client', review: 'Waiting for the Admin', asked: 'New, waits for your yes' };
const SUB = { door: 'Is this the same person two times?', platform: 'Somebody signed up on FundRaiseo. Is it a lead we have?', list: 'Is this the same person two times?' };

export function Duplicates({ tab }: { tab: string }) {
  const { data, bad } = useData<All>('/api/twins'), undo = useWork(); if (!data) return <Wait bad={bad} />;
  const t = tab === 'list' || tab === 'platform' ? tab : 'door', pairs = data[t];
  return <><Head title="Duplicates" sub={SUB[t]} />
    <Tabs on={t} set={(x) => go(x === 'door' ? '/duplicates' : `/duplicates/${x}`)} list={[['door', `Just arrived ${data.door.length + data.bad.length}`], ['platform', `Platform Match ${data.platform.length}`], ['list', `Already in our list ${data.list.length}`]]} />
    <div className="col">{pairs.map((p) => <OnePair key={`${p.id}-${p.a.id}`} p={p} match={t === 'platform'} />)}{t === 'door' ? data.bad.map((b) => <NotClear key={'b' + b.id} b={b} />) : null}</div>
    {!pairs.length && (t !== 'door' || !data.bad.length) ? <Empty icon={t === 'platform' ? 'rocket' : 'copy'} title={t === 'platform' ? 'No Platform Match is waiting' : 'Nobody is here two times'}>{t === 'platform' ? 'When somebody signs up on FundRaiseo, the app looks at every person in our database. If one looks the same, you decide here.' : 'The app looks at every new lead, and every night at the whole list.'}</Empty> : null}
    {t === 'platform' && data.away.length ? <><h2 className="mini">Put away</h2><div className="lines">{data.away.map((x) => <Away key={x.id} x={x} />)}</div></> : null}
    <Bad e={undo.bad} />{data.undo.filter((u) => u.match === (t === 'platform')).map((u) => <div key={u.id} className="card hintcard"><Icon n="undo-2" s={22} c="purple" /><p className="grow">Joined {lc(when(u.at, false))}: <b>{u.a}</b> and <b>{u.b}</b>{u.match ? ' from FundRaiseo' : ''}. Was that wrong?</p><Btn small kind="white" busy={undo.busy} onClick={() => undo.run(async () => { await ask(`/api/twins/${u.id}/undo`, {}); toast('Taken back. They are two again.'); changed(); })}>Undo</Btn></div>)}</>;
}
function Away({ x }: { x: All['away'][number] }) {
  const { busy, bad, run } = useWork();
  return <div className="li"><Icon n="rocket" s={20} /><span className="grow"><b>{x.name}</b><small>{[x.company, `looked like ${x.like}`, 'not a lead now'].filter(Boolean).join(' · ')}</small><Bad e={bad} /></span><Btn small kind="white" busy={busy} onClick={() => run(async () => { await ask(`/api/twins/${x.id}/again`, {}); toast('It waits for you again.'); changed(); })}>Look again</Btn></div>;
}
function OnePair({ p, match }: { p: Pair; match: boolean }) {
  const { say } = useWords(), door = p.kind === 'door', [keep, set] = useState<Record<string, 'a' | 'b' | 'both'>>(() => Object.fromEntries(BOXES.map((k) => [k, p.a[k] || !p.b[k] ? 'a' : 'b']))); const { busy, bad, run } = useWork();
  const act = (what: string, body: object, words: string) => run(async () => { await ask(`/api/twins/${p.id}/${what}`, body); toast(words); changed(); }), maybe = /name|company|^Both/.test(p.why);
  const toggle = (k: (typeof BOXES)[number], s: 'a' | 'b') => {
    const cur = keep[k]!;
    const hasA = cur === 'a' || cur === 'both', hasB = cur === 'b' || cur === 'both';
    const nextA = s === 'a' ? !hasA : hasA, nextB = s === 'b' ? !hasB : hasB;
    if (!nextA && !nextB) return; // always keep at least one
    set({ ...keep, [k]: nextA && nextB ? 'both' : nextA ? 'a' : 'b' });
  };
  const side = (s: 'a' | 'b', x: Side) => <div className={'twin ' + s}><h2><span>{s === 'a' ? 'We already know' : door ? match ? 'New on FundRaiseo' : 'Just arrived' : 'Also in our list'}</span>{x.id ? <a className="link" href={`/lead/${x.id}`} onClick={(e) => { e.preventDefault(); go(`/lead/${x.id}`); }}>{x.code}</a> : null}</h2>
    {BOXES.map((k) => { const same = (p.a[k] ?? '') === (p.b[k] ?? ''), on = keep[k] === s || keep[k] === 'both', both = keep[k] === 'both' && !same && !!p.a[k] && !!p.b[k], v = k === 'phone' && x.phone ? showPhone(x.phone) : x[k]; return <button key={k} type="button" role="checkbox" aria-checked={on} disabled={same || !x[k]} className={(on ? 'on' : '') + (same ? ' same' : '')} onClick={() => toggle(k, s)}><span><small>{LABEL[k]}{both ? (s === 'a' ? ' · main' : ' · also kept') : ''}</small><b>{v || '-'}</b></span>{same ? <small>same</small> : x[k] ? <Icon n={on ? 'circle-check' : 'circle'} s={17} /> : null}</button>; })}
    <p className="mut">{x.owner ? `With ${x.owner} · ` : ''}from {say('sources', x.source)}{x.since ? ` · ${lc(when(x.since, false))}` : ''}{x.profile ? ` · page ${x.profile}% ready` : ''}{x.status && STATE[x.status] ? <> <Pill tone={x.status === 'rejected' ? 'R' : x.status === 'asked' ? 'A' : 'G'}>{STATE[x.status]}</Pill></> : null}{x.platform && !(match && door) ? <> <Pill tone="P">On FundRaiseo</Pill></> : null}</p></div>;
  return <Card><div className="row"><Pill tone={maybe ? 'A' : 'R'}>{p.why}</Pill>{maybe ? <span className="mut">Only maybe. Please look well.</span> : null}<span className="mut">Came {lc(when(p.at))}</span></div><div className="twins">{side('a', p.a)}<span className="is" aria-hidden>=?</span>{side('b', p.b)}</div>
    {p.others.map((o) => <p key={o.id} className="under-list others"><Icon n="copy" s={15} c="purple" /><span className="grow">Looks like <b>{o.name}</b> ({o.code}){o.company ? `, ${o.company}` : ''} too: {o.why.toLowerCase()}{STATE[o.status] ? ` (${STATE[o.status]!.toLowerCase()})` : ''}.</span><Btn small kind="white" busy={busy} onClick={() => act('other', { leadId: o.id }, `Now next to ${o.name}.`)}>Compare with this one</Btn></p>)}
    <p className="mut">Tick one or <b>both</b> to keep. Selecting both keeps the left as main and saves the second phone, email, or name too. {match ? p.a.status === 'open' ? 'The member keeps the lead, the calls and the notes, and hears that it is on FundRaiseo now.' : 'The person we know stays, and gets this FundRaiseo account.' : door ? 'Nobody is given to a member until you choose.' : 'Calls and notes of both stay.'}</p><Bad e={bad} />
    <div className="row"><Btn busy={busy} onClick={() => act('join', { keep }, 'Joined. One person now.')}><Icon n="check" s={15} />Same person: join them</Btn><Btn kind="white" busy={busy} onClick={() => act('different', {}, door ? 'Added as a new lead.' : 'Good. They stay two people.')}>{door ? 'Different person: add' : 'Two different people'}</Btn>{door ? <Btn kind="white" busy={busy} onClick={() => act('ignore', {}, match ? 'Put away.' : 'Nothing changed.')}>{match ? 'Put it away' : 'Do nothing'}</Btn> : null}</div></Card>;
}
function NotClear({ b }: { b: All['bad'][number] }) {
  const { say } = useWords(), { busy, bad, run } = useWork();
  return <Card><div className="row"><Pill tone="R">Not clear</Pill><span className="mut">{b.why}</span></div><p className="under-list"><b>{b.name}</b> {b.company} · from {say('sources', b.source)} · {lc(when(b.at))}</p><p className="mut">We cannot call or write to this person.</p><Bad e={bad} /><div className="row"><Btn small kind="white" busy={busy} onClick={() => run(async () => { await ask(`/api/intake/${b.id}/ignore`, {}); toast('Put away.'); changed(); })}>Put it away</Btn></div></Card>;
}

type Pipe = { source: string; name: string; how: string; state: 'good' | 'broken' | 'off'; error: string; lastOk: string | null; connect?: boolean };
/** Freeze: nothing moves until an Admin unfreezes. */
function Freeze({ on, close, reload }: { on: boolean; close: () => void; reload: () => Promise<void> }) {
  const { busy, bad, run } = useWork();
  return <PopUp close={close} label={on ? 'Unfreeze' : 'Freeze everything?'}><div className="mid"><Icon n="snowflake" s={46} w={1.7} c="blue" /><h2><Accent t={on ? 'Start again?' : 'Freeze everything?'} /></h2>
    <p className="sub">{on ? <>Waiting leads come in.<br />Everybody can work again.</> : <>New leads wait at the door.<br />Nothing moves until you unfreeze.</>}</p><Bad e={bad} />
    <div className="row center"><Btn busy={busy} onClick={() => run(async () => { await ask('/api/freeze', { on: !on }); await reload(); close(); })}>{on ? 'Unfreeze' : 'Freeze'}</Btn><Btn kind="white" onClick={close}>Not now</Btn></div></div></PopUp>;
}

type V1PullState = { disabled: boolean; disabledAt: string | null; disabledBy: string | null; retiredOnce: boolean };
function formatIst(iso: string | null) {
  if (!iso) return 'earlier';
  return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST';
}
export function Syncs({ me, reload }: { me: Me; reload: () => Promise<void> }) {
  const { data, bad } = useData<{ list: Pipe[]; runs: { id: number; source: string; at: string; got: number; fresh: number; known: number; ok: boolean; error: string }[]; waiting: number; v1Pull?: V1PullState }>('/api/syncs');
  const [busyOn, setOn] = useState(''), [ice, setIce] = useState(false), [v1Menu, setV1Menu] = useState(false), [askEnable, setAskEnable] = useState(false), work = useWork();
  if (!data) return <Wait bad={bad} />;
  const v1 = data.v1Pull ?? { disabled: false, disabledAt: null, disabledBy: null, retiredOnce: false };
  const press = (p: Pipe) => { setOn(p.source); void work.run(async () => { const again = p.connect && p.state === 'broken'; const r = await ask(`/api/syncs/${p.source}/${again ? 'connect' : 'run'}`, {}); if (r.go) { location.href = r.go; return; } toast(again ? 'Connected. The missed leads are coming in.' : `${p.name}: looked just now.`); changed(); }); };
  const pullV1 = () => {
    setV1Menu(false); setOn('v1-pull');
    void work.run(async () => {
      const r = await ask<{ mode?: 'full' | 'add-only'; leads: number; calls: number; skipped?: number; total?: number; kept?: number }>('/api/syncs/v1-sheet/pull', {});
      toast(r.mode === 'add-only'
        ? `Checked ${r.total ?? 0} V1 rows: added ${r.leads} missing, skipped ${r.skipped ?? 0} existing.`
        : `Pulled V1 Sheet: ${r.leads} leads, ${r.calls} calls${r.kept ? ` · kept ${r.kept} duplicate merges` : ''}.`);
      changed(); await reload();
    });
  };
  const toggleV1 = (disabled: boolean) => {
    setV1Menu(false); setAskEnable(false); setOn('v1-toggle');
    void work.run(async () => {
      await ask('/api/syncs/v1-sheet/toggle', { disabled });
      toast(disabled ? 'V1 Sheet pull disabled.' : 'V1 Sheet pull enabled (add-only mode — skips duplicates).');
      changed();
    });
  };
  return <><Head title="Syncs" sub="Is every pipe open? Red needs you.">
    <div className="v1-dd">
      <Btn kind={v1.disabled ? 'white' : 'main'} busy={work.busy && (busyOn === 'v1-pull' || busyOn === 'v1-toggle')} onClick={() => setV1Menu((x) => !x)}>
        <Icon n={v1.disabled ? 'ban' : 'sheet'} s={15} />V1 Sheet<Icon n="chevron-down" s={14} />
      </Btn>
      {v1Menu ? <>
        <button type="button" className="away" aria-label="Close V1 menu" onClick={() => setV1Menu(false)} />
        <div className="v1-menu card" role="menu">
          <button type="button" role="menuitem" disabled={v1.disabled || work.busy} onClick={pullV1}>
            <Icon n="refresh-cw" s={15} />
            <span><b>Pull V1 Sheet</b><small>{v1.disabled ? 'Disabled right now' : v1.retiredOnce ? 'Add missing leads only (no duplicates)' : 'Read latest from V1 Sheet'}</small></span>
          </button>
          <button type="button" role="menuitem" className={v1.disabled ? '' : 'warn'} disabled={work.busy} onClick={() => { if (v1.disabled) { setV1Menu(false); setAskEnable(true); } else toggleV1(true); }}>
            <Icon n={v1.disabled ? 'circle-check' : 'ban'} s={15} />
            <span><b>{v1.disabled ? 'Enable V1 Pull' : 'Disable V1 Pull'}</b><small>{v1.disabled ? `Disabled since ${formatIst(v1.disabledAt)}` : 'Stop pulls when live APIs take over'}</small></span>
          </button>
        </div>
      </> : null}
    </div>
    <Btn kind="white" onClick={() => setIce(true)}><Icon n="snowflake" s={15} />{me.frozen.on ? 'Unfreeze' : 'Freeze'}</Btn></Head>
    {ice ? <Freeze on={me.frozen.on} close={() => setIce(false)} reload={reload} /> : null}
    {askEnable ? <PopUp close={() => setAskEnable(false)} label="Enable V1 Sheet pull?"><div className="mid">
      <Icon n="alert-triangle" s={46} w={1.7} c="gold" />
      <h2><Accent t="Enable V1 Sheet pull?" /></h2>
      <p className="sub">This pull has been disabled since <b>{formatIst(v1.disabledAt)}</b>{v1.disabledBy ? ` (by ${v1.disabledBy})` : ''}.</p>
      <p className="sub">If you enable it, it will <b>NOT replace your database</b> — it only checks for missing leads and skips all duplicates.</p>
      <Bad e={work.bad} />
      <div className="row center"><Btn busy={work.busy && busyOn === 'v1-toggle'} onClick={() => toggleV1(false)}>Yes, enable it</Btn><Btn kind="white" onClick={() => setAskEnable(false)}>Cancel</Btn></div>
    </div></PopUp> : null}
    <Bad e={work.bad} />
    {v1.disabled ? <Say tone="A" icon="ban">V1 Sheet pull is disabled since {formatIst(v1.disabledAt)}{v1.disabledBy ? ` (by ${v1.disabledBy})` : ''}. Future runs only add missing leads and skip duplicates.</Say> : null}
    {data.waiting ? <Say tone="A" icon="hourglass">{data.waiting} new {data.waiting === 1 ? 'lead waits' : 'leads wait'} at the door.</Say> : null}
    <div className="pipes">{data.list.map((p) => <div key={p.source} className={'card pipe ' + p.state}><span className="lamp" aria-hidden /><div className="grow"><b>{p.name}</b><small>{p.state === 'broken' ? p.error || 'Not connected' : p.state === 'off' ? 'Not set up yet' : p.how}</small><small className="mut">{p.lastOk ? `Last time good: ${lc(when(p.lastOk))}` : ''}</small></div><Btn small kind={p.state === 'broken' ? 'red' : 'white'} off={p.state === 'off'} busy={work.busy && busyOn === p.source} onClick={() => press(p)}>{p.connect && p.state === 'broken' ? 'Connect again' : 'Run now'}</Btn></div>)}</div>
    <h2 className="mini">What came in</h2>
    <Table head={['When', 'From', 'Read', 'New', 'Known already', 'Status']} rows={data.runs.slice(0, 15).map((r) => ({ key: r.id, cells: [when(r.at), <b>{data.list.find((p) => p.source === r.source)?.name ?? r.source}</b>, r.ok ? r.got : '-', r.ok ? r.fresh : '-', r.ok ? r.known : '-', <Pill tone={r.ok ? 'G' : 'R'}>{r.ok ? 'Good' : 'Did not work'}</Pill>] }))} />
    <div className="card hintcard"><Icon n="shield-check" s={24} c="purple" />{isHere() ? <p><b>On this Mac the pipes are closed.</b> New leads come with the next reading of the Google Sheet.</p> : <p><b>No lead is lost.</b> When you connect again, the app gets the missed ones by itself.</p>}</div></>;
}
