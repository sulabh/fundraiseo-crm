// Picture book page 4: every page has the same shape. My menu on the left, my work in the middle, my messages on the right.
import { useCallback, useEffect, useRef, useState } from 'react';
import { canSwitch, firstView, JOB_NAME, menuFor, type Job, type Page, type View } from '../../shared/jobs.ts';
import { DOOR } from '../../shared/door.ts';
import type { Papers } from '../../shared/papers.ts';
import { ask, go, usePath, useWork, type Oops } from './lib.ts';
import { sendKept, setOwner, waitingCalls } from './offline.ts';
import { Bottom } from './PhoneApp.tsx';
import { Accent, Bad, Btn, Face, Icon, PopUp } from './parts.tsx';
import { loadWords } from './common.tsx';
import { pageFor } from './pages.tsx';
import { Find } from './Find.tsx';
import { SyncPill, type Sync } from './Sync.tsx';
import { Panel, type Message, type Press } from './Notices.tsx';

export type Me = { id: number; name: string; email: string; jobs: Job[]; papers: Papers; night: boolean; build: string; askedForMore: boolean; frozen: { on: boolean; by?: string }; counts: { team: number; pending?: number; notCalled?: number; myNotCalled?: number; onboarded?: number; duplicates?: number; feedback?: number }; sync: Sync | null; newest: number; messages: Message[] };

/** The menu on the left: wide with names, or small with icons only. Each computer remembers its own. */
const kept = (name: string) => ({ small: () => { try { return localStorage.getItem(name) === 'small'; } catch { return false; } }, set: (v: boolean) => { try { localStorage.setItem(name, v ? 'small' : 'wide'); } catch { /* fine */ } } }), menuKept = kept('menu'), panelKept = kept('panel');
const saved = { get: () => { try { return localStorage.getItem('view'); } catch { return null; } }, set: (v: string) => { try { localStorage.setItem('view', v); } catch { /* fine */ } } };

