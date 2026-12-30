// Picture book: the Admin's main pages. Dashboard, Pending leads, Leads, Not called yet, Onboarded clients, Call log, Rejected leads.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { COLOURS, waited, type Colour, type Result } from '../../shared/calls.ts';
import { NO_WHYS, phaseOf, PHASES, type Phase } from '../../shared/clients.ts';
import { showPhone } from '../../shared/door.ts';
import { indiaDay, lc } from '../../shared/days.ts';
import { ask, go, useWork } from './lib.ts';
import { Accent, Bad, Box, Btn, Card, Face, Head, HotBtn, Icon, Pick, Pill, PopUp, Say } from './parts.tsx';
import { Backlog, changed, Code, Colour1, dayText, Empty, lineWhen, nowDay, ResultPill, Select, Stat, Table, Tabs, toast, useData, useWords, Wait, when, Who, type Line } from './common.tsx';
import type { Me } from './Shell.tsx';
import { isPhone } from './offline.ts';

export type Member = { id: number; name: string; away: boolean; open: number; free: boolean };
export const useMembers = () => useData<{ members: Member[] }>('/api/members').data?.members ?? [];
/** "Who will call?" The least busy one is picked if nobody is pressed. */
export function WhoCalls({ value, set, name }: { value: number | null; set: (id: number | null) => void; name: string }) {
  const all = useMembers();
  return <><span className="lab">Who will call {name}?</span><div className="row results" role="radiogroup" aria-label={`Who will call ${name}?`}><Pick radio on={value === null} set={() => set(null)}>Pick for me (least busy)</Pick>{all.map((m) => <Pick radio key={m.id} on={value === m.id} set={() => set(m.id)}>{m.name} <small>{m.away ? 'away' : m.open}</small></Pick>)}</div></>;
}
export const Pages = ({ page, pages, set }: { page: number; pages: number; set: (n: number) => void }) => (pages > 1 ? <div className="row center pages"><Btn small kind="white" off={page === 0} onClick={() => set(page - 1)}><Icon n="chevron-left" s={14} />Newer</Btn><span className="mut">Page {page + 1} of {pages}</span><Btn small kind="white" off={page + 1 >= pages} onClick={() => set(page + 1)}>Older<Icon n="chevron-right" s={14} /></Btn></div> : null);

