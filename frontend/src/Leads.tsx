// Picture book pages 6 and 7: the Member's work.
import { useEffect, useState } from 'react';
import { due, MISSED, needsDay, nextDay, REJECTS, RESULTS, type Colour, type Result } from '../../shared/calls.ts';
import { lc } from '../../shared/days.ts';
import { showPhone } from '../../shared/door.ts';
import { LETTERS } from '../../shared/letters.ts';
import { ask, go, useWork } from './lib.ts';
import { Accent, Bad, Box, Btn, Card, Face, Head, HotBtn, Icon, Pick, Pill, PopUp, Say } from './parts.tsx';
import { OldLines } from './Here.tsx';
import { Backlog, changed, Code, Colour1, DayPick, dayText, Empty, Field, LeadLine, lineWhen, nowDay, ResultPill, Select, Stat, Table, Tabs, toast, useData, useWords, Wait, when, Who, type Line } from './common.tsx';
import type { Me } from './Shell.tsx';
import { BringBack, LeadDeck, Owner, useMembers } from './Admin.tsx';
import { keepToday, saveOrKeep } from './offline.ts';
import { KeptCalls } from './PhoneApp.tsx';

type Mine = { today: string; list: Line[]; done: { id: number; name: string; company: string; result: string; note: string; at: string; nextOn: string | null; status: string }[] };
const AddBtn = () => <Btn onClick={() => go('/add-lead')}><Icon n="plus" s={15} />Add a lead</Btn>;

