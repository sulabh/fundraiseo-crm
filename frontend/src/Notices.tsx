// The notifications: the panel on the right of every page, and the page with all of them.
import { useEffect, useRef, useState } from 'react';
import type { View } from '../../shared/jobs.ts';
import { ask, useWork } from './lib.ts';
import { Bad, Btn, Head, Icon, Pill } from './parts.tsx';
import { changed, Empty, Tabs, toast, when } from './common.tsx';

export type Kind = 'action' | 'soon' | 'update' | 'done';
export type Message = { id: number | string; admin: boolean; urgent: boolean; icon: string; tone: string; kind: Kind; title: string; body: string; action: string; page: string | null; stays: boolean; at: string | null };
/** One line of the list. "who": it was for somebody of the team, and I am an Admin. */
type Line = Omit<Message, 'urgent'> & { unread: boolean; doneAt: string | null; by: string | null; who: string | null };
type Show = 'all' | 'unread' | Kind;
type Got = { counts: Record<Show, number>; more: boolean; list: Line[] };
export type Press = (m: Pick<Message, 'id' | 'admin' | 'stays' | 'page'> & { doneAt?: string | null }) => void;
const NAMES: Record<Kind, string> = { action: 'Action needed', soon: 'Due soon', update: 'Updates', done: 'Completed' };
const KINDS = Object.keys(NAMES) as Kind[];
const line = (m: Message): Line => ({ ...m, unread: true, doneAt: null, by: null, who: null });

/** The list of the server. The old list stays on the screen while the new one comes, so nothing jumps. "news": when this changes, look again. */
function useNotices(view: View, show: Show, find: string, news: string) {
  const [got, set] = useState<Got | null>(null), [busy, setBusy] = useState(false), n = useRef(0), key = `${view}/${show}/${find}`, was = useRef(key);
  const url = (before = '') => `/api/notifications?${new URLSearchParams({ view, show, find, ...(before ? { before } : {}) })}`;
  useEffect(() => {
    const mine = ++n.current, load = () => ask<Got>(url()).then((r) => { if (mine === n.current) { was.current = key; set(r); } }, () => {}), t = setTimeout(load, find ? 220 : 0);
    window.addEventListener('changed', load); return () => { clearTimeout(t); window.removeEventListener('changed', load); };
  }, [key, news]);
  const more = async () => { const last = got?.list.at(-1); if (!last) return; const mine = n.current; setBusy(true); try { const r = await ask<Got>(url(String(last.id))); if (mine === n.current) set((g) => (g ? { ...r, list: [...g.list, ...r.list] } : r)); } finally { setBusy(false); } };
  return { got, more, busy, stale: was.current !== key };
}

function Notice({ m, press }: { m: Line; press: Press }) {
  return <div className={'msg ' + m.tone + (m.unread ? '' : ' old')}><div><Icon n={m.icon} s={15} /><b>{m.title}</b></div><p>{m.who ? <b>For {m.who}: </b> : null}{m.body}</p>
    <span className="msg-foot">{m.unread || m.page ? <button type="button" onClick={() => press(m)}>{m.unread ? m.action : 'See'}</button> : null}<small>{m.at ? when(m.at) : 'Now'}</small></span></div>;
}