export function Shell({ practice, leave }: { practice: boolean; leave: (id: number, sure?: boolean) => Promise<boolean> }) {
  const [me, setMe] = useState<Me | null>(null), [view, setView] = useState<View | null>(null);
  const [open, setOpen] = useState<'me' | 'bell' | 'menu' | 'switch' | 'ask' | 'unsent' | null>(null), [pops, setPops] = useState<Message[]>([]);
  const [said, setSaid] = useState<{ n: number; text: string } | null>(null);
  const seen = useRef<Set<number | string> | null>(null), path = usePath();
  const [offline, setOffline] = useState(false), [unsent, setUnsent] = useState(0);
  const [small, setSmall] = useState(menuKept.small), [thin, setThin] = useState(panelKept.small), [tip, setTip] = useState<{ words: string; y: number } | null>(null); // tip: the name of an icon, when the menu is small
  const load = useCallback(async () => {
    let m: Me; try { m = await ask('/api/me'); setOffline(false); } catch (e) { if ((e as Oops).status === 0) setOffline(true); throw e; }
    setOwner(m.id); if (waitingCalls().some((k) => k.who === m.id && !k.bad)) void sendKept(m.id);
    if (seen.current) { const fresh = m.messages.filter((x) => x.urgent && !seen.current!.has(x.id)); if (fresh.length) setPops((p) => [...p, ...fresh].slice(-3)); }
    seen.current = new Set([...(seen.current ?? []), ...m.messages.map((x) => x.id)]);
    setPops((p) => p.filter((x) => m.messages.some((y) => y.id === x.id)));
    setMe(m);
  }, []);
  useEffect(() => {
    void load().catch(() => {});
    let tick = 0;
    const again = () => { if (!document.hidden) void load().catch(() => {}); };
    const t = setInterval(() => {
      if (document.hidden) return;
      void load().catch(() => {});
      if (++tick % 2 === 0) window.dispatchEvent(new Event('auto-refresh'));
    }, 8000);
    const back = () => { if (!document.hidden) { void load().catch(() => {}); window.dispatchEvent(new Event('auto-refresh')); } };
    document.addEventListener('visibilitychange', back); window.addEventListener('focus', back); window.addEventListener('reload-me', again); window.addEventListener('online', again);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', back); window.removeEventListener('focus', back); window.removeEventListener('reload-me', again); window.removeEventListener('online', again); };
  }, [load]);
  useEffect(() => { void loadWords().catch(() => {}); const f = (e: Event) => setSaid({ n: Date.now(), text: (e as CustomEvent).detail }); window.addEventListener('toast', f); return () => window.removeEventListener('toast', f); }, []);
  useEffect(() => { if (!said) return; const t = setTimeout(() => setSaid(null), 4500); return () => clearTimeout(t); }, [said]);
  useEffect(() => { document.documentElement.dataset.night = String(me?.night ?? false); }, [me?.night]);
  const topSpot = path.split('/')[1] || '';
  useEffect(() => { setOpen(null); setTip(null); }, [path]);
  useEffect(() => { window.scrollTo(0, 0); }, [topSpot]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  // 2-minute inactivity lock: watches real user input and keeps the server timestamp fresh only while active.
  useEffect(() => {
    let lastAct = Date.now(), lastTouch = Date.now(), locked = false;
    const act = () => {
      const now = Date.now();
      lastAct = now;
      if (!locked && now - lastTouch > 45_000) {
        lastTouch = now;
        void ask('/api/pin/touch', {}).catch(() => {});
      }
    };
    const evs = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'] as const;
    evs.forEach((ev) => window.addEventListener(ev, act, { passive: true }));
    const timer = setInterval(() => {
      if (!locked && Date.now() - lastAct >= DOOR.pinLockAfter) {
        locked = true;
        void ask('/api/pin/lock', {}).catch(() => {}).finally(() => window.dispatchEvent(new Event('signed-out')));
      }
    }, 1000);
    return () => { evs.forEach((ev) => window.removeEventListener(ev, act)); clearInterval(timer); };
  }, []);

  if (!me) return <div className="wait full">One moment…</div>;
  const badge = (id: string) => {
    const c = me.counts;
    switch (id) {
      case 'team': return c.team;
      case 'pending': return c.pending ?? 0;
      case 'team-not-called': return c.notCalled ?? 0;
      case 'not-called': return c.myNotCalled ?? 0;
      case 'clients': return c.onboarded ?? 0;
      case 'duplicates': return c.duplicates ?? 0;
      case 'all-feedback': return c.feedback ?? 0;
      case 'notifications': return forView.length;
      default: return 0;
    }
  };
  const quietBadge = (id: string) => id === 'team-not-called' || id === 'not-called';
  const both = canSwitch(me.jobs), v: View = both ? (view ?? (saved.get() === 'work' ? 'work' : 'admin')) : firstView(me.jobs);
  const menu = menuFor(me.jobs, v), pages = menu.flatMap((s) => s.pages), first = pages[0]!;
  const spot = path.split('/')[1] || first.id, page = pages.find((p) => p.id === spot);
  const mine = me.messages.filter((m) => !m.admin), forView = v === 'admin' ? (both ? me.messages.filter((m) => m.admin) : me.messages) : mine;
  const other = both ? (v === 'admin' ? mine.length : me.messages.length - mine.length) : 0;
  const change = (n: View) => { saved.set(n); setView(n); setOpen(null); go('/' + menuFor(me.jobs, n)[0]!.pages[0]!.id); };
  const press: Press = async (m) => {
    setPops((p) => p.filter((x) => x.id !== m.id));
    if (!m.stays && !m.doneAt) { await ask(`/api/messages/${m.id}/done`, {}).catch(() => {}); void load().catch(() => {}); }
    if (m.page) { if (m.admin && v !== 'admin') { saved.set('admin'); setView('admin'); } go('/' + m.page); }
    setOpen(null);
  };
  const news = `${me.newest}/${forView.map((m) => m.id).join()}`, foldPanel = () => { panelKept.set(!thin); setThin(!thin); }, all = () => { go('/notifications'); setOpen(null); };
  const work = v === 'work', fold = () => { menuKept.set(!small); setSmall(!small); setTip(null); }, point = (words: string) => { const show = (e: { currentTarget: HTMLElement }) => { if (!small || window.innerWidth <= 900) return; const r = e.currentTarget.getBoundingClientRect(); setTip({ words, y: r.top + r.height / 2 }); }, hide = () => setTip(null); return { onMouseEnter: show, onFocus: show, onMouseLeave: hide, onBlur: hide }; };
  return (
    <div className={'shell has-dock' + (thin ? ' small-dock' : '') + (small ? ' small-menu' : '')}>
      <a href="#main-content" className="hide skip-link">Skip to content</a>
      <nav className={'side scroll auto' + (open === 'menu' ? ' out' : '') + (pages.length > 14 ? ' many' : '')} id="menu" aria-label="Menu" onScroll={() => setTip(null)}>
        <a href={'/' + first.id} className="brand" aria-label="FundRaiseo, my first page" onClick={(e) => { e.preventDefault(); go('/' + first.id); }}><img className="day" src="/logo-clear.webp" alt="" width="640" height="126" /><img className="night" src="/logo-night.webp" alt="" width="640" height="126" /><img className="mini" src="/icon-192.png" alt="" width="192" height="192" /></a>
        {menu.map((s, i) => <div key={s.name}><h2 className={'sec ' + (s.tone ?? '')}><span>{s.name}</span></h2>{s.pages.map((p, k) => (
          <a key={p.id} style={{ animationDelay: `${Math.min(0.5, 0.08 + (i * 4 + k) * 0.03)}s` }} href={'/' + p.id} className={'nv' + (p === page ? ' on' : '')} aria-current={p === page ? 'page' : undefined} {...point(badge(p.id) ? `${p.name}: ${badge(p.id)} waiting` : p.name)} onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); setTip(null); go('/' + p.id); setOpen(null); }}>
            <Icon n={p.icon} s={16} /><span className="nm">{p.name}</span>{badge(p.id) ? <i className={quietBadge(p.id) ? 'soft' : undefined}>{badge(p.id)}<span className="hide"> waiting</span></i> : null}</a>))}</div>)}
        <p className="build">Version {me.build}</p>
      </nav>
      <button type="button" className="fold" aria-controls="menu" aria-expanded={!small} aria-label={small ? 'Make the menu wide' : 'Make the menu small'} {...point('Make the menu wide')} onClick={fold}><Icon n={small ? 'chevron-right' : 'chevron-left'} s={15} w={2.4} /></button>
      {tip ? <div className="menu-tip" style={{ top: tip.y }} aria-hidden>{tip.words}</div> : null}
      <div className="top">
        <Find me={me} />
        <span className="grow" />
        {v === 'admin' && me.sync ? <SyncPill s={me.sync} /> : null}
        {both ? <div className="sw" role="group" aria-label="Which work now?">{(['work', 'admin'] as const).map((x) => <button key={x} type="button" className={x === v ? 'on' : ''} aria-pressed={x === v} onClick={() => x !== v && change(x)}>{x === 'work' ? 'My work' : 'Admin'}{x !== v && other ? <b>{other}</b> : null}</button>)}</div> : null}
        {work && me.jobs.includes('member') && me.jobs.includes('delight') ? <div className="labels">{(['member', 'delight'] as const).map((j) => <span key={j} className={j}><Icon n={j === 'member' ? 'phone' : 'hand-heart'} s={15} />{JOB_NAME[j]}</span>)}</div> : null}
        <button type="button" className="round tone" aria-label={me.night ? 'Light mode' : 'Dark mode'} title={me.night ? 'Light mode' : 'Dark mode'} onClick={async () => { const on = !me.night; document.documentElement.dataset.night = String(on); localStorage.setItem('fr_night', String(on)); await ask('/api/me/night', { on }).catch(() => {}); await load(); }}><Icon n={me.night ? 'sun' : 'moon'} s={16} /></button>
        <button type="button" className="round bell" aria-label={`Notifications: ${forView.length}`} title="Notifications" aria-expanded={open === 'bell'} onClick={() => { if (window.innerWidth > 1180) foldPanel(); else setOpen(open === 'bell' ? null : 'bell'); }}><Icon n="bell" s={16} />{forView.length ? <u>{forView.length}</u> : null}</button>
        <button type="button" className="me" aria-expanded={open === 'me'} onClick={() => setOpen(open === 'me' ? null : 'me')}><Face name={me.name} s={30} /><span className="wide-only">{me.name}<small>{both ? (v === 'admin' ? 'Admin' : 'My work') : me.jobs.length > 1 ? 'Two jobs' : JOB_NAME[me.jobs[0]!]}</small></span></button>
      </div>
      <main id="main-content" className="work" tabIndex={-1}>
        <div className="work-in">
          {offline ? <div className="ice" role="status"><Icon n="wifi-off" s={20} /><span><b>No internet.</b> What you save now waits on this phone and goes out by itself.</span></div> : null}
          {me.frozen.on ? <div className="ice" role="status"><Icon n="snowflake" s={20} /><span><b>Everything is frozen</b> by {me.frozen.by}. New leads wait at the door.</span></div> : null}
          {pageFor({ spot, rest: path.split('/').slice(2), me, view: v, inMenu: !!page, reload: load, open: forView, news, press }) ?? (page ? <Soon page={page} me={me} view={v} practice={practice} askMore={() => setOpen('ask')} /> : <Lost home={first} />)}
        </div>
      </main>
      <aside className="dock" aria-label="Notifications">{thin ? <button type="button" className="dock-thin" aria-label={`Show the notifications: ${forView.length}`} title="Notifications" onClick={foldPanel}><Icon n="chevron-left" s={15} w={2.4} /><Icon n="bell" s={17} />{forView.length ? <u>{forView.length}</u> : null}</button> : <Panel key={v} view={v} open={forView} news={news} press={press} all={all} fold={foldPanel} />}</aside>

      <Bottom jobs={me.jobs} view={v} spot={spot} more={() => setOpen(open === 'menu' ? null : 'menu')} />
      {open === 'bell' ? <><button type="button" className="away" aria-label="Close" onClick={() => setOpen(null)} /><div className="card drop bell-drop"><Panel key={v} view={v} open={forView} news={news} press={press} all={all} /></div></> : null}
      {open === 'menu' ? <button type="button" className="away dark" aria-label="Close the menu" onClick={() => setOpen(null)} /> : null}
      {open === 'me' ? <><button type="button" className="away" aria-label="Close" onClick={() => setOpen(null)} /><MyMenu me={me} leave={async () => { if (!(await leave(me.id))) { setUnsent(waitingCalls().filter((k) => k.who === me.id).length); setOpen('unsent'); } }} askMore={() => setOpen('ask')} /></> : null}
      {open === 'unsent' ? <PopUp close={() => setOpen(null)} label="Not sent yet"><div className="mid"><Icon n="wifi-off" s={42} w={1.6} c="gold" /><h2><Accent t={`${unsent} ${unsent === 1 ? 'call was' : 'calls were'} not sent`} /></h2><p className="sub">Sign out now, and they are lost.<br />Wait for the internet, and they go out.</p><div className="row center"><Btn onClick={() => setOpen(null)}>I wait</Btn><Btn kind="no" onClick={() => void leave(me.id, true)}>Sign out anyway</Btn></div></div></PopUp> : null}
      {open === 'ask' ? <AskMore close={() => setOpen(null)} reload={load} /> : null}
      <div className="pops" aria-live="polite">{said ? <div key={said.n} className="popmsg green said"><Icon n="circle-check" s={20} /><div><b>{said.text}</b></div></div> : null}{pops.map((m) => <div key={m.id} className={'popmsg ' + m.tone}><Icon n={m.icon} s={20} /><div><b>{m.title}</b><span>{m.body}</span></div><button type="button" onClick={() => press(m)}>{m.action}</button><button type="button" className="x" aria-label="Hide" onClick={() => setPops((p) => p.filter((x) => x.id !== m.id))}><Icon n="x" s={16} /></button></div>)}</div>
    </div>
  );
}