function TodayRight({ active, activeIdx, total, hotWork, onCall, say }: { active: Line; activeIdx: number; total: number; hotWork: ReturnType<typeof useWork>; onCall: () => void; say: (kind: 'results' | 'sources' | 'important', code: string | null) => string }) {
  const { data, bad } = useData<One>(`/api/leads/${active.id}`);
  const digits = (active.phone ?? '').replace(/\D+/g, '');
  const checks = data?.checks ?? [], doneChk = checks.filter((c) => c.ok).length, totChk = checks.length || 5;
  const chkTone = doneChk >= totChk ? 'green' : doneChk >= 3 ? 'amber' : 'red';
  return <div className="md-right">
    <div className={`card md-detail cl-${active.colour === 'red' ? 'red' : active.colour === 'green' ? 'green' : active.colour === 'amber' || active.colour === 'quiet' ? 'amber' : 'purple'}`}>
      <div className="md-head">
        <div className="md-title">
          <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <h2>{active.name}</h2>
            {active.hotBy?.length ? <Pill tone="A">Hot · {active.hotBy.join(', ')}</Pill> : null}
            {active.onPlatform ? <Pill tone="P">On FundRaiseo</Pill> : null}
          </div>
          <p className="mut"><Code c={active.code} /> · {[active.company || 'No company yet', say('sources', active.source)].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <Colour1 c={active.colour} />
          <HotBtn isHot={!!active.isHot} anyHot={!!active.hotBy?.length} admin={false} busy={hotWork.busy}
            onMark={() => hotWork.run(async () => { await ask(`/api/leads/${active.id}/hot`, { on: true, note: '' }); toast('Marked as Hot!'); changed(); })}
            onClear={() => hotWork.run(async () => { await ask(`/api/leads/${active.id}/hot`, { on: false, all: false }); toast('Not hot anymore.'); changed(); })} />
        </div>
      </div>
      <div className="md-facts">
        <div><span>Phone</span><b>{active.phone ? showPhone(active.phone) : <span className="red">Missing</span>}</b></div>
        <div><span>Assigned</span><b>{active.owner ?? 'Unassigned'}</b></div>
        <div><span>Last result</span><b>{active.lastResult ? say('results', active.lastResult) : 'No call yet'}</b></div>
        <div><span>Next call</span><b>{dayText(active.nextOn)}</b></div>
      </div>
      <div className="md-mid-grid">
        <div className="md-note">
          <span>Latest remark</span>
          <p>{active.says ? `“${active.says}”` : 'No call note yet — say hello and ask about the idea.'}</p>
        </div>
        <div className="md-chk">
          <div className="md-chk-head">
            <span>Approval checklist</span>
            <b>{data ? `${doneChk}/${totChk} complete` : 'Loading…'}</b>
          </div>
          <div className="md-chk-track" role="progressbar" aria-valuenow={doneChk} aria-valuemin={0} aria-valuemax={totChk}>
            <i className={chkTone} style={{ width: `${data ? Math.round((doneChk / totChk) * 100) : 0}%` }} />
          </div>
        </div>
      </div>
      <div className="md-actions">
        {active.phone ? <a className="btn green" href={`tel:${active.phone}`} onClick={() => setTimeout(onCall, 600)}><Icon n="phone" s={15} />Call</a> : null}
        {digits ? <a className="btn white" href={`https://wa.me/${digits.length === 10 ? '91' + digits : digits}`} target="_blank" rel="noreferrer" onClick={() => { void ask(`/api/leads/${active.id}/touch`, { what: 'whatsapp' }).then(changed, () => {}); }}><Icon n="message-circle" s={15} />WhatsApp</a> : null}
        <Btn onClick={onCall}><Icon n="pencil" s={15} />What happened?</Btn>
        <Btn kind="white" onClick={() => go(`/lead/${active.id}`)}>Open full page<Icon n="arrow-right" s={14} /></Btn>
      </div>
    </div>
    <div className="card md-history">
      <div className="md-hist-head">
        <h3>Call history · {active.name}</h3>
        <span className="mut" style={{ fontSize: 11.5 }}>{activeIdx + 1} / {total} · {data ? `${data.story.length} ${data.story.length === 1 ? 'entry' : 'entries'}` : 'Loading…'}</span>
      </div>
      {!data ? <Wait bad={bad} /> : data.story.length ? <div className="md-hist-scroll"><StoryList list={data.story} max={50} /></div> : <p className="mut" style={{ fontSize: 12.5, margin: 0 }}>No calls or history yet.</p>}
    </div>
  </div>;
}

export function Today({ plain, me }: { plain?: boolean; me: Me }) {
  const { data, bad } = useData<Mine>('/api/leads/mine'), { say } = useWords(), [tab, setTab] = useState('left'), [picked, setPicked] = useState<number | null>(null), [calling, setCalling] = useState<Line | null>(null);
  const hotWork = useWork();
  useEffect(() => { if (data) keepToday(me, data.list.filter((l) => !l.workedToday)); }, [data]);
  if (!data) return <Wait bad={bad} />;
  const left = data.list.filter((l) => !l.workedToday), d = (l: Line) => due(l.nextOn, data.today);
  const show: Record<string, Line[]> = { left, today: left.filter((l) => d(l) === 'today'), late: left.filter((l) => d(l) === 'late'), new: left.filter((l) => l.colour === 'new'), quiet: left.filter((l) => l.colour === 'quiet'), green: left.filter((l) => l.colour === 'green'), amber: left.filter((l) => l.colour === 'amber'), red: left.filter((l) => l.colour === 'red') };
  const colour = (['new', 'quiet', 'green', 'amber', 'red'] as string[]).includes(tab) ? (tab as Colour) : null;
  const rows = tab === 'done' ? [] : (show[tab] ?? []);
  const activeIdx = Math.max(0, rows.findIndex((l) => l.id === picked)), active = rows[activeIdx] ?? null;
  const stepToNext = () => { const next = rows[activeIdx + 1] ?? rows[activeIdx - 1] ?? null; setPicked(next?.id ?? null); };
  return <>
    {plain ? null : <Head title="Today's calls" sub={`${left.length} left to do today · ${data.done.length} done today`}><AddBtn /></Head>}
    <KeptCalls id={me.id} />
    <Backlog title="Left today" n={left.length} unit={left.length === 1 ? 'person to call' : 'people to call'} list={left} on={colour} pick={(c) => { setTab(c ?? 'left'); setPicked(null); }} />
    <Tabs on={tab} set={(x) => { setTab(x); setPicked(null); }} list={[['left', `Left today ${left.length}`], ['today', `Due today ${show.today!.length}`], ['late', `Late ${show.late!.length}`], ['new', `Not called ${show.new!.length}`], ['quiet', `Quiet ${show.quiet!.length}`], ['done', `Done today ${data.done.length}`]]} />
    {tab === 'done' ? (data.done.length ? <div className="lines">{data.done.map((x) => <a key={x.id} className="li done" href={`/lead/${x.id}`} onClick={(e) => { e.preventDefault(); go(`/lead/${x.id}`); }}><span className="face tickface"><Icon n="check" s={18} w={3} /></span><span className="grow"><span className="li-top"><b>{x.name}</b><span className="mut">{x.company}</span><ResultPill r={x.result} /></span><small>{x.note || 'No words'}{x.nextOn && x.status === 'open' ? ` · Next call: ${dayText(x.nextOn)}` : ''}</small></span><b className="li-when">{when(x.at)}</b></a>)}</div> : <Empty icon="phone" title="No calls saved today yet">Save one, and it moves here.</Empty>)
      : rows.length && active ? <div className="md-split">
          <div className="md-list" role="listbox" aria-label="Today's call queue">
            {rows.map((l) => {
              const sel = l.id === active.id;
              const ld = (l.phone ?? '').replace(/\D+/g, '');
              return <div key={l.id} role="option" tabIndex={0} aria-selected={sel} className={`md-item md-tone-${l.colour}` + (sel ? ' on' : '')} onClick={() => setPicked(l.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPicked(l.id); } }}>
                <div className="md-i-top">
                  <span className="md-i-name">{l.name}{l.isHot ? <Icon n="flame" s={12} /> : null}</span>
                  <span className={`md-i-badge ${l.colour}`}>● {l.colour.charAt(0).toUpperCase() + l.colour.slice(1)}</span>
                </div>
                <div className="md-i-sub">
                  <span>{l.company || 'No company yet'}</span>
                  {l.onPlatform ? <span className="md-i-plat">On FundRaiseo</span> : null}
                </div>
                <div className="md-i-mid">
                  <span className="md-i-date"><Icon n="calendar-days" s={12} />{dayText(l.nextOn)}</span>
                  {ld ? <a className="md-i-call" href={`tel:${l.phone}`} onClick={(e) => { e.stopPropagation(); setTimeout(() => setCalling(l), 600); }}><Icon n="phone" s={12} />Call</a> : null}
                </div>
                <div className="md-i-foot">
                  <span className="md-i-src">{[say('sources', l.source), l.owner].filter(Boolean).join(' · ')}</span>
                  <span className="md-i-res">{l.lastResult ? say('results', l.lastResult) : 'No call yet'}</span>
                </div>
              </div>;
            })}
          </div>
          <TodayRight active={active} activeIdx={activeIdx} total={rows.length} hotWork={hotWork} onCall={() => setCalling(active)} say={say} />
        </div>
      : <Empty icon="party-popper" title={tab === 'left' ? 'All done for today!' : 'Nobody here'}>{tab === 'left' ? 'New leads show up by themselves.' : 'Look at the other tabs.'}</Empty>}
    {calling ? <CallBox l={calling} onFix={() => { const id = calling.id; setCalling(null); go(`/lead/${id}`); }} close={() => { setCalling(null); stepToNext(); }} /> : null}
  </>;
}