// ---------------- the dashboard
type Chip = { id: number; name: string; n: number };
type Dash = {
  today: string; period: string; from: string; to: string; day: string;
  waiting: Record<'asked' | 'review' | 'people' | 'twins' | 'match' | 'bad' | 'quiet' | 'roadshows', number>;
  counts: Record<'all' | 'reached' | 'called' | 'clients' | 'open' | 'review' | 'rejected' | 'notCalled' | 'callsToday' | 'callsPeriod' | 'callsAll' | 'joinedToday' | 'joinedPeriod', number>;
  memberChips: { called: Chip[]; calls: Chip[]; joined: Chip[]; notCalled: Chip[] };
  backlog: Record<Colour, number>;
  sources: { source: string; name: string; forms: number; leads: number; onPlatform: number; joined: number }[];
  busy: { id: number; name: string; jobs: string[]; away: boolean; most: number; leads: number; late: number; callsToday: number; freshToday: number; roadshows: number }[];
  pipeline: { code: string; n: number }[];
  lastCalls: { id: number; at: string; result: string | null; note: string; who: string; leadId: number; code: string; name: string; nextOn: string | null; status: string }[];
};
const hello = () => { const n = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }).format(new Date())); return n < 12 ? 'Good morning' : n < 17 ? 'Good afternoon' : 'Good evening'; };
export function Dashboard({ me, tab }: { me: Me; tab: string }) {
  const more = tab === 'more';
  const [period, setPeriod] = useState<'today' | '7' | '30' | 'all' | 'custom'>('today');
  const [from, setFrom] = useState(nowDay()), [to, setTo] = useState(nowDay()), [pickOpen, setPickOpen] = useState(false);
  const customLabel = period === 'custom' ? (from === to ? dayText(from) : `${from.slice(8)}/${from.slice(5, 7)}–${to.slice(8)}/${to.slice(5, 7)}`) : 'Custom';
  return <>
    <header className="dash-bar">
      <div className="dash-bar-left">
        <h1><Accent t={`${hello()}, ${me.name}`} /></h1>
        <div className="sw" role="tablist" aria-label="Dashboard view">
          <button type="button" role="tab" aria-selected={!more} className={!more ? 'on' : ''} onClick={() => go('/dashboard')}>Overview</button>
          <button type="button" role="tab" aria-selected={more} className={more ? 'on' : ''} onClick={() => go('/dashboard/more')}>More</button>
        </div>
      </div>
      <div className="dash-bar-right">
        {!more ? <div className="dash-period">
          <div className="sw" role="group" aria-label="Period">
            {([['today', 'Today'], ['7', '7d'], ['30', '30d'], ['all', 'All']] as const).map(([k, w]) => (
              <button key={k} type="button" aria-pressed={period === k} className={period === k ? 'on' : ''} onClick={() => { setPeriod(k); setPickOpen(false); }}>{w}</button>
            ))}
            <button type="button" aria-pressed={period === 'custom'} aria-expanded={pickOpen} className={period === 'custom' ? 'on' : ''} onClick={() => setPickOpen((o) => !o)}>{customLabel}</button>
          </div>
          {pickOpen ? <>
            <button type="button" className="away" aria-label="Close calendar" onClick={() => setPickOpen(false)} />
            <div className="card dash-cal-pop" role="dialog" aria-label="Pick a custom date range">
              <label><span>From</span><input type="date" aria-label="From date" value={from} max={nowDay()} onChange={(e) => { const v = e.target.value; if (!v) return; setFrom(v); if (v > to) setTo(v); }} /></label>
              <label><span>To</span><input type="date" aria-label="To date" value={to} min={from} max={nowDay()} onChange={(e) => { const v = e.target.value; if (v) setTo(v); }} /></label>
              <div className="row between"><Btn small kind="white" onClick={() => setPickOpen(false)}>Cancel</Btn><Btn small onClick={() => { setPeriod('custom'); setPickOpen(false); }}>Apply</Btn></div>
            </div>
          </> : null}
        </div> : null}
        <Btn small onClick={() => go('/add-lead')}><Icon n="plus" s={14} />Add a lead</Btn>
      </div>
    </header>
    {more ? <More /> : <Overview period={period} from={from} to={to} />}
  </>;
}
function Overview({ period, from, to }: { period: 'today' | '7' | '30' | 'all' | 'custom'; from: string; to: string }) {
  const [day, setDay] = useState(nowDay());
  const qs = period === 'custom' ? `period=custom&from=${from}&to=${to}` : `period=${period}&day=${day}`;
  const { data: d, bad } = useData<Dash>(`/api/admin/dashboard?${qs}`), { say } = useWords(); if (!d) return <Wait bad={bad} />;
  const w = d.waiting, s = (n: number, one: string, many: string) => (n === 1 ? one : many), tiles = [[w.asked, s(w.asked, 'new lead', 'new leads'), 'pending', 'hourglass'], [w.review, s(w.review, 'client to check', 'clients to check'), 'clients/review', 'star'], [w.roadshows, s(w.roadshows, 'Roadshow to give', 'Roadshows to give'), 'roadshows/asked', 'presentation'], [w.twins + w.bad, s(w.twins + w.bad, 'duplicate', 'duplicates'), 'duplicates', 'copy'], [w.match, s(w.match, 'Platform Match', 'Platform Matches'), 'duplicates/platform', 'rocket'], [w.quiet, s(w.quiet, 'quiet client', 'quiet clients'), 'clients/quiet', 'moon'], [w.people, s(w.people, 'access request', 'access requests'), 'team', 'door-open']] as [number, string, string, string][];
  const pName = period === 'custom' ? (d.from === d.to ? dayText(d.from) : `${dayText(d.from)} – ${dayText(d.to)}`) : period === 'today' ? 'today' : period === 'all' ? 'all time' : `last ${period} days`;
  const srcTot = d.sources.reduce((a, x) => ({ forms: a.forms + x.forms, leads: a.leads + x.leads, onPlatform: a.onPlatform + x.onPlatform, joined: a.joined + x.joined }), { forms: 0, leads: 0, onPlatform: 0, joined: 0 });
  const maxPipe = Math.max(1, ...d.pipeline.map((x) => x.n));
  const chips = (list: Chip[], to: (id: number) => string) => list.length ? <div className="member-chips">{list.map((c) => <button key={c.id} type="button" onClick={(e) => { e.stopPropagation(); go(to(c.id)); }}>{c.name} {c.n}</button>)}</div> : null;
  return <>
    <Card c="waiting"><h2>Waiting for you</h2><div className="wait-tiles seven">{tiles.map(([n, t, to, icon]) => <button key={to} type="button" className={n ? 'on' : ''} onClick={() => go('/' + to)}><Icon n={icon} s={16} /><b>{n}</b><span>{t}</span></button>)}</div></Card>
    <div className="stats">
      <Stat k="All leads" n={d.counts.all} s={`${d.counts.open} open · ${d.counts.review} waiting · ${d.counts.clients} clients · ${d.counts.rejected} rejected`} to="/leads/all" />
      <div className="card stat can" role="button" tabIndex={0} onClick={() => go('/leads')} onKeyDown={(e) => e.key === 'Enter' && go('/leads')}><span className="k">Leads we called</span><b>{d.counts.called}</b><small>{d.counts.reached} of them answered</small>{chips(d.memberChips.called, (id) => `/call-log?who=${id}`)}</div>
      <div className="card stat can" role="button" tabIndex={0} onClick={() => go('/call-log')} onKeyDown={(e) => e.key === 'Enter' && go('/call-log')}><span className="k">Calls ({pName})</span><b>{d.counts.callsPeriod}</b><small>{d.counts.callsAll} all calls</small>{chips(d.memberChips.calls, (id) => `/call-log?who=${id}`)}</div>
      <div className="card stat can green" role="button" tabIndex={0} onClick={() => go('/clients')} onKeyDown={(e) => e.key === 'Enter' && go('/clients')}><span className="k">Joined ({pName})</span><b>{d.counts.joinedPeriod}</b><small>{d.counts.review} waiting for your yes</small>{chips(d.memberChips.joined, (id) => `/leads/onboarded?owner=${id}`)}</div>
      <div className="card stat can purple" role="button" tabIndex={0} onClick={() => go('/team-not-called')} onKeyDown={(e) => e.key === 'Enter' && go('/team-not-called')}><span className="k">Not called yet</span><b>{d.counts.notCalled}</b><small>first call waiting</small>{chips(d.memberChips.notCalled, (id) => `/leads?colour=new&owner=${id}`)}</div>
    </div>
    <Backlog title="Calls waiting" n={d.counts.open} unit="whole team" list={d.backlog} pick={(c) => c && go(`/leads?colour=${c}`)} />
    <div className="two">
      <Card><h2>Source quality</h2><div className="tbl-fit"><table><thead><tr><th>From</th><th className="r">Leads</th><th className="r">Platform</th><th className="r">Clients</th><th>%</th></tr></thead><tbody>{d.sources.map((x) => { const p = Math.round((x.onPlatform / Math.max(1, x.leads)) * 100); return <tr key={x.source} className="can" onClick={() => go(`/leads?source=${x.source}`)}><td><b>{x.name}</b></td><td className="r">{x.leads}</td><td className="r">{x.onPlatform}</td><td className="r">{x.joined}</td><td><span className="pct-cell"><span className="mini-bar"><i style={{ width: p + '%' }} /></span><b>{p}%</b></span></td></tr>; })}
        <tr className="tot-row"><td><b>Total</b></td><td className="r"><b>{srcTot.leads}</b></td><td className="r"><b>{srcTot.onPlatform}</b></td><td className="r"><b>{srcTot.joined}</b></td><td><span className="pct-cell"><span className="mini-bar"><i style={{ width: Math.round((srcTot.onPlatform / Math.max(1, srcTot.leads)) * 100) + '%' }} /></span><b>{Math.round((srcTot.onPlatform / Math.max(1, srcTot.leads)) * 100)}%</b></span></td></tr></tbody></table></div></Card>
      <Card><h2>Team capacity</h2><div className="tbl-fit tbl-scroll"><table><thead><tr><th>Member</th><th className="r">Open</th><th className="r">Late</th><th className="r">Calls</th><th>Today / max</th></tr></thead><tbody>{d.busy.map((b) => { const cap = Math.max(1, b.most || 15), pct = Math.min(100, Math.round((b.freshToday / cap) * 100)); return <tr key={b.id} className="can" onClick={() => go(`/team/person/${b.id}`)}><td><Who name={b.name} sub={b.away ? 'away' : undefined} /></td><td className="r">{b.jobs.includes('member') ? b.leads : '-'}</td><td className="r">{b.jobs.includes('member') ? (b.late ? <b className="red">{b.late}</b> : 0) : '-'}</td><td className="r">{b.callsToday}</td><td>{b.jobs.includes('member') ? <span className="pct-cell"><span className="cap-bar"><i style={{ width: pct + '%' }} /></span>{b.freshToday}/{b.most || 15}</span> : `${b.roadshows} rs`}</td></tr>; })}</tbody></table></div></Card>
    </div>
    <div className="two">
      <Card><div className="row between"><h2>Pipeline by status</h2><button type="button" className="link" onClick={() => go('/leads')}>Open leads</button></div>
        <div className="pipe-bars">{d.pipeline.map((x) => <button key={x.code} type="button" className="pipe-bar" onClick={() => go(`/leads?result=${x.code}`)}><span>{x.code === 'new' ? 'No call yet' : say('results', x.code)}</span><span className="mini-bar"><i style={{ width: `${Math.max(2, (x.n / maxPipe) * 100)}%` }} /></span><b>{x.n}</b></button>)}</div></Card>
      <Card><div className="row between"><h2>Last calls</h2><div className="row"><input className="day-pill" type="date" aria-label="Pick a day for last calls" value={day} max={nowDay()} onChange={(e) => setDay(e.target.value)} /><button type="button" className="link" onClick={() => go('/call-log')}>See all</button></div></div>
        {d.lastCalls.length ? <div className="dash-calls">{d.lastCalls.map((c) => <button key={c.id} type="button" className="dash-call" onClick={() => go(c.status === 'client' ? `/client/${c.leadId}` : `/lead/${c.leadId}`)}><span className="grow"><b>{c.who} → {c.name}</b> <ResultPill r={c.result} /><small>{c.note || 'No note'}{c.nextOn ? ` · Next: ${dayText(c.nextOn)}` : ''}</small></span><small>{when(c.at, true)}</small></button>)}</div> : <div className="empty-mini"><Icon n="phone" s={22} w={1.6} /><span>No calls on this day.</span></div>}</Card>
    </div></>;
}
type MoreT = { days: { d: string; calls: number; fresh: number }[]; step: 'day' | 'month'; from?: string; to?: string; funnel: Record<'all' | 'reached' | 'platform' | 'papers' | 'clients' | 'open' | 'rejected', number>; members: { id: number; name: string; colours: Partial<Record<Colour, number>>; late: number; calls: number; joined: number }[]; first: Line[] };
function More() {
  const [days, set] = useState<'7' | '30' | 'all' | 'custom'>('7');
  const [from, setFrom] = useState(nowDay()), [to, setTo] = useState(nowDay()), [pickOpen, setPickOpen] = useState(false);
  const qs = days === 'custom' ? `days=custom&from=${from}&to=${to}` : `days=${days}`;
  const { data: d, bad } = useData<MoreT>(`/api/admin/more?${qs}`); if (!d) return <Wait bad={bad} />;
  const f = d.funnel, steps: [string, number][] = [['All leads', f.all], ['We reached', f.reached], ['On FundRaiseo', f.platform], ['Papers are in', f.papers], ['Onboarded', f.clients]];
  const span = days === 'custom' ? (from === to ? dayText(from) : `${from.slice(8)}/${from.slice(5, 7)}–${to.slice(8)}/${to.slice(5, 7)}`) : days === 'all' ? 'all time' : `last ${days} days`;
  const customLabel = days === 'custom' ? (from === to ? dayText(from) : `${from.slice(8)}/${from.slice(5, 7)}–${to.slice(8)}/${to.slice(5, 7)}`) : 'Custom';
  const tot = Math.max(1, f.all), C = 2 * Math.PI * 36, sOpen = (f.open / tot) * C, sCli = (f.clients / tot) * C, sRej = (f.rejected / tot) * C;
  const totalCalls = d.days.reduce((a, x) => a + x.calls, 0), avgCalls = d.days.length ? (totalCalls / d.days.length).toFixed(totalCalls >= d.days.length ? 0 : 1) : '0';
  return <>
    <Card c="more-hero">
      <div className="ring-panel">
        <div className="ring-box">
          <svg viewBox="0 0 96 96" role="img" aria-label={`${f.open} open, ${f.clients} clients, ${f.rejected} rejected`}>
            <circle cx="48" cy="48" r="36" fill="none" stroke="var(--line)" strokeWidth="11" />
            {f.open ? <circle cx="48" cy="48" r="36" fill="none" stroke="#7c3aed" strokeWidth="11" strokeDasharray={`${sOpen} ${C}`} strokeDashoffset={0} /> : null}
            {f.clients ? <circle cx="48" cy="48" r="36" fill="none" stroke="#059669" strokeWidth="11" strokeDasharray={`${sCli} ${C}`} strokeDashoffset={-sOpen} /> : null}
            {f.rejected ? <circle cx="48" cy="48" r="36" fill="none" stroke="#94a3b8" strokeWidth="11" strokeDasharray={`${sRej} ${C}`} strokeDashoffset={-(sOpen + sCli)} /> : null}
          </svg>
          <div className="ring-mid"><b>{f.all}</b><span>leads</span></div>
        </div>
        <div className="ring-legend">
          <h2>Where are our leads?</h2>
          <div><i style={{ background: '#7c3aed' }} /><b>{f.open}</b><span>open</span><small className="pct-badge">{Math.round((f.open / tot) * 100)}%</small></div>
          <div><i style={{ background: '#059669' }} /><b>{f.clients}</b><span>clients</span><small className="pct-badge">{Math.round((f.clients / tot) * 100)}%</small></div>
          <div><i style={{ background: '#94a3b8' }} /><b>{f.rejected}</b><span>rejected</span><small className="pct-badge">{Math.round((f.rejected / tot) * 100)}%</small></div>
        </div>
      </div>
      <div className="area-panel">
        <div className="row between"><div className="area-title"><h2>Calls trend</h2><span className="mut">{totalCalls} in {span} · Avg <b>{avgCalls}/{d.step === 'month' ? 'mo' : 'day'}</b></span></div>
          <div className="dash-period">
            <div className="sw">{([['7', '7d'], ['30', '30d'], ['all', 'All']] as const).map(([k, w]) => <button key={k} type="button" aria-pressed={days === k} className={days === k ? 'on' : ''} onClick={() => { set(k); setPickOpen(false); }}>{w}</button>)}<button type="button" aria-pressed={days === 'custom'} aria-expanded={pickOpen} className={days === 'custom' ? 'on' : ''} onClick={() => setPickOpen((o) => !o)}>{customLabel}</button></div>
            {pickOpen ? <><button type="button" className="away" aria-label="Close calendar" onClick={() => setPickOpen(false)} /><div className="card dash-cal-pop" role="dialog" aria-label="Pick a custom date range"><label><span>From</span><input type="date" aria-label="From date" value={from} max={nowDay()} onChange={(e) => { const v = e.target.value; if (!v) return; setFrom(v); if (v > to) setTo(v); }} /></label><label><span>To</span><input type="date" aria-label="To date" value={to} min={from} max={nowDay()} onChange={(e) => { const v = e.target.value; if (v) setTo(v); }} /></label><div className="row between"><Btn small kind="white" onClick={() => setPickOpen(false)}>Cancel</Btn><Btn small onClick={() => { set('custom'); setPickOpen(false); }}>Apply</Btn></div></div></> : null}
          </div>
        </div>
        <Chart days={d.days} step={d.step} />
      </div>
    </Card>
    <div className="two even"><Card><h2>From hello to client</h2><div className="funnel">{steps.map(([k, n]) => { const pct = Math.round((n / tot) * 100); return <div key={k} className="funnel-row"><span>{k}</span><span className="mini-bar"><i style={{ width: `${Math.max(1, pct)}%` }} /></span><b>{n}</b><small className="pct-badge">{pct}%</small></div>; })}</div></Card>
      <Card><div className="row between"><h2>Call these first</h2><button type="button" className="link" onClick={() => go('/leads/late')}>See all</button></div>{d.first.length ? <table><tbody>{d.first.map((l) => <tr key={l.id} className="can" onClick={() => go(`/lead/${l.id}`)}><td><b>{l.name}</b></td><td className="mut">{l.owner}</td><td className="r">{lineWhen(l)}</td></tr>)}</tbody></table> : <p className="mut">Nobody is late.</p>}</Card></div>
    <h2 className="mini">How is each member doing?</h2><div className="card list scroll auto"><table><thead><tr><th>Member</th><th className="r">Not called</th><th className="r">Quiet</th><th className="r">Green</th><th className="r">Amber</th><th className="r">Red</th><th className="r">Late</th><th className="r">Calls, {span}</th><th className="r">Joined, {span}</th></tr></thead><tbody>{d.members.map((m) => <tr key={m.id}><td><button type="button" className="cell-btn" onClick={() => go(`/leads?owner=${m.id}`)}><Who name={m.name} /></button></td>{COLOURS.map((c) => <td key={c} className="r"><button type="button" className="cell-btn" onClick={() => go(`/leads?owner=${m.id}&colour=${c}`)}>{m.colours[c] ?? 0}</button></td>)}<td className="r"><button type="button" className="cell-btn" onClick={() => go(`/leads/late?owner=${m.id}`)}>{m.late ? <span className="red">{m.late}</span> : 0}</button></td><td className="r"><button type="button" className="cell-btn" onClick={() => go(`/call-log?who=${m.id}`)}>{m.calls}</button></td><td className="r"><button type="button" className="cell-btn" onClick={() => go(`/leads/onboarded?owner=${m.id}`)}>{m.joined}</button></td></tr>)}</tbody></table></div></>;
}
/** Smooth gradient area chart for calls + gold markers for new leads, with hover readout and accessible table view. */
function Chart({ days, step }: { days: MoreT['days']; step: 'day' | 'month' }) {
  const [on, setOn] = useState<number | null>(null), [table, setTable] = useState(false);
  const top = Math.max(4, ...days.map((d) => Math.max(d.calls, d.fresh)));
  const round = [4, 6, 8, 10, 20, 30, 40, 50, 60, 80, 100, 150, 200, 300, 400, 500, 800, 1000, 2000, 5000, 10000].find((n) => n >= top) ?? top;
  const W = 620, H = 172, L = 32, R = 16, T = 14, B = 24;
  const spanX = W - L - R, spanY = H - T - B;
  const xAt = (i: number) => (days.length <= 1 ? L + spanX / 2 : L + (i / (days.length - 1)) * spanX);
  const yAt = (n: number) => T + spanY - (n / round) * spanY;
  const smooth = (pts: [number, number][]) => {
    if (!pts.length) return '';
    if (pts.length === 1) return `M${pts[0]![0]} ${pts[0]![1]}`;
    let d = `M${pts[0]![0]} ${pts[0]![1]}`;
    for (let i = 1; i < pts.length; i++) {
      const [px, py] = pts[i - 1]!, [cx, cy] = pts[i]!, mx = (px + cx) / 2;
      d += ` C${mx} ${py}, ${mx} ${cy}, ${cx} ${cy}`;
    }
    return d;
  };
  const callPts = days.map((d, i) => [xAt(i), yAt(d.calls)] as [number, number]);
  const freshPts = days.map((d, i) => [xAt(i), yAt(d.fresh)] as [number, number]);
  const lineD = smooth(callPts), areaD = callPts.length ? `${lineD} L${callPts[callPts.length - 1]![0]} ${H - B} L${callPts[0]![0]} ${H - B} Z` : '';
  const freshD = smooth(freshPts);
  const name = (d: string) => (step === 'month' ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' }) : new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: days.length <= 7 ? 'short' : undefined, day: 'numeric', month: 'short', timeZone: 'UTC' }));
  const every = Math.max(1, Math.ceil(days.length / 7)), o = on === null ? null : days[on];
  return <><div className="row keys"><span className="key calls">Calls</span><span className="key fresh">New leads</span><span className="grow" /><span className="mut read">{o ? <><b>{name(o.d)}</b>: {o.calls} calls, {o.fresh} new</> : 'Hover a point to read'}</span><button type="button" className="link" onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show table'}</button></div>
    {table ? <Table head={[step === 'month' ? 'Month' : 'Day', 'Calls', 'New leads']} rows={[...days].reverse().map((d) => ({ key: d.d, cells: [name(d.d), d.calls, d.fresh] }))} />
      : <svg className="chart area-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Calls and new leads trend" onMouseLeave={() => setOn(null)}>
        <defs><linearGradient id="frArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#7c3aed" stopOpacity="0.34" /><stop offset="100%" stopColor="#7c3aed" stopOpacity="0.02" /></linearGradient></defs>
        {[0, round / 2, round].map((n) => <g key={n}><line x1={L} x2={W - R} y1={yAt(n)} y2={yAt(n)} /><text x={L - 7} y={yAt(n) + 4} textAnchor="end">{n}</text></g>)}
        {areaD ? <path d={areaD} fill="url(#frArea)" /> : null}
        {lineD ? <path d={lineD} fill="none" stroke="#7c3aed" strokeWidth="2.6" strokeLinecap="round" /> : null}
        {days.some((x) => x.fresh > 0) ? <path d={freshD} fill="none" stroke="#d97706" strokeWidth="2" strokeDasharray="4 3" strokeLinecap="round" /> : null}
        {days.map((d, i) => {
          const cx = xAt(i), cy = yAt(d.calls), bw = days.length <= 1 ? spanX : spanX / (days.length - 1);
          return <g key={d.d} onMouseEnter={() => setOn(i)}>
            <rect className="hit" x={cx - bw / 2} y={0} width={bw} height={H - B} />
            {on === i ? <line x1={cx} x2={cx} y1={T} y2={H - B} stroke="#7c3aed" strokeDasharray="3 3" strokeOpacity="0.45" /> : null}
            {days.length <= 14 || on === i ? <circle cx={cx} cy={cy} r={on === i ? 5 : 3.2} fill="#7c3aed" stroke="var(--surface)" strokeWidth="1.5" /> : null}
            {d.fresh > 0 && (days.length <= 14 || on === i) ? <circle cx={cx} cy={yAt(d.fresh)} r={on === i ? 4.5 : 3} fill="#d97706" stroke="var(--surface)" strokeWidth="1.5" /> : null}
            {i % every === 0 || i === days.length - 1 ? <text x={cx} y={H - 6} textAnchor="middle">{name(d.d)}</text> : null}
          </g>;
        })}
      </svg>}</>;
}

// ---------------- pending leads
type Asked = { id: number; name: string; company: string; phone: string | null; email: string | null; source: string; about: string; since: string; by: string | null; known: { id: number; name: string; owner: string | null; status: string } | null };
export function Pending() {
  const { data, bad } = useData<{ list: Asked[] }>('/api/admin/pending'); if (!data) return <Wait bad={bad} />;
  return <><Head title="Pending leads" sub="New people the team wants to add" />{data.list.length ? <div className="col">{data.list.map((l) => <OneAsked key={l.id} l={l} />)}</div> : <Empty icon="hourglass" title="Nobody waits">When the team adds somebody new, you say yes or no here.</Empty>}
    <div className="card hintcard"><Icon n="search" s={23} c="purple" /><p>The app looks first. If we already know this phone or email, it tells you <b>before you say yes</b>.</p></div></>;
}
function OneAsked({ l }: { l: Asked }) {
  const { say } = useWords(), [owner, setOwner] = useState<number | null>(null), [no, setNo] = useState(false), [why, setWhy] = useState(''), [note, setNote] = useState(''); const { busy, bad, run } = useWork(), first = l.name.split(' ')[0]!;
  return <Card c="request"><div className="req-top"><Face name={l.name} s={44} /><div className="grow"><h2>{no ? `Why not ${first}?` : l.name}</h2><p className="mut">{[l.company, l.phone && showPhone(l.phone), l.email].filter(Boolean).join(' · ')}</p><p className="mut">Sent by {l.by ?? 'the app'}, {lc(when(l.since))} · from {say('sources', l.source)}</p></div><Pill tone="A">Waiting</Pill></div>
    {l.known ? <Say tone="R" icon="copy">We know this person already: {l.known.name}{l.known.owner ? `, with ${l.known.owner}` : ''}. <button type="button" className="link" onClick={() => go(`/lead/${l.known!.id}`)}>Look</button></Say> : <Say tone="G" icon="circle-check">We looked: nobody else has this phone or email.</Say>}{l.about ? <p className="quote">“{l.about}”</p> : null}
    {no ? <form onSubmit={(e) => { e.preventDefault(); void run(async () => { await ask(`/api/admin/pending/${l.id}/no`, { why, note }); toast(`${l.name} rests in Rejected leads.`); changed(); }); }}><div className="row results" role="radiogroup" aria-label="Reason">{NO_WHYS.map(([k, w]) => <Pick radio key={k} on={why === k} set={() => setWhy(k)}>{w}</Pick>)}</div><Box label="Write a few words" value={note} set={setNote} maxLength={300} placeholder="Only an idea today. Ask again in March." /><Bad e={bad} /><div className="row"><Btn submit kind="red" busy={busy} off={!why}>Say no</Btn><Btn kind="white" onClick={() => setNo(false)}>Go back</Btn></div><p className="mut later">Nobody is thrown away. They go to Rejected leads, with phone and email. {l.by ? `${l.by} gets a message with your reason.` : ''}</p></form>
      : <><WhoCalls value={owner} set={setOwner} name={first} /><Bad e={bad} /><div className="row"><Btn kind="green" busy={busy} off={!!l.known} onClick={() => run(async () => { const r = await ask(`/api/admin/pending/${l.id}/yes`, { ownerId: owner }); toast(r.owner ? `${l.name} is with ${r.owner} now.` : `${l.name} waits for a free member.`); changed(); })}><Icon n="check" s={15} />Yes, add {first}</Btn><Btn kind="no" onClick={() => { setNo(true); if (l.known) setWhy('known'); }}><Icon n="x" s={15} />No</Btn></div></>}</Card>;
}

// ---------------- every lead
type LeadsT = { today: string; n: number; pages: number; tabs: Record<'open' | 'late' | 'today' | 'onboarded' | 'hot' | 'all' | 'nobody', number>; backlog: Record<Colour, number>; list: Line[] };
const STATUS: Record<string, [string, string]> = { review: ['A', 'Waiting for the check'], client: ['G', 'Onboarded'], rejected: ['R', 'Rejected'] };
const fromUrl = (tab: string) => { const p = new URLSearchParams(location.search); return { tab: tab || (p.get('colour') ? 'open' : 'all'), owner: p.get('owner') ?? '', hotBy: p.get('hotBy') ?? '', result: '', source: '', colour: (p.get('colour') ?? '') as Colour | '', page: 0 }; };
export function AllLeads({ tab }: { tab: string }) {
  const [f, set] = useState(() => fromUrl(tab)); useEffect(() => { set(fromUrl(tab)); }, [tab]);
  const [view, setView] = useState<'table' | 'deck'>('deck'), [picked, setPicked] = useState<number | null>(null);
  const query = new URLSearchParams(Object.entries(f).filter(([, v]) => v).map(([k, v]) => [k, String(v)])).toString();
  const listQuery = view === 'deck' ? (query ? `${query}&all=1` : 'all=1') : query;
  const { data: d, bad } = useKeep<LeadsT>(`/api/admin/leads?${listQuery}`), { words } = useWords(), members = useMembers(), put = (x: Partial<typeof f>) => set({ ...f, page: 0, ...x }); if (!d) return <Wait bad={bad} />;
  const shown = d.list;
  const openTo = (l: Line) => (l.status === 'client' ? `/client/${l.id}` : `/lead/${l.id}`);
  return <><Head title="Leads" sub="Every lead of every member">{isPhone() ? null : <a className="btn white" href={`/api/admin/leads.csv?${query}`}><Icon n="download" s={15} />Export</a>}<Btn onClick={() => go('/add-lead')}><Icon n="plus" s={15} />Add a lead</Btn></Head>
    <Backlog title="All open leads" n={COLOURS.reduce((x, c) => x + d.backlog[c], 0)} unit={f.owner ? members.find((m) => String(m.id) === f.owner)?.name ?? '' : 'whole team'} list={d.backlog} on={f.colour || null} pick={(c) => put({ colour: c ?? '', tab: f.tab === 'onboarded' ? 'open' : f.tab })} />
    <div className="leads-bar-1">
      <Tabs on={f.tab} set={(t) => put({ tab: t, ...(t === 'onboarded' ? { colour: '' as const } : {}), ...(t !== 'hot' ? { hotBy: '' } : {}) })} list={[['all', `All ${d.tabs.all}`], ['hot', `Hot ${d.tabs.hot ?? 0}`], ['open', `Open ${d.tabs.open}`], ['late', `Late ${d.tabs.late}`], ['today', `Due today ${d.tabs.today}`], ['onboarded', `Onboarded ${d.tabs.onboarded}`], ...(d.tabs.nobody || f.tab === 'nobody' ? [['nobody', `Nobody calls ${d.tabs.nobody}`] as [string, string]] : [])]} />
      <div className="leads-drops">
        {f.tab === 'hot' ? <Select label="Hot by" value={f.hotBy} set={(hotBy) => put({ hotBy })} all="Everyone" list={[{ code: 'me', name: 'My hot leads' }, ...members.map((m) => ({ code: String(m.id), name: m.name }))]} /> : null}
        <Select label="Member" value={f.owner} set={(owner) => put({ owner })} all="Every member" list={members.map((m) => ({ code: String(m.id), name: m.name }))} />
        <Select label="Last call" value={f.result} set={(result) => put({ result })} all="Any status" list={[{ code: 'new', name: 'No call yet' }, ...(words?.results ?? [])]} />
        <Select label="Source" value={f.source} set={(source) => put({ source })} all="Any source" list={words?.sources ?? []} />
        {f.owner || f.result || f.source || f.colour ? <button type="button" className="link" onClick={() => put({ owner: '', result: '', source: '', colour: '' })}>Clear</button> : null}
        <div className="sw" role="group" aria-label="View">
          <button type="button" aria-pressed={view === 'deck'} className={view === 'deck' ? 'on' : ''} onClick={() => setView('deck')}>Deck</button>
          <button type="button" aria-pressed={view === 'table'} className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button>
        </div>
      </div>
    </div>
    {!shown.length ? <Empty icon="search" title="Nobody fits">Change the filters.</Empty> : view === 'deck'
      ? <LeadDeck list={shown} total={d.n} offset={f.page * 100} picked={picked} setPicked={setPicked} members={members} />
      : <Table head={['Lead ID', 'Name', 'Company', 'Colour', 'Last time', 'Next call', 'Who calls']} rows={shown.map((l) => ({ key: l.id, to: openTo(l), cells: [<Code c={l.code} />, <span className="row">{<Who name={l.name} />}{l.hotBy?.length ? <Pill tone="A">Hot · {l.hotBy.join(', ')}</Pill> : null}</span>, l.company, l.status === 'open' ? <Colour1 c={l.colour} /> : <Pill tone={STATUS[l.status]?.[0]}>{STATUS[l.status]?.[1]}</Pill>, <ResultPill r={l.lastResult} />, l.status === 'open' ? dayText(l.nextOn) : '-', l.status === 'open' ? <Owner l={l} members={members} /> : l.owner ?? '-'] }))} />}
    <Pages page={f.page} pages={d.pages} set={(page) => { set({ ...f, page }); window.scrollTo(0, 0); }} /></>;
}

/** Shared RAG-colored FundRaiseo Accordion Deck + selected lead detail panel. */
export function LeadDeck({ list, total, offset = 0, picked, setPicked, members }: { list: Line[]; total: number; offset?: number; picked: number | null; setPicked: (id: number) => void; members: Member[] }) {
  const { say } = useWords(), railRef = useRef<HTMLDivElement | null>(null);
  const activeIdx = Math.max(0, list.findIndex((l) => l.id === picked)), active = list[activeIdx];
  useEffect(() => { if (activeIdx === 0 && railRef.current) railRef.current.scrollTo({ left: 0, behavior: 'smooth' }); }, [activeIdx, list.length]);
  if (!active) return null;
  const openTo = (l: Line) => (l.status === 'client' ? `/client/${l.id}` : `/lead/${l.id}`);
  const stepLead = (delta: number) => { const n = (activeIdx + delta + list.length) % list.length; setPicked(list[n]!.id); };
  const scrollRail = (dir: number) => { railRef.current?.scrollBy({ left: dir * 320, behavior: 'smooth' }); };
  const spineTone = (l: Line) => (l.status === 'client' ? 'sp-client' : l.status === 'rejected' ? 'sp-rejected' : l.colour === 'red' ? 'sp-red' : l.colour === 'amber' ? 'sp-amber' : l.colour === 'green' ? 'sp-green' : l.colour === 'quiet' ? 'sp-quiet' : 'sp-new');
  const spineTag = (l: Line) => (l.status === 'client' ? 'C' : l.status === 'rejected' ? 'X' : l.colour.slice(0, 1).toUpperCase());
  return <>
    <div className="card deck-wrap">
      <div className={`deck-hero ${active.status === 'open' ? active.colour : active.status}`}>
        <div className="deck-hero-top">
          <div className="deck-id-block">
            <h2>{active.name}</h2>
            <p className="deck-sub">{[active.company || 'No company yet', say('sources', active.source)].filter(Boolean).join(' · ')}</p>
          </div>
          <span className={`deck-state ${active.status === 'open' ? active.colour : active.status}`}>{active.status === 'open' ? active.colour.charAt(0).toUpperCase() + active.colour.slice(1) : STATUS[active.status]?.[1] ?? active.status}</span>
        </div>
        <p className="deck-note">{active.hotBy?.length ? <><b>Hot · {active.hotBy.join(', ')}</b> · </> : null}{active.says ? `“${active.says}”` : 'No call note yet.'}</p>
        <div className="deck-hero-foot">
          <span className="deck-meta-inline">Next: <b>{active.status === 'open' ? dayText(active.nextOn) : '-'}</b></span>
          <div className="deck-actions">
            {active.phone ? <a className="deck-act" href={`tel:${active.phone}`}>Call</a> : null}
            {active.phone ? <a className="deck-act" href={`https://wa.me/${active.phone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">WA</a> : null}
            <span className="deck-act primary">{active.owner ?? 'Nobody'}</span>
          </div>
        </div>
      </div>
      <div className="deck-rail-col">
        <div className="deck-rail-head">
          <span>ALL {total} LEADS · SCROLL ⇄</span>
          <div className="deck-scroll-btns">
            <span className="deck-pager">
              <button type="button" aria-label="Previous lead" onClick={() => stepLead(-1)}><Icon n="chevron-left" s={12} /></button>
              <b>{offset + activeIdx + 1} / {total}</b>
              <button type="button" aria-label="Next lead" onClick={() => stepLead(1)}><Icon n="chevron-right" s={12} /></button>
            </span>
            <button type="button" aria-label="Scroll left" onClick={() => scrollRail(-1)}><Icon n="chevron-left" s={13} /></button>
            <button type="button" aria-label="Scroll right" onClick={() => scrollRail(1)}><Icon n="chevron-right" s={13} /></button>
          </div>
        </div>
        <div className="deck-rail" ref={(el) => { railRef.current = el; }}>
          {list.map((l, idx) => (
            <button key={l.id} type="button" className={`spine ${spineTone(l)}${l.id === active.id ? ' on' : ''}`} onClick={() => setPicked(l.id)} aria-label={`Open ${l.name}`}>
              <span className="sp-slim">
                <span className="sp-num">{offset + idx + 1}</span>
                <span className="sp-name">{l.name}</span>
                <span className="sp-tag">{spineTag(l)}</span>
              </span>
              <span className="sp-open">
                <small>{l.company || say('sources', l.source)}</small>
                <b>{l.name}</b>
                <span className="sp-pill">{l.status === 'open' ? l.colour : l.status}</span>
                <span className="sp-cta">Click to open →</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
    <DeckDetail id={active.id} members={members} onOpen={() => go(openTo(active))} />
  </>;
}

/** Shows ONLY the selected lead's details & timeline directly below the Deck. */
function DeckDetail({ id, members, onOpen }: { id: number; members: Member[]; onOpen: () => void }) {
  const { data: d, bad } = useData<{ lead: Omit<Line, 'hotBy'> & { email: string | null; stage: string; sector: string; website: string; linkedin: string; about: string; calls?: number; isHot?: boolean; hotNote?: string; hotBy?: { id: number; name: string; note: string }[] }; story: { at: string; icon: string; tone: string; what: string; detail: string }[] }>(`/api/leads/${id}`);
  const { say } = useWords(), hot = useWork();
  if (!d) return <Wait bad={bad} />;
  const l = d.lead, items = [...(d.story ?? [])].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  return <div className="two deck-detail">
    <Card>
      <div className="row between">
        <div><div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><h2>{l.name}</h2>{l.hotBy?.length ? <Pill tone="A">Hot · {l.hotBy.map((x) => x.name).join(', ')}</Pill> : null}</div><p className="mut"><Code c={l.code} /> · {[l.company, say('sources', l.source)].filter(Boolean).join(' · ')}</p></div>
        <div className="row">
          <HotBtn isHot={!!l.isHot} anyHot={!!l.hotBy?.length} admin busy={hot.busy} onMark={() => hot.run(async () => { await ask(`/api/leads/${id}/hot`, { on: true, note: l.hotNote ?? '' }); toast('Marked as Hot!'); changed(); })} onClear={() => hot.run(async () => { await ask(`/api/leads/${id}/hot`, { on: false, all: true }); toast('Not hot anymore.'); changed(); })} />
          <Btn small onClick={onOpen}>Open full page<Icon n="arrow-right" s={14} /></Btn>
        </div>
      </div>
      <div className="deck-facts-grid">
        <div><span>Phone</span><b>{l.phone ? showPhone(l.phone) : <span className="red">Missing</span>}</b></div>
        <div><span>Email</span><b className="trunc">{l.email || <span className="red">Missing</span>}</b></div>
        <div><span>Stage</span><b>{l.stage || '-'}</b></div>
        <div><span>Sector</span><b>{l.sector || '-'}</b></div>
        <div><span>Came in</span><b>{when(l.since, false)}</b></div>
        <div><span>Next call</span><b>{l.status === 'open' ? dayText(l.nextOn) : '-'}</b></div>
        <div><span>Website</span><b>{l.website ? <a className="link" href={l.website} target="_blank" rel="noreferrer">{l.website.replace(/^https?:\/\//, '')}</a> : '-'}</b></div>
        <div><span>LinkedIn</span><b>{l.linkedin ? <a className="link" href={l.linkedin} target="_blank" rel="noreferrer">Open</a> : '-'}</b></div>
        <div><span>Owner</span><div>{l.status === 'open' ? <Owner l={l} members={members} /> : <b>{l.owner ?? '-'}</b>}</div></div>
      </div>
      {l.about ? <p className="quote">{l.about}</p> : null}
    </Card>
    <Card>
      <div className="row between"><h2>Timeline</h2><span className="mut">{items.length} {items.length === 1 ? 'entry' : 'entries'}</span></div>
      {items.length ? <ul className="deck-tl-list">{items.slice(0, 12).map((e, i) => <li key={i}><span className={`deck-tl-dot ${e.tone}`}><Icon n={e.icon} s={12} /></span><div className="deck-tl-body"><b>{e.what}</b>{e.detail ? <p>{e.detail}</p> : null}<small>{when(e.at)}</small></div></li>)}</ul> : <div className="empty-mini">No activity yet.</div>}
    </Card>
  </div>;
}
/** Keeps the old list on the screen while the new one loads, so nothing jumps. */
function useKeep<T>(url: string) { const x = useData<T>(url), [old, setOld] = useState<T | null>(null); useEffect(() => { if (x.data) setOld(x.data); }, [x.data]); return { data: x.data ?? (x.bad ? null : old), bad: x.bad }; }
export function Owner({ l, members }: { l: { id: number; name: string; ownerId: number | null }; members: Member[] }) {
  const { busy, run, bad } = useWork();
  return <span className="owner"><label className={'select' + (l.ownerId ? '' : ' on')}><span className="hide">Who calls {l.name}?</span><select disabled={busy} value={l.ownerId ?? ''} onChange={(e) => { const id = Number(e.target.value); void run(async () => { const r = await ask(`/api/leads/${l.id}/give`, { ownerId: id }); toast(`${l.name} is with ${r.owner} now.`); changed(); }); }}>{l.ownerId ? null : <option value="">Nobody yet</option>}{members.map((m) => <option key={m.id} value={m.id}>{m.name}{m.away ? ' (away)' : ''}</option>)}{l.ownerId && !members.some((m) => m.id === l.ownerId) ? <option value={l.ownerId}>Somebody else</option> : null}</select></label>{bad ? <small className="red">{bad.message}</small> : null}</span>;
}
export function TeamNotCalled() {
  const [owner, setOwner] = useState(''), [view, setView] = useState<'deck' | 'table'>('deck'), [picked, setPicked] = useState<number | null>(null);
  const all = useData<LeadsT>(`/api/admin/leads?colour=new${view === 'deck' ? '&all=1' : ''}`), mine = useData<LeadsT>(owner ? `/api/admin/leads?colour=new&owner=${owner}${view === 'deck' ? '&all=1' : ''}` : null);
  const members = useMembers(), { say } = useWords(), each = useData<MoreT>('/api/admin/more?days=7');
  const d = owner ? mine.data : all.data;
  const sorted = useMemo(() => (d ? [...d.list].sort((a, b) => Date.parse(a.since) - Date.parse(b.since)) : []), [d]);
  if (!all.data) return <Wait bad={all.bad} />;
  const allN = all.data.n, counts = new Map((each.data?.members ?? []).map((m) => [String(m.id), m.colours.new ?? 0]));
  const byCount = (each.data?.members ?? []).filter((m) => m.colours.new).length;
  const whoName = owner ? members.find((m) => String(m.id) === owner)?.name : null;
  const shownN = owner ? (mine.data ? mine.data.n : (counts.get(owner) ?? 0)) : allN;
  const oldest = sorted[0];
  return <><Head title="Not called yet" sub={owner ? `${shownN} ${shownN === 1 ? 'person' : 'people'} with ${whoName ?? 'this member'} ${shownN === 1 ? 'has' : 'have'} had no call` : `${allN} ${allN === 1 ? 'person' : 'people'} in the whole team ${allN === 1 ? 'has' : 'have'} had no call`}>
    <Btn small kind={owner ? 'white' : 'main'} onClick={() => { setOwner(''); setPicked(null); }}>Everyone {allN}</Btn>
    <Select label="Select member" value={owner} set={(v) => { setOwner(v); setPicked(null); }} all="Select member" list={members.map((m) => ({ code: String(m.id), name: `${m.name}${counts.get(String(m.id)) ? ` (${counts.get(String(m.id))})` : ''}` }))} />
    <div className="sw" role="group" aria-label="View">
      <button type="button" aria-pressed={view === 'deck'} className={view === 'deck' ? 'on' : ''} onClick={() => setView('deck')}>Deck</button>
      <button type="button" aria-pressed={view === 'table'} className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button>
    </div>
  </Head><div className="stats">
    <div className="card stat can red" role="button" tabIndex={0} onClick={() => { setPicked(null); document.querySelector('.deck-wrap, table')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }} onKeyDown={(e) => { if (e.key === 'Enter') { setPicked(null); document.querySelector('.deck-wrap, table')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } }}><span className="k">Waiting for a first call</span><b>{shownN}</b><small>{owner ? `View ${whoName ?? 'member'}'s ${shownN} leads` : `View all ${shownN} leads`}</small></div>
    <div className="card stat can" role="button" tabIndex={0} onClick={() => { if (!oldest) return; if (view === 'deck') { setPicked(oldest.id); document.querySelector('.deck-wrap')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } else go(`/lead/${oldest.id}`); }} onKeyDown={(e) => { if (e.key === 'Enter' && oldest) { if (view === 'deck') setPicked(oldest.id); else go(`/lead/${oldest.id}`); } }}><span className="k">Waiting the longest</span><b>{oldest ? waited(indiaDay(Date.parse(oldest.since)), nowDay()).replace('Waiting ', '') : '-'}</b><small>{oldest ? `${oldest.name} · 1 oldest lead` : ''}</small></div>
    <Stat k="Who has them" n={owner ? (shownN ? 1 : 0) : byCount} s={owner ? (whoName ?? 'member') : (byCount === 1 ? 'member' : 'members')} />
  </div>
    {!d ? <Wait bad={mine.bad} /> : !d.list.length ? <Empty icon="party-popper" title="Everybody had a call" /> : view === 'deck'
      ? <LeadDeck key={owner || 'all'} list={sorted} total={d.n} picked={picked} setPicked={setPicked} members={members} />
      : <Table head={['Lead ID', 'Name', 'Company', 'Came from', 'Waiting', 'Who calls']} rows={sorted.map((l) => ({ key: l.id, to: `/lead/${l.id}`, cells: [<Code c={l.code} />, <Who name={l.name} />, l.company, say('sources', l.source), waited(indiaDay(Date.parse(l.since)), nowDay()).replace('Waiting ', ''), <Owner l={l} members={members} />] }))} />}</>;
}

// ---------------- clients
export type Client = { id: number; code: string; name: string; company: string; phone: string | null; raising: string; profile: number; readiness: number; phases: Phase[]; late: string[]; lastActive: string | null; onboardedAt: string; missing: string[]; askedAt: string | null; clientSigned: string | null; weSigned: string | null; stage: string | null; closedAt: string | null; closedHow: string; nextSays: string; nextOn: string | null; level: string; raisingWhen: string; review: string; sfq: number | null; fit: number | null; steps: { all: number; done: number; late: number } | null; helpers: { id: number; name: string; roadshow: boolean; mis: boolean }[]; state: 'none' | 'asked' | 'running' | 'closed'; quiet: boolean; hotBy?: string[] };
export const ROAD: Record<Client['state'], ReactNode> = { none: <span className="mut">Not asked</span>, asked: <Pill tone="A">Asked</Pill>, running: <Pill tone="G">Running</Pill>, closed: <Pill>Closed</Pill> };
export const PhaseDots = ({ list }: { list: Phase[] }) => <span className="phases" role="img" aria-label={list.map((p) => `${p.p}: ${p.done} of ${p.all}`).join(', ')}>{list.map((p) => <i key={p.p} className={p.all && p.done >= p.all ? 'done' : p.done ? 'some' : ''}>{p.p}</i>)}</span>;
type PlatformMatch = { id: number; kind: string; why: string; at: string; leadId: number; code: string; name: string; company: string; phone: string | null; email: string | null; status: string; matchName: string; matchCompany: string };
type OnPlatformLead = { id: number; code: string; name: string; company: string; phone: string | null; email: string | null; source: string; lastResult: string | null; nextOn: string | null; lastCallAt: string | null; owner: string | null; profile: number; readiness: number };
type ReviewRow = { id: number; code?: string; name: string; company: string; phone?: string | null; by: string | null; hotBy?: string[]; ok: number };
function ClientCard({ name, sub, badge, badgeTone, accent, note, meta, checks, phone, hotId, isHot, hotBy, action, onAction, onOpen }: { name: string; sub: string; badge: string; badgeTone: 'green' | 'amber' | 'red' | 'purple'; accent: 'green' | 'amber' | 'red' | 'purple'; note: string; meta: ReactNode; checks?: number; phone?: string | null; hotId?: number; isHot?: boolean; hotBy?: string[]; action: string; onAction: () => void; onOpen: () => void }) {
  const digits = (phone ?? '').replace(/\D+/g, ''), hot = useWork();
  return <div className={`cl-card cl-${accent}`} role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } }}>
    <div className="cl-top">
      <div className="cl-who-row">
        <Face name={name} s={32} />
        <div className="cl-who"><b>{name}</b><small>{sub}</small></div>
      </div>
      <span className={`cl-badge ${badgeTone}`}>{badge}</span>
    </div>
    {typeof checks === 'number' ? <div className="cl-checks">
      <span className="cl-chk-lbl">Checks</span>
      <span className="cl-dots" aria-label={`${checks} of 5 checks`}>{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= checks ? 'on' : ''} />)}</span>
      <b>{checks}/5</b>
      {hotBy?.length ? <span className="cl-hot-tag"><Icon n="flame" s={11} />Hot</span> : null}
    </div> : <div className="cl-mid-row">
      <p className="cl-note">{note}</p>
      {hotBy?.length ? <span className="cl-hot-tag"><Icon n="flame" s={11} />Hot</span> : null}
    </div>}
    <div className="cl-foot">
      <span className="cl-meta">{meta}</span>
      <span className="cl-acts" onClick={(e) => e.stopPropagation()}>
        {hotId ? <button type="button" className={'cl-pill' + (isHot ? ' hot-on' : '')} title={isHot ? 'Not hot anymore' : 'Mark hot'} aria-label={isHot ? 'Not hot anymore' : 'Mark hot'} disabled={hot.busy} onClick={() => hot.run(async () => { await ask(`/api/leads/${hotId}/hot`, { on: !isHot, all: isHot ? true : false, note: '' }); toast(isHot ? 'Cleared Hot flag.' : 'Marked as Hot!'); changed(); })}><Icon n="flame" s={12} /></button> : null}
        {digits ? <a className="cl-pill" href={`tel:${phone}`}>Call</a> : null}
        {digits ? <a className="cl-pill" href={`https://wa.me/${digits.length === 10 ? '91' + digits : digits}`} target="_blank" rel="noreferrer">WA</a> : null}
        <button type="button" className="cl-pill main" onClick={onAction}>{action}</button>
      </span>
    </div>
  </div>;
}
type OrganicLead = { id: number; code: string; name: string; company: string; phone: string | null; email: string | null; status: string; nextOn: string | null; lastCallAt: string | null; owner: string | null; profile: number; readiness: number };
export function AllClients({ tab, quiet }: { tab: string; quiet: ReactNode }) {
  const { data: d, bad } = useData<{ review: ReviewRow[]; list: Client[]; platformMatch: PlatformMatch[]; onPlatform: OnPlatformLead[]; organic: OrganicLead[] }>('/api/admin/clients'), [find, setFind] = useState(''); if (!d) return <Wait bad={bad} />;
  const matches = d.platformMatch ?? [], onPlat = d.onPlatform ?? [], organic = d.organic ?? [], totalAll = d.list.length + d.review.length + matches.length + onPlat.length;
  const running = d.list.filter((c) => c.state === 'running'), still = d.list.filter((c) => c.quiet), t = ['review', 'done', 'match', 'platform', 'organic', 'roadshow', 'quiet'].includes(tab) ? tab : '';
  const qLower = find.toLowerCase();
  const showReview = d.review.filter((r) => !find || `${r.name} ${r.company} ${r.by ?? ''} ${r.code ?? ''}`.toLowerCase().includes(qLower));
  const show = (t === 'roadshow' ? running : t === 'quiet' ? still : d.list).filter((c) => !find || `${c.name} ${c.company} ${c.code}`.toLowerCase().includes(qLower));
  const showMatch = matches.filter((m) => !find || `${m.name} ${m.company} ${m.matchName} ${m.matchCompany} ${m.code}`.toLowerCase().includes(qLower));
  const showPlat = onPlat.filter((l) => !find || `${l.name} ${l.company} ${l.code} ${l.owner ?? ''}`.toLowerCase().includes(qLower));
  const showOrganic = organic.filter((l) => !find || `${l.name} ${l.company} ${l.code} ${l.owner ?? ''}`.toLowerCase().includes(qLower));
  const renderClient = (c: Client) => {
    const p = phaseOf(c.phases), helper = c.helpers[0]?.name;
    const tone: 'green' | 'amber' | 'red' | 'purple' = c.quiet ? 'red' : c.state === 'running' ? 'green' : c.state === 'asked' ? 'amber' : 'green';
    const badge = c.quiet ? 'Inactive' : c.state === 'running' ? 'Roadshow' : c.state === 'asked' ? 'Asked' : 'Active';
    return <ClientCard key={`c-${c.id}`} name={c.name} sub={c.company || 'No company yet'} badge={badge} badgeTone={tone} accent={tone}
      note={c.nextSays || `${p}: ${PHASES[p]} · Profile ${c.profile}%`}
      meta={<>Owner: <strong>{helper || 'Unassigned'}</strong></>}
      phone={c.phone} hotId={c.id} isHot={!!c.hotBy?.length} hotBy={c.hotBy} action="Open" onAction={() => go(`/client/${c.id}`)} onOpen={() => go(`/client/${c.id}`)} />;
  };
  const renderReview = (r: ReviewRow) => <ClientCard key={`r-${r.id}`} name={r.name} sub={r.company || r.code || 'No company yet'} badge="Approval" badgeTone="amber" accent="amber"
    note={r.by ? `From ${r.by}` : 'Waiting for approval'}
    meta={<>Owner: <strong>{r.by ?? 'Unassigned'}</strong></>}
    checks={r.ok} phone={r.phone} hotId={r.id} isHot={!!r.hotBy?.length} hotBy={r.hotBy} action="Check" onAction={() => go(`/check/${r.id}`)} onOpen={() => go(`/check/${r.id}`)} />;
  const renderMatch = (m: PlatformMatch) => <ClientCard key={`m-${m.id}`} name={m.name} sub={m.company || m.code || 'No company yet'} badge="Match" badgeTone="purple" accent="purple"
    note={m.why || 'Platform match waiting'}
    meta={<>{when(m.at, false)}</>}
    phone={m.phone} action="Review" onAction={() => go('/duplicates')} onOpen={() => go(`/lead/${m.leadId}`)} />;
  const renderPlat = (l: OnPlatformLead) => <ClientCard key={`p-${l.id}`} name={l.name} sub={l.company || l.code || 'No company yet'} badge="Member" badgeTone="purple" accent="purple"
    note={l.profile || l.readiness ? `Profile ${l.profile}% · Readiness ${l.readiness}%` : 'On FundRaiseo — with member'}
    meta={<>Owner: <strong>{l.owner || 'Unassigned'}</strong></>}
    phone={l.phone} action="Open" onAction={() => go(`/lead/${l.id}`)} onOpen={() => go(`/lead/${l.id}`)} />;
  const renderOrganic = (l: OrganicLead) => <ClientCard key={`o-${l.id}`} name={l.name} sub={l.company || l.code || 'No company yet'} badge="Organic" badgeTone="purple" accent="purple"
    note={l.profile || l.readiness ? `Profile ${l.profile}% · Readiness ${l.readiness}%` : 'Direct FundRaiseo sign-up'}
    meta={<>Owner: <strong>{l.owner || 'Unassigned'}</strong></>}
    phone={l.phone} action="Open" onAction={() => go(l.status === 'client' ? `/client/${l.id}` : `/lead/${l.id}`)} onOpen={() => go(l.status === 'client' ? `/client/${l.id}` : `/lead/${l.id}`)} />;
  const goTab = (next: string) => go('/clients' + (next && next !== t ? '/' + next : ''));
  const statCard = (key: string, label: string, n: number, tone: '' | 'green' | 'red' | 'purple') => (
    <div className={`card stat can ${tone}${t === key ? ' stat-on' : ''}`} role="button" tabIndex={0} aria-pressed={t === key} onClick={() => goTab(key)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goTab(key); } }}>
      <span className="k">{label}</span><b>{n}</b>
    </div>
  );
  return <><Head title="Onboarded clients" sub="Every company on FundRaiseo — from sign-up to active client" /><div className="stats">{statCard('done', 'Active', d.list.length, 'green')}{statCard('review', 'Needs approval', d.review.length, '')}{statCard('platform', 'With member', onPlat.length, 'purple')}{statCard('match', 'Needs match', matches.length, 'purple')}{statCard('organic', 'Organic', organic.length, 'purple')}{statCard('quiet', 'Inactive', still.length, still.length ? 'red' : '')}</div>
    <div className="cl-bar"><Tabs on={t} set={(x) => go('/clients' + (x ? '/' + x : ''))} list={[['', `All ${totalAll}`], ['done', `Active ${d.list.length}`], ['review', `Needs approval ${d.review.length}`], ['platform', `With member ${onPlat.length}`], ['match', `Needs match ${matches.length}`], ['organic', `Organic ${organic.length}`], ['roadshow', `Roadshow ${running.length}`], ['quiet', `Inactive ${still.length}`]]} />{t === 'quiet' ? null : <span className="srch cl-srch"><Icon n="search" s={14} /><input aria-label="Find a client" placeholder="Find a client, company, ID..." value={find} onChange={(e) => setFind(e.target.value)} /></span>}</div>
    {t === 'quiet' ? quiet : t === 'review' ? (showReview.length ? <div className="cl-grid">{showReview.map(renderReview)}</div> : <Empty icon="star" title="Nobody needs approval" />)
      : t === 'match' ? (showMatch.length ? <div className="cl-grid">{showMatch.map(renderMatch)}</div> : <Empty icon="check" title="No matches waiting" />)
      : t === 'platform' ? (showPlat.length ? <div className="cl-grid">{showPlat.map(renderPlat)}</div> : <Empty icon="rocket" title="No leads waiting with members" />)
      : t === 'organic' ? (showOrganic.length ? <div className="cl-grid">{showOrganic.map(renderOrganic)}</div> : <Empty icon="rocket" title="No organic sign-ups found" />)
      : t === '' ? (showReview.length || showMatch.length || showPlat.length || show.length ? <>
          {showReview.length ? <><div className="cl-sec">Needs approval · {showReview.length}</div><div className="cl-grid">{showReview.map(renderReview)}</div></> : null}
          {showMatch.length ? <><div className="cl-sec">Needs match · {showMatch.length}</div><div className="cl-grid">{showMatch.map(renderMatch)}</div></> : null}
          {showPlat.length ? <><div className="cl-sec">With member · {showPlat.length}</div><div className="cl-grid">{showPlat.map(renderPlat)}</div></> : null}
          {show.length ? <><div className="cl-sec">Active · {show.length}</div><div className="cl-grid">{show.map(renderClient)}</div></> : null}
        </> : <Empty icon="search" title="Nobody here" />)
      : (show.length ? <div className="cl-grid">{show.map(renderClient)}</div> : <Empty icon="search" title="Nobody here" />)}</>;
}
export function Check({ id }: { id: number }) {
  const { data: d, bad } = useData<{ id: number; name: string; company: string; by: string | null; docNote?: string; hotBy?: { name: string; note: string }[]; checks: { id: string; name: string; ok: boolean; says: string }[] }>(`/api/admin/check/${id}`), [back, setBack] = useState(false), [note, setNote] = useState(''); const w = useWork(); if (!d) return <Wait bad={bad} />;
  const ok = d.checks.filter((c) => c.ok).length, first = d.name.split(' ')[0]!;
  return <><button type="button" className="link back" onClick={() => go('/clients/review')}>‹ All clients</button><Card c="request narrow"><div className="req-top"><Face name={d.name} s={44} /><div className="grow"><h1><Accent t={`Is ${d.name} ready?`} /></h1><p className="mut">{[d.company, d.by && `sent by ${d.by}`, `${ok} of 5 things are there`].filter(Boolean).join(' · ')}</p></div><Btn small kind="white" onClick={() => go(`/lead/${id}`)}>The whole story</Btn></div>
    {d.hotBy?.length ? <Say tone="A" icon="flame"><b>Hot lead</b> — marked by {d.hotBy.map((x) => x.note ? `${x.name} (“${x.note}”)` : x.name).join(', ')}</Say> : null}
    <ul className="five">{d.checks.map((c) => <li key={c.id}><Icon n={c.ok ? 'circle-check' : 'circle-x'} s={21} c={c.ok ? 'green' : 'red'} /><span className="grow"><b>{c.name}</b><small>{c.id === 'phone' && c.ok ? showPhone(c.says) : c.says}</small></span>{c.ok ? null : <Pill tone="R">Missing</Pill>}</li>)}</ul>{d.docNote ? <Say tone="A" icon="file-text"><b>Note on CIN / DPIIT / GST:</b> {d.docNote}</Say> : null}<Bad e={w.bad} />
    {back ? <form onSubmit={(e) => { e.preventDefault(); void w.run(async () => { await ask(`/api/admin/check/${id}/back`, { note }); toast(`${d.name} is with ${d.by ?? 'the member'} again.`); go('/clients'); changed(); }); }}><Box label={`What should ${d.by ?? 'the member'} fix?`} value={note} set={setNote} autoFocus maxLength={300} placeholder={d.checks.filter((c) => !c.ok).map((c) => c.name).join(', ')} /><div className="row"><Btn submit busy={w.busy} off={note.trim().length < 3}>Send back</Btn><Btn kind="white" onClick={() => setBack(false)}>Go back</Btn></div></form>
      : <div className="row"><Btn kind="green" busy={w.busy} onClick={() => w.run(async () => { await ask(`/api/admin/check/${id}/yes`, {}); toast(`${d.name} is a client now.`); go(`/client/${id}`); changed(); })}><Icon n="check" s={15} />Yes, {first} is a client</Btn><Btn kind="white" onClick={() => { setNote(d.checks.filter((c) => !c.ok).map((c) => `Please add: ${c.name.toLowerCase()}`).join('. ')); setBack(true); }}><Icon n="undo-2" s={15} />Send back{d.by ? ` to ${d.by}` : ''}</Btn></div>}
    <p className="mut later">You can always say yes. We only write down what was missing.</p></Card></>;
}