/** The panel on the right: what needs me on top, then everything else, newest first. The last button opens the page with all of them. */
export function Panel({ view, open, news, press, all, fold }: { view: View; open: Message[]; news: string; press: Press; all: () => void; fold?: () => void }) {
  const [kind, setKind] = useState<Kind | ''>(''), { got } = useNotices(view, kind || 'all', '', news), now = open.filter((m) => m.kind === 'action' || m.kind === 'soon'), ids = new Set(now.map((m) => m.id));
  const count = (k: Kind) => (got?.counts[k] ?? 0) + (k === 'action' || k === 'soon' ? open.filter((m) => typeof m.id === 'string' && m.kind === k).length : 0);
  const top = now.filter((m) => !kind || m.kind === kind).map(line);
  const teamWait = (got?.list ?? []).filter((m) => !ids.has(m.id) && m.unread && m.who && (m.kind === 'action' || m.kind === 'soon') && (!kind || m.kind === kind));
  const teamIds = new Set(teamWait.map((m) => m.id));
  const rest = (got?.list ?? []).filter((m) => !ids.has(m.id) && !teamIds.has(m.id) && (!kind || m.kind === kind));
  return <>
    <div className="msg-head"><h2>Notifications</h2>{open.length ? <Pill tone="R">{open.length}</Pill> : null}<span className="grow" />{fold ? <button type="button" className="dock-fold" aria-label="Make the notifications small" title="Make small" onClick={fold}><Icon n="chevron-right" s={15} w={2.4} /></button> : null}</div>
    <div className="kinds" role="group" aria-label="Which notifications?">{KINDS.map((k) => <button key={k} type="button" className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => setKind(kind === k ? '' : k)}>{NAMES[k]} <b>{count(k)}</b></button>)}</div>
    <div className="msgs scroll">
      {got && !top.length && !teamWait.length && !rest.length ? <div className="empty"><Icon n="circle-check" s={28} w={1.6} c="green" />Nothing here.</div> : null}
      {top.length ? <><h3 className="sec">Act now</h3>{top.map((m) => <Notice key={m.id} m={m} press={press} />)}</> : null}
      {teamWait.length ? <><h3 className="sec">Team waiting</h3>{teamWait.map((m) => <Notice key={m.id} m={m} press={press} />)}</> : null}
      {rest.length ? <><h3 className="sec">{top.length || teamWait.length ? 'Everything else' : 'Newest on top'}</h3>{rest.map((m) => <Notice key={m.id} m={m} press={press} />)}</> : null}
    </div>
    <button type="button" className="btn white see-all" onClick={all}>View all notifications<Icon n="arrow-right" s={15} /></button>
  </>;
}

export function NoticePage({ view, open, news, press }: { view: View; open: Message[]; news: string; press: Press }) {
  const [show, setShow] = useState<Show>('all'), [find, setFind] = useState(''), { got, more, busy } = useNotices(view, show, find, news), w = useWork(), virtual = open.filter((m) => typeof m.id === 'string'), low = find.trim().toLowerCase();
  const plus = (s: Show) => virtual.filter((m) => s === 'all' || s === 'unread' || m.kind === s), count = (s: Show) => (got?.counts[s] ?? 0) + plus(s).length;
  const list = [...plus(show).filter((m) => !low || `${m.title} ${m.body}`.toLowerCase().includes(low)).map(line), ...(got?.list ?? [])];
  return <><Head title="Notifications" sub={view === 'admin' ? 'Everything that happened, for you and for the team' : 'Everything that happened, newest on top'}><Btn kind="white" busy={w.busy} off={!count('unread')} onClick={() => w.run(async () => { await ask('/api/notifications/read', { view }); toast('All read. What waits for work stays.'); changed(); })}><Icon n="mail-open" s={15} />Mark all read</Btn></Head><Bad e={w.bad} />
    <Tabs on={show} set={(s) => setShow(s as Show)} list={[['all', `All ${count('all')}`], ['unread', `Unread ${count('unread')}`], ...KINDS.map((k) => [k, `${NAMES[k]} ${count(k)}`] as [string, string])]} />
    <div className="filters"><label className="srch in-page"><Icon n="search" s={14} /><input placeholder={view === 'admin' ? 'Search a name or a word' : 'Search a word'} aria-label="Search the notifications" value={find} onChange={(e) => setFind(e.target.value)} />{find ? <button type="button" aria-label="Clear" onClick={() => setFind('')}><Icon n="x" s={14} /></button> : null}</label></div>
    {list.length ? <div className="card note-list">{list.map((m) => <div key={m.id} className={'note ' + m.tone + (m.unread ? '' : ' old')}><span className="note-ic"><Icon n={m.icon} s={17} /></span><div className="grow"><b>{m.title}</b><small>{m.who ? <b>For {m.who}: </b> : null}{m.body}</small></div><span className="note-when">{m.at ? when(m.at) : 'Now'}{m.doneAt && m.by ? <small>Done by {m.by}</small> : null}</span>{m.unread && (m.kind === 'action' || m.kind === 'soon') ? <Pill tone={m.kind === 'soon' ? 'A' : 'R'}>{NAMES[m.kind]}</Pill> : m.unread ? <Pill tone="B">New</Pill> : null}{m.unread || m.page ? <Btn small kind="white" onClick={() => press(m)}>{m.unread ? m.action : 'See'}</Btn> : <span />}</div>)}</div>
      : got ? <Empty icon="bell" title="Nothing here">{low ? 'Try another word.' : 'New ones come by themselves.'}</Empty> : <p className="wait">One moment…</p>}
    {got?.more ? <div className="row center more-row"><Btn kind="white" busy={busy} onClick={() => void more()}>Show more</Btn></div> : null}</>;
}