export function NotCalled() {
  const { data, bad } = useData<Mine>('/api/leads/mine'); if (!data) return <Wait bad={bad} />;
  const list = [...data.list.filter((l) => l.colour === 'new')].sort((a, b) => Date.parse(a.since) - Date.parse(b.since)), first = list[0];
  return <><Head title="Not called yet" sub={list.length === 1 ? '1 person has never had a call from us' : `${list.length} people have never had a call from us`} />
    <div className="stats">
      <div className="card stat can red" role="button" tabIndex={0} onClick={() => document.querySelector('.lines')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })} onKeyDown={(e) => { if (e.key === 'Enter') document.querySelector('.lines')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }}><span className="k">Waiting for a first call</span><b>{list.length}</b><small>View all {list.length} leads</small></div>
      <div className="card stat can" role="button" tabIndex={0} onClick={() => { if (first) go(`/lead/${first.id}`); }} onKeyDown={(e) => { if (e.key === 'Enter' && first) go(`/lead/${first.id}`); }}><span className="k">Waiting the longest</span><b>{first ? lineWhen(first).replace('Waiting ', '') : '-'}</b><small>{first ? `${first.name} · 1 oldest lead` : ''}</small></div>
    </div>
    {list.length ? <><div className="lines">{list.map((l) => <LeadLine key={l.id} l={l} />)}</div><p className="mut under-list"><Icon n="arrow-up" s={15} />The person who has waited the longest is always on top.</p></> : <Empty icon="party-popper" title="Everybody had a call">New leads show up here by themselves.</Empty>}</>;
}

export function MyLeads() {
  const { data, bad } = useData<Mine>('/api/leads/mine'), { words } = useWords(), members = useMembers(), [view, setView] = useState<'table' | 'deck'>('table'), [picked, setPicked] = useState<number | null>(null), [f, set] = useState({ tab: 'all' as 'all' | 'hot', colour: null as Colour | null, result: '', source: '' });
  if (!data) return <Wait bad={bad} />;
  const hotCount = data.list.filter((l) => l.isHot).length;
  const list = data.list.filter((l) => (f.tab !== 'hot' || l.isHot) && (!f.colour || l.colour === f.colour) && (!f.result || (l.lastResult ?? 'new') === f.result) && (!f.source || l.source === f.source));
  return <><Head title="My leads" sub={`All ${data.list.length} open leads, called or not`}><AddBtn /></Head>
    <Backlog title="All my open leads" n={data.list.length} unit="still open" list={data.list} on={f.colour} pick={(colour) => set({ ...f, colour })} />
    <div className="leads-bar-1">
      <Tabs on={f.tab} set={(tab) => { set({ ...f, tab: tab as 'all' | 'hot' }); setPicked(null); }} list={[['all', `All ${data.list.length}`], ['hot', `Hot ${hotCount}`]]} />
      <div className="leads-drops">
        <Select label="Last call" value={f.result} set={(result) => set({ ...f, result })} all="Any status" list={[{ code: 'new', name: 'No call yet' }, ...(words?.results ?? [])]} />
        <Select label="Source" value={f.source} set={(source) => set({ ...f, source })} all="Any source" list={words?.sources ?? []} />
        {f.colour || f.result || f.source ? <button type="button" className="link" onClick={() => set({ ...f, colour: null, result: '', source: '' })}>Clear</button> : null}
        <div className="sw" role="group" aria-label="View">
          <button type="button" aria-pressed={view === 'deck'} className={view === 'deck' ? 'on' : ''} onClick={() => setView('deck')}>Deck</button>
          <button type="button" aria-pressed={view === 'table'} className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button>
        </div>
      </div>
    </div>
    {!list.length ? <Empty icon="search" title={f.tab === 'hot' ? 'No hot leads yet' : 'Nobody fits'}>{f.tab === 'hot' ? 'Open a lead and click Hot to track your top deals here.' : 'Change the filters.'}</Empty>
      : view === 'deck' ? <LeadDeck key={`${f.tab}-${f.colour ?? ''}-${f.result}-${f.source}`} list={list} total={list.length} picked={picked} setPicked={setPicked} members={members} />
      : <Table head={['Lead ID', 'Name', 'Company', 'Colour', 'Last time', 'Next call']} rows={list.map((l) => ({ key: l.id, to: `/lead/${l.id}`, cells: [<Code c={l.code} />, <span className="row">{<Who name={l.name} />}{l.isHot ? <Pill tone="A">Hot{l.hotBy?.length ? ` · ${l.hotBy.join(', ')}` : ''}</Pill> : null}{l.onPlatform ? <Pill tone="P">On FundRaiseo</Pill> : null}</span>, l.company, <Colour1 c={l.colour} />, <ResultPill r={l.lastResult} />, dayText(l.nextOn)] }))} />}</>;
}