// ---------------- every call
const KIND: Record<string, string> = { journey: 'Update', investor: 'Investor meeting', setup: 'Platform set-up', papers: 'Papers check', note: 'Note', call: 'Call', old: 'From the old Sheet' };
export function CallLog() {
  const todayStr = nowDay();
  const [f, set] = useState({ who: '', when: 'today', from: todayStr, to: todayStr, page: 0 });
  const [calOpen, setCalOpen] = useState(false), [draft, setDraft] = useState({ from: todayStr, to: todayStr });
  const q = f.when === 'custom' ? `who=${f.who || 0}&when=custom&from=${f.from}&to=${f.to}&page=${f.page}` : `who=${f.who || 0}&when=${f.when}&page=${f.page}`;
  const { data: d, bad } = useKeep<{ today: string; from: string; to: string; counts: Record<'all' | 'today' | 'meetings', number>; people: { id: number; name: string }[]; n: number; list: { id: number; at: string; kind: string; result: string | null; note: string; who: string; leadId: number; code: string; name: string; status: string }[] }>(`/api/admin/calls?${q}`); if (!d) return <Wait bad={bad} />;
  const label = f.when === 'today' ? 'today' : f.when === 'week' ? '7 days' : f.when === 'month' ? '30 days' : f.when === 'custom' ? `${f.from} – ${f.to}` : 'all';
  return <><Head title="Call log" sub="Every call by everyone, newest on top" /><div className="stats"><Stat k={`Calls (${label})`} n={d.counts.all} /><Stat k="Today" n={d.counts.today} /><Stat k="Meetings booked" n={d.counts.meetings} tone="green" /></div>
    <div className="row between"><Tabs on={f.who} set={(who) => set({ ...f, who, page: 0 })} list={[['', 'Everyone'], ...d.people.map((p) => [String(p.id), p.name] as [string, string])]} />
      <div className="dash-period">
        <Select label="When" value={f.when} set={(w) => { if (w === 'custom') { setDraft({ from: f.from, to: f.to }); set({ ...f, when: 'custom', page: 0 }); setCalOpen(true); } else { setCalOpen(false); set({ ...f, when: w, page: 0 }); } }} list={[{ code: 'today', name: 'Today' }, { code: 'week', name: 'Last 7 days' }, { code: 'month', name: 'Last 30 days' }, { code: 'all', name: 'All time' }, { code: 'custom', name: f.when === 'custom' ? `${f.from} – ${f.to}` : 'Custom' }]} />
        {calOpen ? <div className="card dash-cal-pop">
          <label>From<input type="date" value={draft.from} max={todayStr} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></label>
          <label>To<input type="date" value={draft.to} max={todayStr} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></label>
          <div className="row"><Btn small onClick={() => { set({ ...f, when: 'custom', from: draft.from || todayStr, to: draft.to || draft.from || todayStr, page: 0 }); setCalOpen(false); }}>Apply</Btn><Btn small kind="white" onClick={() => setCalOpen(false)}>Close</Btn></div>
        </div> : null}
      </div>
    </div>
    {d.list.length ? <Table head={['When', 'Who called', 'Lead ID', 'To', 'What happened', 'Note']} rows={d.list.map((c) => ({ key: c.id, to: c.status === 'client' ? `/client/${c.leadId}` : `/lead/${c.leadId}`, cells: [when(c.at), <Who name={c.who} />, <Code c={c.code} />, <b>{c.name}</b>, c.result ? <ResultPill r={c.result} /> : <Pill>{KIND[c.kind] ?? c.kind}</Pill>, c.note] }))} /> : <Empty icon="notebook-pen" title="No calls here">Pick more days, or everyone.</Empty>}<Pages page={f.page} pages={Math.ceil(d.n / 100)} set={(page) => set({ ...f, page })} /></>;
}