function MyMenu({ me, leave, askMore }: { me: Me; leave: () => Promise<void>; askMore: () => void }) {
  const canAsk = me.jobs.includes('member') && !me.jobs.includes('delight');
  return (
    <div className="card drop me-drop">
      <div className="who"><Face name={me.name} s={38} /><div><b>{me.name}</b><small>{me.jobs.map((j) => JOB_NAME[j]).join(' + ')}</small></div></div>
      {canAsk ? me.askedForMore ? <div className="ask-row"><Icon n="hourglass" s={20} />The Admin looks at your wish</div> : <button type="button" className="ask-row" onClick={askMore}><Icon n="hand-heart" s={21} />Ask for Customer Delight</button> : null}
      <button type="button" className="line" onClick={() => go('/get-app')}><Icon n="smartphone" s={19} />Put it on your phone</button>
      <button type="button" className="line" onClick={() => go('/my-keys')}><Icon n="key-round" s={19} />Password and PIN</button>
      <button type="button" className="line" onClick={async () => { await ask('/api/pin/lock', {}).catch(() => {}); window.dispatchEvent(new Event('signed-out')); }}><Icon n="lock" s={19} />Lock now</button>
      <button type="button" className="line" onClick={leave}><Icon n="log-out" s={19} c="red" />Sign out</button>
    </div>
  );
}