// ---- one lead
export type Story = { at: string; icon: string; tone: string; what: string; detail: string };
type LeadFull = Omit<Line, 'hotBy'> & { email: string | null; about: string; stage: string; raising: string; website: string; linkedin: string; metAt: string; campaign: string; newsOk: boolean; badEmail: boolean; calls: number; version: number; rejectWhy: string | null; rejectNote: string; isClient: boolean; isHot?: boolean; hotNote?: string; hotBy?: { id: number; name: string; note: string }[] };
type CheckItem = { id: string; name: string; ok: boolean; says: string };
type One = { old?: boolean; today: string; mode: 'work' | 'look' | 'delight' | 'admin'; lead: LeadFull; checks?: CheckItem[]; story: Story[]; meetings: { id: number; at: string; how: string; place: string; investor: string | null }[] };
export function StoryList({ list, max = 6 }: { list: Story[]; max?: number }) {
  const [all, setAll] = useState(false);
  return <><ol className="story">{(all ? list : list.slice(0, max)).map((s, i) => <li key={i}><span className={'dot ' + s.tone}><Icon n={s.icon} s={12} /></span><b>{s.what}</b><small>{[s.detail, when(s.at)].filter(Boolean).join(' · ')}</small></li>)}</ol>{list.length > max ? <button type="button" className="link" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${list.length}`}</button> : null}</>;
}
export const wa = (p: string) => `https://wa.me/${p.replace(/\D/g, '')}`;

export function LeadPage({ id, me }: { id: number; me: Me }) {
  const { data, bad } = useData<One>(`/api/leads/${id}`), { say } = useWords(), [box, setBox] = useState<'call' | 'letter' | 'meet' | 'edit' | 'back' | 'old' | null>(null), [reDocNote, setReDocNote] = useState(''); const send = useWork();
  if (!data) return <Wait bad={bad} />;
  const l = data.lead, open = l.status === 'open', can = data.mode === 'work' || data.mode === 'admin';
  const state = l.status === 'review' ? <Pill tone="A">Waiting for the Admin</Pill> : l.status === 'client' ? <Pill tone="G">Onboarded</Pill> : l.status === 'rejected' ? <Pill tone="R">{say('results', l.rejectWhy)}</Pill> : l.status === 'asked' ? <Pill tone="A">New, waiting for the Admin</Pill> : l.status === 'joined' ? <Pill>Joined with another</Pill> : <><Colour1 c={l.colour} />{l.lastResult ? <Pill tone="N">{say('results', l.lastResult)}</Pill> : null}</>;
  return <>
    <button type="button" className="link back" onClick={() => (history.length > 1 ? history.back() : go('/'))}>‹ Back</button>
    <div className="hero"><div className="hero-top"><div><h1>{l.name}</h1><p>{[l.company, l.about, l.raising && `wants ${l.raising}`].filter(Boolean).join(' · ')}</p></div><span>{l.isClient ? 'Client' : 'Lead'} <Code c={l.code} /></span></div><div className="row">{state}<Pill tone="N">From {say('sources', l.source)}</Pill>{l.onPlatform && !l.isClient ? <Pill tone="P">On FundRaiseo</Pill> : null}{l.hotBy?.length ? <Pill tone="A">Hot · {l.hotBy.map((x) => x.name).join(', ')}</Pill> : null}{l.owner && l.ownerId !== me.id ? <Pill tone="N">With {l.owner}</Pill> : null}{data.mode !== 'look' ? <HotBtn isHot={!!l.isHot} anyHot={!!l.hotBy?.length} admin={data.mode === 'admin'} busy={send.busy} onMark={() => send.run(async () => { await ask(`/api/leads/${id}/hot`, { on: true, note: l.hotNote ?? '' }); toast('Marked as Hot!'); changed(); })} onClear={() => send.run(async () => { await ask(`/api/leads/${id}/hot`, { on: false, all: data.mode === 'admin' }); toast('Not hot anymore.'); changed(); })} /> : null}</div></div>
    {l.backNote ? <div className="card act back-note"><Icon n="undo-2" s={24} c="gold" /><div className="grow"><p><b>Sent back by the Admin.</b> {l.backNote}</p>{data.checks ? <ul className="five">{data.checks.map((c) => <li key={c.id}><Icon n={c.ok ? 'circle-check' : 'circle-x'} s={18} c={c.ok ? 'green' : 'red'} /><span className="grow"><b>{c.name}</b> <small>{c.says}</small></span>{c.ok ? null : <Pill tone={c.id === 'papers' ? 'A' : 'R'}>{c.id === 'papers' ? 'Comment needed' : 'Required'}</Pill>}</li>)}</ul> : null}{data.mode === 'work' && data.checks && !data.checks.find((c) => c.id === 'papers')?.ok ? <Box label="Why is CIN, DPIIT, or GST missing? (required)" value={reDocNote} set={setReDocNote} maxLength={300} placeholder="e.g. Pre-seed, applying next month" /> : null}</div><Btn small kind="white" onClick={() => setBox('edit')}>Fix it</Btn>{data.mode === 'work' ? <Btn small busy={send.busy} off={!!data.checks && (data.checks.some((c) => c.id !== 'papers' && !c.ok) || (!data.checks.find((c) => c.id === 'papers')?.ok && reDocNote.trim().length < 3))} onClick={() => send.run(async () => { await ask(`/api/leads/${id}/send`, { docNote: reDocNote }); setReDocNote(''); toast(`${l.name} is with the Admin again.`); changed(); })}>Send to the Admin again</Btn> : null}</div> : null}<Bad e={send.bad} />
    {l.status === 'rejected' ? <Say tone="A" icon="ban">Resting in Rejected leads{l.rejectNote ? `: ${l.rejectNote}` : ''}. Only the Admin can bring them back.</Say> : null}
    {data.mode !== 'look' ? <div className="row doors">
      {l.phone ? <a className="btn green tall" href={`tel:${l.phone}`} onClick={() => { if (can && open) setTimeout(() => setBox('call'), 600); }}><Icon n="phone" s={16} />Call {showPhone(l.phone)}</a> : null}
      {can && open ? <Btn onClick={() => setBox('call')}><Icon n="pencil" s={15} />What happened?</Btn> : null}
      {l.phone ? <a className="btn white" href={wa(l.phone)} target="_blank" rel="noreferrer" onClick={() => { void ask(`/api/leads/${id}/touch`, { what: 'whatsapp' }).then(changed, () => {}); }}><Icon n="message-circle" s={15} />WhatsApp</a> : null}
      <Btn kind="white" onClick={() => setBox('letter')}><Icon n="mail" s={15} />Email</Btn>{l.isClient && data.mode !== 'work' ? <Btn onClick={() => go(`/client/${id}`)}><Icon n="star" s={15} />Open the client page</Btn> : null}{l.status === 'rejected' && data.mode === 'admin' ? <Btn kind="white" onClick={() => setBox('back')}><Icon n="archive-restore" s={15} />Bring back</Btn> : null}{can && open ? <Btn kind="white" onClick={() => setBox('meet')}><Icon n="video" s={15} />Book a meeting</Btn> : null}</div> : null}
    <div className="lead-grid"><Card><h2>What has happened so far</h2><StoryList list={data.story} /></Card>
      <div className="col">{open ? <div className="card do-next"><h2><Icon n="lightbulb" s={18} c="gold" />Do this next</h2><p>{l.says}.{l.nextOn ? <> <b>{due(l.nextOn, data.today) === 'late' ? `Late since ${lc(dayText(l.nextOn))}` : dayText(l.nextOn)}</b></> : null}</p></div> : null}
        {data.meetings.map((m) => <div key={m.id} className="card do-next"><h2><Icon n="video" s={18} c="purple" />Meeting</h2><p><b>{when(m.at)}</b>, {m.how}{m.investor ? `, with ${m.investor}` : ''}</p>{m.place.startsWith('http') ? <a className="link" href={m.place} target="_blank" rel="noreferrer">Join</a> : m.place ? <p>{m.place}</p> : null}</div>)}
        <Card><div className="row"><h2 className="grow">About {l.name.split(' ')[0]}</h2>{data.mode !== 'look' ? <Btn small kind="white" onClick={() => setBox('edit')}><Icon n="pencil" s={13} />Change</Btn> : null}</div>
          {data.old && data.mode === 'admin' ? <button type="button" className="link old-link" onClick={() => setBox('old')}>See the line in the old Sheet</button> : null}<dl className="facts">{([['Phone', l.phone ? showPhone(l.phone) : <span className="red">Missing</span>], ['Email', l.email ? <>{l.email}{l.badEmail ? <span className="red"> (letters come back)</span> : null}</> : <span className="red">Missing</span>], ['Stage', l.stage], ['Sector', l.sector], ['Website', l.website ? <a className="link" href={l.website} target="_blank" rel="noreferrer">{l.website.replace(/^https?:\/\//, '')}</a> : ''], ['LinkedIn', l.linkedin ? <a className="link" href={l.linkedin} target="_blank" rel="noreferrer">Open</a> : ''], ['Adverts', l.newsOk ? 'Subscribed' : 'Said stop'], ['Came in', when(l.since, false)], ['Owner', data.mode === 'admin' && open ? <OwnerPick l={l} /> : l.owner ?? 'Nobody yet']] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || <span className="mut">Not known</span>}</dd></div>)}</dl></Card></div></div>
    {box === 'old' ? <OldLines id={Number(id)} name={l.name} close={() => setBox(null)} /> : null}{box === 'call' ? <CallBox l={l} checks={data.checks} isAdmin={data.mode === 'admin'} onFix={() => setBox('edit')} close={() => setBox(null)} /> : null}{box === 'letter' ? <LetterBox id={id} name={l.name} close={() => setBox(null)} /> : null}{box === 'meet' ? <MeetBox url={`/api/leads/${id}/meet`} name={l.name} close={() => setBox(null)} /> : null}{box === 'edit' ? <EditBox l={l} close={() => setBox(null)} /> : null}{box === 'back' ? <BringBack r={{ id, name: l.name, company: l.company, why: l.rejectWhy }} close={() => setBox(null)} /> : null}
  </>;
}

const OwnerPick = ({ l }: { l: LeadFull }) => <Owner l={l} members={useMembers()} />;
export function CallBox({ l, checks: initialChecks, isAdmin, onFix, close }: { l: { id: number; name: string }; checks?: CheckItem[]; isAdmin?: boolean; onFix?: () => void; close: () => void }) {
  const { words, say } = useWords(), [r, setR] = useState<Result | null>(null), [note, setNote] = useState(''), [docNote, setDocNote] = useState(''), [next, setNext] = useState(''), [key] = useState(() => crypto.randomUUID());
  const [checks, setChecks] = useState<CheckItem[] | undefined>(initialChecks);
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const { busy, bad, run } = useWork();
  useEffect(() => { setChecks(initialChecks); }, [initialChecks]);
  useEffect(() => {
    if (r === 'join' && !checks) {
      void ask<One>(`/api/leads/${l.id}`).then((d) => setChecks(d.checks ?? []), () => {});
    }
  }, [r, checks, l.id]);
  const wait = words?.steps.find((s) => s.result === r)?.wait ?? '1', out = !!r && REJECTS.includes(r), join = r === 'join', must = !!r && !out && !join && needsDay(wait), needNote = !!r && !MISSED.includes(r), auto = r && !out && !join ? nextDay(wait, nowDay()) : null;
  const isOk = (c: CheckItem) => c.ok || !!ticked[c.id];
  const hardMissing = !isAdmin && join && checks ? checks.filter((c) => c.id !== 'papers' && !isOk(c)) : [];
  const papersMissing = !isAdmin && join && checks ? !isOk(checks.find((c) => c.id === 'papers') ?? { id: 'papers', name: '', ok: false, says: '' }) : false;
  const missingAny = join && checks ? checks.some((c) => !isOk(c)) : false;
  const save = () => run(async () => {
    const kept = await saveOrKeep(l, { result: r!, note, docNote: missingAny ? docNote : '', nextOn: out || join ? null : next || null, key });
    toast(kept ? 'No internet. Saved here, it goes out by itself.' : join ? `${l.name} is with the Admin now.` : out ? `${l.name} rests in Rejected leads.` : 'Saved. Moved to Done today.'); close(); changed();
  });
  return <PopUp close={close} label="What happened on the call?" wide><form onSubmit={(e) => { e.preventDefault(); void save(); }}><h2><Accent t="What happened on the call?" /></h2><p className="sub">Your call with {l.name}</p>
    <div className="row results" role="radiogroup" aria-label="Call result">{RESULTS.filter((x) => !REJECTS.includes(x)).map((x) => <Pick radio key={x} on={r === x} set={() => setR(x)}>{say('results', x)}</Pick>)}</div>
    <div className="rejects" role="radiogroup" aria-label="Reject outcomes">{REJECTS.map((x) => <button key={x} type="button" role="radio" aria-checked={r === x} className={'pick bad' + (r === x ? ' on' : '')} onClick={() => setR(x)}>{r === x ? <Icon n="check" s={14} w={3} /> : null}{say('results', x)}</button>)}<span><Icon n="arrow-right" s={15} />These go to Rejected leads</span></div>
    <Box label={needNote ? 'Write a short note (required)' : 'Write it in a few words'} value={note} set={setNote} maxLength={1000} placeholder={r && MISSED.includes(r) ? 'Try again in the evening' : 'What did you talk about?'} />
    {r && !out && !join ? <DayPick label={must ? (wait === 'meeting' ? 'Which day is the meeting?' : 'Which day did they say?') : 'When do we call next?'} value={next} set={setNext} /> : null}
    {auto && !next ? <p className="hint">You pick no day? Then the app says: {lc(dayText(auto))}.</p> : null}
    {join ? <div className="card"><div className="row between"><b>5-item approval checklist</b>{onFix && checks?.some((c) => !c.ok) ? <Btn small kind="white" onClick={onFix}>Fix details</Btn> : null}</div>
      {checks && checks.length ? <>
        <ul className="five">{checks.map((c) => { const on = isOk(c); return <li key={c.id} style={{ cursor: c.ok ? 'default' : 'pointer' }} onClick={() => { if (!c.ok) setTicked((t) => ({ ...t, [c.id]: !t[c.id] })); }}>
          <input type="checkbox" checked={on} disabled={c.ok} onChange={(e) => setTicked((t) => ({ ...t, [c.id]: e.target.checked }))} onClick={(e) => e.stopPropagation()} style={{ width: 17, height: 17, accentColor: '#560591' }} />
          <span className="grow"><b>{c.name}</b><small>{c.id === 'phone' && c.ok ? showPhone(c.says) : c.says}</small></span>
          <Pill tone={on ? 'G' : c.id === 'papers' ? 'A' : 'R'}>{c.ok ? 'Verified' : on ? 'Ticked' : c.id === 'papers' ? 'Comment needed' : 'Required'}</Pill>
        </li>; })}</ul>
        {missingAny ? <Box label={papersMissing ? 'Comment if CIN, DPIIT, GST or any item is not available (required)' : 'Comment for any missing item (optional)'} value={docNote} set={setDocNote} maxLength={300} placeholder="e.g. Pre-seed startup — no GST/DPIIT yet, applying next month" /> : null}
        {hardMissing.length ? <Say tone="R" icon="lock">Tick or complete the missing required items before sending to Admin.</Say> : <Say tone="G" icon="star">{l.name} is ready to send to the Admin for approval.</Say>}
      </> : <p className="mut">Loading checklist…</p>}
    </div> : null}
    <Bad e={bad} /><div className="row"><Btn submit busy={busy} off={!r || (must && !next) || (needNote && note.trim().length < 2) || hardMissing.length > 0 || (papersMissing && docNote.trim().length < 3)}><Icon n="check" s={16} />Save</Btn><Btn kind="white" onClick={close}>Not now</Btn></div></form></PopUp>;
}
export function LetterBox({ id, name, close }: { id: number; name: string; close: () => void }) {
  const [k, setK] = useState('welcome'), l = LETTERS.find((x) => x.id === k)!; const { busy, bad, run } = useWork();
  return <PopUp close={close} label="Send a letter" wide><h2><Accent t={`A letter to ${name}`} /></h2><p className="sub">One person at a time.</p><div className="row results" role="radiogroup" aria-label="Which letter?">{LETTERS.map((x) => <Pick radio key={x.id} on={k === x.id} set={() => setK(x.id)}>{x.name}</Pick>)}</div>
    <div className="quote letter-look"><b>{l.title}</b><p>Hello {name}!</p>{l.lines.map((t) => <p key={t}>{t}</p>)}{l.news ? <small>This is an advert. People who said “stop” do not get it.</small> : null}</div><Bad e={bad} />
    <div className="row"><Btn busy={busy} onClick={() => run(async () => { await ask(`/api/leads/${id}/letter`, { letter: k }); toast(`Letter to ${name} is on its way.`); close(); changed(); })}><Icon n="send" s={15} />Send</Btn><Btn kind="white" onClick={close}>Not now</Btn></div></PopUp>;
}
export function MeetBox({ url, name, close, investors, pick }: { url: string; name: string; close: () => void; investors?: { id: number; name: string }[]; pick?: number }) {
  const [f, set] = useState({ day: '', time: '16:00', how: 'Google Meet', place: '', who: '', investorId: pick ? String(pick) : '' }); const { busy, bad, run } = useWork();
  return <PopUp close={close} label="Book a meeting" wide><form onSubmit={(e) => { e.preventDefault(); void run(async () => { await ask(url, { ...f, investorId: f.investorId ? Number(f.investorId) : null }); toast('Booked. Everybody gets the link and a reminder.'); close(); changed(); }); }}><h2><Accent t="Book a meeting" /></h2><p className="sub">For {name}</p>
    {investors ? <Field label="With which investor?"><select value={f.investorId} onChange={(e) => set({ ...f, investorId: e.target.value })}><option value="">No investor, only us</option>{investors.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field> : null}
    <div className="two-in"><DayPick label="Day" value={f.day} set={(day) => set({ ...f, day })} /><Field label="Time (India)"><input type="time" value={f.time} onChange={(e) => set({ ...f, time: e.target.value })} required /></Field></div>
    <span className="lab">How do we meet?</span><div className="row results" role="radiogroup" aria-label="How do we meet?">{['Google Meet', 'Zoom', 'Phone', 'In person'].map((x) => <Pick radio key={x} on={f.how === x} set={() => set({ ...f, how: x })}>{x}</Pick>)}</div>
    {f.how === 'In person' || f.how === 'Zoom' ? <Box label={f.how === 'Zoom' ? 'The Zoom link' : 'Where?'} value={f.place} set={(place) => set({ ...f, place })} /> : null}<Box label="Who else comes?" value={f.who} set={(who) => set({ ...f, who })} /><Bad e={bad} />
    <div className="row"><Btn submit busy={busy} off={!f.day}><Icon n="send" s={15} />Book and invite all</Btn><Btn kind="white" onClick={close}>Not now</Btn></div></form></PopUp>;
}

type Form = { name: string; company: string; phone: string; email: string; source: string; about: string; stage: string; sector: string; raising: string; website: string; linkedin: string; important: string };
function LeadFields({ f, set, box, more }: { f: Form; set: (f: Form) => void; box?: string; more: boolean }) {
  const { words } = useWords(), b = (k: keyof Form, label: string, x: object = {}) => <Box label={label} value={f[k]} set={(v) => set({ ...f, [k]: v })} bad={box === k} {...x} />, s = (k: 'source' | 'stage' | 'sector' | 'important', label: string, list: { code: string; name: string }[] = [], none = true) => <Field label={label}><select value={f[k]} onChange={(e) => set({ ...f, [k]: e.target.value })}>{none ? <option value="">Not known</option> : null}{f[k] && !list.some((x) => x.code === f[k]) ? <option value={f[k]}>{f[k]}</option> : null}{list.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</select></Field>;
  return <><div className="two-in">{b('name', 'Name', { required: true, maxLength: 80 })}{b('company', 'Company')}</div><div className="two-in">{b('phone', 'Phone', { type: 'tel', placeholder: '+91' })}{b('email', 'Email', { type: 'email' })}</div>
    <div className="two-in">{s('source', more ? 'Where from?' : 'Where did you meet?', words?.sources, false)}{b('about', 'A few words')}</div>
    {more ? <><div className="two-in">{s('stage', 'Stage', words?.stages)}{s('sector', 'Sector', words?.sectors)}</div><div className="two-in">{b('raising', 'How much money?')}{s('important', 'Important?', words?.important, false)}</div><div className="two-in">{b('website', 'Website')}{b('linkedin', 'LinkedIn link')}</div></> : null}</>;
}
const EMPTY: Form = { name: '', company: '', phone: '', email: '', source: 'event', about: '', stage: '', sector: '', raising: '', website: '', linkedin: '', important: 'normal' };
export function EditBox({ l, close }: { l: LeadFull; close: () => void }) {
  const [f, set] = useState<Form>({ ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, (l as any)[k] ?? ''])) } as Form); const { busy, bad, run } = useWork();
  return <PopUp close={close} label="Change" wide><form onSubmit={(e) => { e.preventDefault(); void run(async () => { await ask(`/api/leads/${l.id}/edit`, { ...f, version: l.version }); toast('Saved.'); close(); changed(); }); }}><h2><Accent t={`Change ${l.name}`} /></h2><LeadFields f={f} set={set} box={bad?.box} more /><Bad e={bad} /><div className="row"><Btn submit busy={busy}>Save</Btn><Btn kind="white" onClick={close}>Not now</Btn></div></form></PopUp>;
}
export function AddLead({ me }: { me: Me }) {
  const [f, set] = useState(EMPTY), [known, setKnown] = useState<{ known: boolean; words?: string } | null>(null), [owner, setOwner] = useState(''), admin = me.jobs.includes('admin'); const { busy, bad, run } = useWork();
  const team = useData<{ members: { id: number; name: string }[] }>(admin ? '/api/members' : null);
  useEffect(() => { setKnown(null); if (f.phone.replace(/\D/g, '').length < 10 && !/.+@.+\..+/.test(f.email)) return; const t = setTimeout(() => { ask('/api/leads/known', { phone: f.phone, email: f.email }).then(setKnown, () => {}); }, 500); return () => clearTimeout(t); }, [f.phone, f.email]);
  return <><Head title="Add a new lead" sub="Did you meet someone new? Put them here." /><Card><form onSubmit={(e) => { e.preventDefault(); void run(async () => { const r = await ask('/api/leads/add', { ...f, ownerId: owner ? Number(owner) : null }); toast(admin ? `${f.name} is in the list.` : `${f.name} is with the Admin now.`); changed(); go(admin ? `/lead/${r.id}` : '/today'); }); }}>
    <LeadFields f={f} set={set} box={bad?.box} more={admin} />{admin ? <Field label="Who will call?"><select value={owner} onChange={(e) => setOwner(e.target.value)}><option value="">Pick for me (least busy)</option>{team.data?.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field> : null}
    {known ? known.known ? <Say tone="A" icon="copy">{known.words}</Say> : <Say tone="G" icon="circle-check">We looked: nobody else has this phone or email.</Say> : null}<Bad e={bad} />
    <Btn submit busy={busy} off={known?.known}><Icon n="send" s={16} />{admin ? 'Add' : 'Send to the Admin'}</Btn></form></Card></>;
}

export function MyClients() {
  const { data, bad } = useData<{ list: { id: number; name: string; company: string; status: string; backNote: string; profile: number; onPlatform: boolean }[] }>('/api/leads/clients');
  const [filter, setFilter] = useState<'all' | 'client' | 'review' | 'platform'>('all'), [find, setFind] = useState('');
  if (!data) return <Wait bad={bad} />;
  const back = data.list.filter((c) => c.status === 'open'), rest = data.list.filter((c) => c.status !== 'open');
  const onboarded = rest.filter((c) => c.status !== 'review'), wait = rest.filter((c) => c.status === 'review'), onPlat = rest.filter((c) => c.onPlatform);
  const qLower = find.toLowerCase();
  const base = filter === 'client' ? onboarded : filter === 'review' ? wait : filter === 'platform' ? onPlat : rest;
  const shown = base.filter((c) => !find || `${c.name} ${c.company}`.toLowerCase().includes(qLower));
  const toggle = (k: 'client' | 'review' | 'platform') => setFilter((prev) => (prev === k ? 'all' : k));
  return <><Head title="Onboarded clients" sub="The people I brought to FundRaiseo" />
    <div className="stats">
      <div className={`card stat can green${filter === 'client' ? ' stat-on' : ''}`} role="button" tabIndex={0} onClick={() => toggle('client')} onKeyDown={(e) => { if (e.key === 'Enter') toggle('client'); }}><span className="k">My clients</span><b>{onboarded.length}</b></div>
      <div className={`card stat can${filter === 'review' ? ' stat-on' : ''}`} role="button" tabIndex={0} onClick={() => toggle('review')} onKeyDown={(e) => { if (e.key === 'Enter') toggle('review'); }}><span className="k">Waiting for the Admin</span><b>{wait.length}</b>{back.length ? <small>and {back.length} sent back</small> : null}</div>
      <div className={`card stat can purple${filter === 'platform' ? ' stat-on' : ''}`} role="button" tabIndex={0} onClick={() => toggle('platform')} onKeyDown={(e) => { if (e.key === 'Enter') toggle('platform'); }}><span className="k">On the platform</span><b>{onPlat.length}</b></div>
    </div>
    <div className="cl-bar">
      <Tabs on={filter} set={(x) => setFilter(x as 'all' | 'client' | 'review' | 'platform')} list={[['all', `All ${rest.length}`], ['client', `My clients ${onboarded.length}`], ['review', `Waiting ${wait.length}`], ['platform', `On platform ${onPlat.length}`]]} />
      <span className="srch cl-srch"><Icon n="search" s={14} /><input aria-label="Find a client" placeholder="Find a client..." value={find} onChange={(e) => setFind(e.target.value)} /></span>
    </div>
    {back.map((c) => <div key={c.id} className="card act back-note"><Icon n="undo-2" s={24} c="gold" /><p><b>Sent back: {c.name}</b><br />{c.backNote}</p><Btn small onClick={() => go(`/lead/${c.id}`)}>Fix it</Btn></div>)}
    {shown.length ? <div className="cl-grid">{shown.map((c) => {
      const waiting = c.status === 'review', tone = waiting ? 'amber' : 'green';
      return <div key={c.id} className={`cl-card cl-${tone}`} role="button" tabIndex={0} onClick={() => go(`/lead/${c.id}`)} onKeyDown={(e) => { if (e.key === 'Enter') go(`/lead/${c.id}`); }}>
        <div className="cl-top">
          <div className="cl-who-row"><Face name={c.name} s={32} /><div className="cl-who"><b>{c.name}</b><small>{c.company || 'No company yet'}</small></div></div>
          <span className={`cl-badge ${tone}`}>{waiting ? 'Waiting' : 'Onboarded'}</span>
        </div>
        <div className="cl-mid-row"><p className="cl-note">Page ready: <b>{c.profile}%</b></p>{c.onPlatform ? <Pill tone="P">On FundRaiseo</Pill> : null}</div>
        <Bar n={c.profile} />
        <div className="cl-foot"><span className="cl-meta">{waiting ? 'With Admin' : 'Active client'}</span><span className="cl-acts"><button type="button" className="cl-pill main" onClick={(e) => { e.stopPropagation(); go(`/lead/${c.id}`); }}>Open</button></span></div>
      </div>;
    })}</div> : <Empty icon="star" title="Nobody yet">When a lead wants to join, they come here.</Empty>}
    <p className="mut under-list"><Icon n="circle-check" s={16} c="green" />Once the Admin says yes, my job is done. I can still look.</p></>;
}
export const Bar = ({ n }: { n: number }) => <span className="bar"><i style={{ width: `${Math.min(100, Math.max(0, n))}%` }} /></span>;
export function MyRejected() {
  const { data, bad } = useData<{ list: { id: number; code: string; name: string; company: string; why: string; note: string; at: string }[] }>('/api/leads/rejected'); if (!data) return <Wait bad={bad} />;
  return <><Head title="Rejected leads" sub="Not interested, rejected, or a wrong number" />{data.list.length ? <Table head={['Lead ID', 'Name', 'Company', 'Why', 'Note', 'When']} rows={data.list.map((r) => ({ key: r.id, to: `/lead/${r.id}`, cells: [<Code c={r.code} />, <b>{r.name}</b>, r.company, <ResultPill r={r.why} />, r.note, when(r.at, false)] }))} /> : <Empty icon="ban" title="Nobody here" />}
    <div className="card hintcard"><Icon n="archive-restore" s={26} w={1.7} c="purple" /><p><b>Nobody is thrown away.</b> They rest here. Only the Admin can bring them back.</p></div></>;
}
const KIND: Record<string, string> = { journey: 'Update', investor: 'Investor meeting', setup: 'Platform set-up', papers: 'Papers check', note: 'Note', call: 'Call', old: 'From the old Sheet' };
export function History() {
  const { data, bad } = useData<{ counts: { today: number; week: number; meetings: number }; list: { id: number; at: string; kind: string; result: string | null; note: string; job: string; leadId: number; code: string; name: string }[] }>('/api/leads/history'); if (!data) return <Wait bad={bad} />;
  return <><Head title="My history" sub="Every call I made, newest on top" /><div className="stats"><Stat k="Calls today" n={data.counts.today} /><Stat k="This week" n={data.counts.week} /><Stat k="Meetings booked" n={data.counts.meetings} tone="green" /></div>
    {data.list.length ? <Table head={['When', 'Lead ID', 'Name', 'What happened', 'My note']} rows={data.list.map((c) => ({ key: c.id, to: c.job === 'delight' ? `/client/${c.leadId}` : `/lead/${c.leadId}`, cells: [when(c.at), <Code c={c.code} />, <b>{c.name}</b>, c.result ? <ResultPill r={c.result} /> : <Pill>{KIND[c.kind] ?? c.kind}</Pill>, c.note] }))} /> : <Empty icon="history" title="No calls yet" />}</>;
}
export const FaceName = Face;