// ---------------- rejected
type Rej = { id: number; code: string; intoCode?: string; name: string; company: string; why: Result | null; note: string; at: string; by: string | null; intoId?: number; into?: string };
export function AllRejected({ tab }: { tab: string }) {
  const t = tab === 'joined' || tab === 'forgotten' ? tab : 'rejected', [page, setPage] = useState(0), { data: d, bad } = useKeep<{ counts: Record<string, number>; list: Rej[] }>(`/api/admin/rejected?tab=${t}&page=${page}`), [back, setBack] = useState<Rej | null>(null), [forget, setForget] = useState(false); useEffect(() => setPage(0), [t]); if (!d) return <Wait bad={bad} />;
  return <><Head title="Rejected leads" sub="They rest here. You can bring them back." /><Tabs on={t} set={(x) => go('/all-rejected' + (x === 'rejected' ? '' : '/' + x))} list={[['rejected', `Rejected ${d.counts.rejected}`], ['joined', `Joined with another ${d.counts.joined}`], ['forgotten', `Forgotten ${d.counts.forgotten}`]]} />
    {!d.list.length ? <Empty icon="ban" title="Nobody here" /> : t === 'rejected' ? <Table head={['Lead ID', 'Name', 'Company', 'Why', 'Note', 'Who said so', 'When', 'Action']} rows={d.list.map((r) => ({ key: r.id, to: `/lead/${r.id}`, cells: [<Code c={r.code} />, <b>{r.name}</b>, r.company, <ResultPill r={r.why} />, r.note, r.by ?? '-', when(r.at, false), <Btn small kind="white" onClick={() => setBack(r)}><Icon n="archive-restore" s={13} />Bring back</Btn>] }))} />
      : t === 'joined' ? <Table head={['Lead ID', 'Name', 'Company', 'Is now part of']} rows={d.list.map((r) => ({ key: r.id, to: `/lead/${r.intoId}`, cells: [<Code c={r.code} />, <b>{r.name}</b>, r.company, <b>{r.into} <Code c={r.intoCode} /></b>] }))} /> : <Table head={['Lead ID', 'When', 'By', 'Why']} rows={d.list.map((r) => ({ key: r.id, cells: [<Code c={r.code} />, when(r.at), r.by ?? '-', r.note] }))} />}
    <Pages page={page} pages={Math.ceil((d.counts[t] ?? 0) / 100)} set={setPage} />
    <div className="card hintcard"><Icon n="shield-check" s={23} c="purple" /><p>If one of them fills our form again, the Admin gets a message first.</p></div><div className="card hintcard"><Icon n="eraser" s={23} c="purple" /><p className="grow"><b>Someone asks us to forget them?</b> The Admin can do that.</p><Btn small kind="white" onClick={() => setForget(true)}>Forget a person</Btn></div>{forget ? <WhoToForget close={() => setForget(false)} /> : null}{back ? <BringBack r={back} close={() => setBack(null)} /> : null}</>;
}
function WhoToForget({ close }: { close: () => void }) {
  const [f, set] = useState(''), [list, setList] = useState<{ id: number; code: string; name: string; company: string }[]>([]); useEffect(() => { if (f.trim().length < 2) { setList([]); return; } const t = setTimeout(() => { ask('/api/find', { find: f }).then((r) => setList(r.list), () => {}); }, 220); return () => clearTimeout(t); }, [f]);
  return <PopUp close={close} label="Who asked us?"><h2><Accent t="Who asked us?" /></h2><Box label="Find a name, phone or email" value={f} set={set} autoFocus /><div className="lines">{list.map((l) => <button key={l.id} type="button" className="li" onClick={() => go(`/forget/${l.id}`)}><Face name={l.name} s={28} /><span className="grow"><b>{l.name}</b><small>{[l.company, l.code].filter(Boolean).join(' · ')}</small></span><Icon n="chevron-right" s={16} /></button>)}</div>{f.length > 1 && !list.length ? <p className="mut">Nobody found.</p> : null}<div className="row"><Btn kind="white" onClick={close}>Not now</Btn></div></PopUp>;
}
export function BringBack({ r, close }: { r: { id: number; name: string; company: string; why?: string | null; by?: string | null }; close: () => void }) {
  const { say } = useWords(), [owner, setOwner] = useState<number | null>(null), [note, setNote] = useState(''); const { busy, bad, run } = useWork();
  return <PopUp close={close} label="Bring back" wide><h2><Accent t={`Bring ${r.name} back`} /></h2><p className="sub">{[r.company, r.why && `${r.by ?? 'We'} said: ${say('results', r.why)}`].filter(Boolean).join(' · ')}</p><WhoCalls value={owner} set={setOwner} name={r.name.split(' ')[0]!} /><Box label="Write a few words, if you like" value={note} set={setNote} maxLength={300} placeholder="He wrote to us. He needs money now." /><Bad e={bad} />
    <div className="row"><Btn busy={busy} onClick={() => run(async () => { const x = await ask(`/api/admin/rejected/${r.id}/back`, { ownerId: owner, note }); toast(`${r.name} is with ${x.owner} now.`); close(); changed(); })}><Icon n="archive-restore" s={15} />Bring back</Btn><Btn kind="white" onClick={close}>Go back</Btn></div><p className="mut later">The old story comes back too. Same number, same calls, same notes.</p></PopUp>;
}