function AskMore({ close, reload }: { close: () => void; reload: () => Promise<void> }) {
  const [note, setNote] = useState(''), [sent, setSent] = useState(false); const { busy, bad, run } = useWork();
  if (sent) return <PopUp close={close} label="Sent"><div className="mid"><Icon n="hourglass" s={46} w={1.6} c="gold" /><h2><Accent t="Sent to the Admin" /></h2><p className="sub">When the answer is yes,<br />your new pages appear by themselves.</p><Btn onClick={close}>Good</Btn></div></PopUp>;
  return <PopUp close={close} label="Ask for Customer Delight"><form className="mid" onSubmit={(e) => { e.preventDefault(); void run(async () => { await ask('/api/me/ask-more', { note }); setSent(true); await reload(); }); }}>
    <Icon n="hand-heart" s={46} w={1.6} c="purple" /><h2><Accent t="Ask for Customer Delight" /></h2><p className="sub">You would help clients grow:<br />Roadshows and Investor MIS.</p><Bad e={bad} />
    <div className="box"><label htmlFor="why">A note for the Admin</label><div className="inp"><input id="why" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} autoFocus placeholder="I want to run Roadshows too." /></div></div>
    <div className="row center"><Btn submit busy={busy}><Icon n="send" s={15} />Ask</Btn><Btn kind="white" onClick={close}>Not now</Btn></div></form></PopUp>;
}

function Soon({ page, me, view, practice, askMore }: { page: Page; me: Me; view: View; practice: boolean; askMore: () => void }) {
  return <><header className="head"><div><h1><Accent t={page.name} /></h1><p>{page.note}</p></div></header>
    <div className="card soon"><span className="soon-ic"><Icon n={page.icon} s={38} w={1.5} /></span><h2>This page comes in stage {page.stage}</h2><p>Today you see its place in the menu.</p></div>
    {practice ? <div className="card tips"><h2>What you can try now</h2><ul>
      {view === 'admin' ? <>
        <li><Icon n="users" /><span><b>Team &amp; access:</b> {me.counts.team ? 'somebody is waiting for your yes.' : 'change what a person can do.'}</span><Btn small kind="white" onClick={() => go('/team')}>Open</Btn></li>
        <li><Icon n="snowflake" /><span><b>Freeze:</b> on the page Syncs. Only Admins have it.</span></li></> : null}
      {view === 'work' && me.jobs.includes('member') && !me.jobs.includes('delight') && !me.askedForMore ? <li><Icon n="hand-heart" /><span><b>Ask for a second job:</b> Customer Delight. Then sign in as Asha and say yes.</span><Btn small kind="white" onClick={askMore}>Ask</Btn></li> : null}
      <li><Icon n="moon" /><span><b>Dark mode:</b> the moon at the top.</span></li>
      <li><Icon n="key-round" /><span><b>Password and phone:</b> press your name at the top right.</span></li>
    </ul></div> : null}</>;
}
const Lost = ({ home }: { home: Page }) => <div className="card soon"><span className="soon-ic"><Icon n="lock" s={38} w={1.5} /></span><h2>This page is not in your menu</h2><p>Maybe it belongs to another job.</p><Btn onClick={() => go('/' + home.id)}>Go to {home.name}</Btn></div>;
