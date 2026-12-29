// Picture book pages 3 and 5: the Admin opens the door, picks the jobs, and picks the papers.
import { useCallback, useEffect, useState } from 'react';
import { showPhone } from '../../shared/door.ts';
import { cleanJobs, JOB_LONG, JOB_NAME, JOBS, jobsText, type Job } from '../../shared/jobs.ts';
import { isChanged, LEVEL_NAME, LEVEL_NOTE, LEVEL_PAPERS, LEVELS, LOOK_NAME, LOOKS, PAPER_NAME, papersText, type PaperKind, type Papers } from '../../shared/papers.ts';
import { ago, ask, go, useFill, useWork } from './lib.ts';
import { Accent, Bad, Box, Btn, Card, Face, Head, Icon, Pick, Pill, Say, SixBoxes } from './parts.tsx';
import { changed, useData, Wait } from './common.tsx';
import { DoorLink, isHere } from './Here.tsx';
import type { Me } from './Shell.tsx';

type Req = { id: number; kind: 'come_in' | 'more'; personId: number | null; name: string; email: string; phone: string; wants: Job[]; note: string; at: string; jobs: Job[] | null; papers: Papers | null };
type Person = { takes: string[]; most: number; away: boolean; open: number; roadshows: number; hasPhone: boolean; id: number; name: string; email: string; phone: string | null; status: 'invited' | 'active'; jobs: Job[]; papers: Papers; since: string; lastIn: string | null; lockedUntil: string | null };
type Blocked = { id: number; name: string; email: string; note: string; at: string; by: string };
type All = { requests: Req[]; people: Person[]; blocked: Blocked[] };

export function Team({ me, rest, reload }: { me: Me; rest: string[]; reload: () => Promise<void> }) {
  const [all, setAll] = useState<All | null>(null), [said, setSaid] = useState(''), first = useWork();
  const load = useCallback(async () => { setAll(await ask<All>('/api/team')); }, []);
  useEffect(() => { void first.run(load); }, [load, me, rest[0]]); // fresh when I change the tab, and whenever my own things are fresh
  const done = async (words: string) => { setSaid(words); await load(); await reload(); };
  if (!all) return first.bad ? <Bad e={first.bad} /> : <div className="wait">One moment…</div>;
  if (rest[0] === 'add') return <AddPerson done={done} />;
  if (rest[0] === 'leave') { const p = all.people.find((x) => x.id === Number(rest[1])); return p ? <Leaving p={p} done={done} /> : null; }
  if (rest[0] === 'lost') { const p = all.people.find((x) => x.id === Number(rest[1])); return p ? <LostPhone p={p} done={done} /> : null; }
  if (rest[0] === 'person') {
    const p = all.people.find((x) => x.id === Number(rest[1]));
    return p ? <OnePerson key={p.id} p={p} me={me} done={done} said={said} /> : <Say tone="A" icon="circle-x">We cannot find this person.</Say>;
  }
  const tab = rest[0] === 'people' || rest[0] === 'blocked' ? rest[0] : rest[0] === 'requests' || all.requests.length ? 'requests' : 'people';
  const n = all.requests.length;
  return <>
    <Head title="Team & access" sub={tab === 'requests' ? (n ? `${n} ${n === 1 ? 'person is' : 'people are'} asking` : 'Nobody is asking') : 'Who can come in, and what can they do?'}><Btn onClick={() => go('/team/add')}><Icon n="plus" s={15} />Add a person</Btn></Head>
    <div className="tabs" role="tablist">{([['requests', `Requests ${n}`], ['people', `Team ${all.people.length}`], ['blocked', `Blocked ${all.blocked.length}`]] as const).map(([t, w]) => <button key={t} type="button" role="tab" aria-selected={t === tab} className={t === tab ? 'on' : ''} onClick={() => { setSaid(''); go('/team/' + t); }}>{w}</button>)}</div>
    {said ? <Say tone="G" icon="circle-check">{said}</Say> : null}
    {tab === 'requests' ? (n ? <div className="col">{all.requests.map((r) => <OneRequest key={r.id} r={r} done={done} />)}</div> : <div className="card soon"><Icon n="door-open" s={38} w={1.5} c="purple" /><h2>Nobody waits at the door</h2><p>New requests show up here by themselves.</p></div>) : null}
    {tab === 'people' ? <><div className="card list scroll auto"><table><thead><tr><th>Person</th><th>Job</th><th>Papers</th><th className="r">LinkedIn</th><th className="r">Meta</th><th className="r">Platform</th><th className="r">Most a day</th><th>Last came in</th><th /></tr></thead><tbody>{all.people.map((p) => (
      <tr key={p.id} onClick={() => go(`/team/person/${p.id}`)}><td><a href={`/team/person/${p.id}`} className="who-link" onClick={(e) => { e.preventDefault(); e.stopPropagation(); go(`/team/person/${p.id}`); }}><Face name={p.name} s={28} /><span><b>{p.name}</b><small>{p.email}</small></span></a></td>
        <td><Pill tone={p.jobs.includes('admin') ? 'P' : 'N'}>{jobsText(p.jobs)}</Pill></td><td>{p.jobs.includes('delight') ? papersText(p.papers) : <span className="mut">-</span>}</td>{(['linkedin', 'meta', 'platform'] as const).map((t) => <td key={t} className="r">{p.jobs.includes('member') ? p.takes.includes(t) ? <span className="green"><Icon n="check" s={15} w={3} /><span className="hide">yes</span></span> : <span className="mut">no</span> : <span className="mut">-</span>}</td>)}<td className="r">{p.jobs.includes('member') ? p.most : <span className="mut">-</span>}</td>
        <td>{p.lockedUntil ? <Pill tone="R">Locked</Pill> : p.status === 'invited' ? <Pill tone="A">Has a letter</Pill> : p.away ? <Pill tone="A">Away</Pill> : ago(p.lastIn)}</td><td><Icon n="chevron-right" /></td></tr>))}</tbody></table></div>
      <div className="card hintcard"><Icon n="hand-heart" s={26} w={1.8} c="gold" /><p><b>Press a person</b> to choose the jobs, or if they are away, lost a phone or are leaving.</p></div></> : null}
    {tab === 'blocked' ? (all.blocked.length ? <div className="card list scroll auto"><table><thead><tr><th>Person</th><th>Note</th><th>Said no</th></tr></thead><tbody>{all.blocked.map((b) => <tr key={b.id}><td><span className="who-link"><Face name={b.name} s={28} /><span><b>{b.name}</b><small>{b.email}</small></span></span></td><td className="wrap">{b.note || '-'}</td><td>{ago(b.at)}, by {b.by}</td></tr>)}</tbody></table></div> : <div className="card soon"><Icon n="ban" s={38} w={1.5} c="purple" /><h2>Nobody is blocked</h2><p>People you say no to are listed here. They can ask again.</p></div>) : null}
  </>;
}

const Jobs = ({ jobs, set, long }: { jobs: Job[]; set: (j: Job[]) => void; long?: boolean }) => <div className="row">{JOBS.map((j) => <Pick key={j} on={jobs.includes(j)} set={(on) => set(cleanJobs(on ? [...jobs, j] : jobs.filter((x) => x !== j)))}>{long && j === 'member' ? JOB_LONG[j] : JOB_NAME[j]}</Pick>)}</div>;

/** Three ready-made levels. One press, and the right things open. Then change one line if needed. */
export function PapersPick({ name, a, set }: { name: string; a: Papers; set: (p: Papers) => void }) {
  return <>
    <div className="levels" role="radiogroup" aria-label="Papers level">{LEVELS.map((l) => <button key={l} type="button" role="radio" aria-checked={a.level === l} className={a.level === l ? 'on' : ''} onClick={() => set(LEVEL_PAPERS[l])}><span><b>{LEVEL_NAME[l]}{a.level === l && isChanged(a) ? <em> changed</em> : null}</b><small>{LEVEL_NOTE[l]}</small></span><Icon n={a.level === l ? 'circle-check' : 'circle'} s={17} /></button>)}</div>
    <div className="card looks"><div className="looks-head"><span>What</span><span>Can {name} open it?</span></div>{(Object.keys(PAPER_NAME) as PaperKind[]).map((k) => <div key={k} className="look"><b>{PAPER_NAME[k]}</b><div className="seg" role="radiogroup" aria-label={PAPER_NAME[k]}>{LOOKS.map((x) => <button key={x} type="button" role="radio" aria-checked={a[k] === x} className={a[k] === x ? (x === 'no' ? 'off' : 'on') : ''} onClick={() => set({ ...a, [k]: x })}>{LOOK_NAME[x]}</button>)}</div></div>)}</div>
  </>;
}

function OneRequest({ r, done }: { r: Req; done: (w: string) => Promise<void> }) {
  const more = r.kind === 'more';
  const [jobs, setJobs] = useState<Job[]>(cleanJobs([...(r.jobs ?? []), ...r.wants])), [papers, setPapers] = useState<Papers>(more ? LEVEL_PAPERS.documents : LEVEL_PAPERS.basic), [no, setNo] = useState(false);
  const { busy, bad, run } = useWork();
  const yes = () => run(async () => { await ask(`/api/requests/${r.id}/yes`, { jobs, papers }); await done(more ? `${r.name} has the new access now.` : `${r.name} gets an email with the door link.`); });
  return (
    <Card c="request">
      <div className="req-top"><Face name={r.name} s={44} /><div className="grow"><h2>{more ? `${r.name} asks for Customer Delight` : r.name}</h2><p className="mut">{r.email}{r.phone ? ` · ${showPhone(r.phone)}` : ''}</p><p className="mut">Asked {ago(r.at)}</p></div>
        {r.phone ? <a className="btn white small" href={`tel:${r.phone}`}><Icon n="phone" s={15} />Call to check</a> : null}<Pill tone="A">Waiting</Pill></div>
      {r.note ? <p className="quote">“{r.note}”</p> : null}
      <h3>{more ? 'Jobs' : `What can ${r.name} do? Pick one or more.`}</h3><Jobs jobs={jobs} set={setJobs} long={!more} />
      {jobs.includes('admin') ? <Say tone="A" icon="crown">An Admin sees everything and can let people in.</Say> : null}
      {jobs.includes('delight') ? <><h3>Which papers can {r.name} open?</h3><PapersPick name={r.name} a={papers} set={setPapers} /></> : null}
      <Bad e={bad} />
      {no ? <div className="row sure"><b>Say no to {r.name}?</b><span className="mut">{more ? `${r.name} gets a message.` : `${r.name} gets a kind email.`}</span><Btn kind="red" busy={busy} onClick={() => run(async () => { await ask(`/api/requests/${r.id}/no`, {}); await done(`You said no to ${r.name}.`); })}>Yes, say no</Btn><Btn kind="white" onClick={() => setNo(false)}>Go back</Btn></div>
        : <div className="row"><Btn kind="green" busy={busy} off={!jobs.length} onClick={yes}><Icon n="check" s={15} />{more ? 'Yes, give access' : `Yes, let ${r.name} in`}</Btn><Btn kind="no" onClick={() => setNo(true)}><Icon n="x" s={15} />No</Btn>{jobs.includes('delight') ? <span className="mut">Only for clients you give to {r.name}.</span> : null}</div>}
    </Card>
  );
}

function OnePerson({ p, me, done, said }: { p: Person; me: Me; done: (w: string) => Promise<void>; said: string }) {
  const [jobs, setJobs] = useState(p.jobs), [papers, setPapers] = useState(p.papers); const save = useWork(), side = useWork(), [link, setLink] = useState(false);
  const same = jobs.join() === p.jobs.join() && JSON.stringify(papers) === JSON.stringify(p.papers);
  return <>
    <button type="button" className="link back" onClick={() => go('/team/people')}>‹ All people</button>
    <div className="req-top"><Face name={p.name} s={44} /><div className="grow"><h1>{p.name}</h1><p className="mut">{p.email}{p.phone ? ` · ${showPhone(p.phone)}` : ''}</p></div>{p.lockedUntil ? <Pill tone="R">Locked</Pill> : p.status === 'invited' ? <Pill tone="A">Has a letter</Pill> : p.lastIn ? <Pill tone="G">Last came in: {ago(p.lastIn)}</Pill> : <Pill>Did not come in yet</Pill>}</div>
    {said ? <Say tone="G" icon="circle-check">{said}</Say> : null}
    <Bad e={side.bad} />
    {p.lockedUntil ? <div className="card act"><Icon n="lock" s={24} c="red" /><p><b>The door is locked</b> after 5 wrong tries. Is it really {p.name}? Then open it.</p><Btn busy={side.busy} onClick={() => side.run(async () => { await ask(`/api/people/${p.id}/unlock`, {}); await done(`${p.name} can try again now.`); })}><Icon n="lock-open" s={16} />Unlock</Btn></div> : null}
    {link ? <DoorLink id={p.id} name={p.name} close={() => setLink(false)} /> : null}
    {p.status === 'invited' && !isHere() ? <div className="card act"><Icon n="mail" s={24} c="purple" /><p><b>{p.name} did not come in yet.</b> The door link works for 48 hours.</p><Btn kind="white" busy={side.busy} onClick={() => side.run(async () => { await ask(`/api/people/${p.id}/send-link`, {}); await done('A new letter is on its way. The old link stopped.'); })}>Send it again</Btn></div> : null}
    <Card c="request">
      <h3>Jobs</h3><Jobs jobs={jobs} set={setJobs} />
      {jobs.includes('delight') ? <><h3>Which papers can {p.name} open?</h3><PapersPick name={p.name} a={papers} set={setPapers} /></> : null}
      <Bad e={save.bad} />
      <div className="row"><Btn busy={save.busy} off={same || !jobs.length} onClick={() => save.run(async () => { await ask(`/api/people/${p.id}/access`, { jobs, papers }); await done(p.id === me.id ? 'Saved. Your own menu changed.' : `Saved. It works at once for ${p.name}.`); })}><Icon n="check" s={16} />Save</Btn>{jobs.length ? null : <span className="mut">Pick one job or more.</span>}</div>
    </Card>
    {p.jobs.includes('member') ? <NewLeads p={p} done={done} /> : null}
    <div className="four">{p.hasPhone && p.id !== me.id ? <FourCard icon="smartphone" title="Lost phone" text="Connect a new one" act={() => go(`/team/lost/${p.id}`)} /> : null}{isHere() ? p.id !== me.id ? <FourCard icon="key-round" title="Door link" text={`So ${p.name} can come in on this Mac`} act={() => setLink(true)} /> : null : p.status === 'active' ? <FourCard icon="key-round" title="New password" text="A letter to pick a new one" act={() => side.run(async () => { await ask(`/api/people/${p.id}/new-password`, {}); await done(`${p.name} gets a letter to pick a new password.`); })} /> : null}{p.jobs.includes('member') ? <FourCard icon="palmtree" title={p.away ? 'Back again' : 'Away'} text={p.away ? 'New leads come again' : `No new leads until ${p.name} is back`} act={() => side.run(async () => { await ask(`/api/people/${p.id}/takes`, { takes: p.takes, most: p.most, away: !p.away }); await done(p.away ? `${p.name} gets new leads again.` : `${p.name} is away. The others get the new leads.`); })} /> : null}{p.id !== me.id ? <FourCard icon="door-open" title="Leaving" text="Stop access and hand over" act={() => go(`/team/leave/${p.id}`)} /> : null}</div>
  </>;
}

const FourCard = ({ icon, title, text, act }: { icon: string; title: string; text: string; act: () => void }) => <button type="button" className="card four-card" onClick={act}><Icon n={icon} s={21} c="purple" /><span><b>{title}</b><small>{text}</small></span></button>;
function NewLeads({ p, done }: { p: Person; done: (w: string) => Promise<void> }) {
  const [takes, setTakes] = useState(p.takes), [most, setMost] = useState(String(p.most)); const { busy, bad, run } = useWork(), same = takes.length === p.takes.length && takes.every((t) => p.takes.includes(t)) && Number(most) === p.most;
  return <Card c="request"><h3>New leads from</h3><div className="row">{([['linkedin', 'LinkedIn'], ['meta', 'Meta'], ['platform', 'Platform']] as const).map(([t, w]) => <Pick key={t} on={takes.includes(t)} set={(on) => setTakes(on ? [...takes, t] : takes.filter((x) => x !== t))}>{w}</Pick>)}</div><div className="row small-box"><Box label="Most a day" type="number" min={0} max={200} value={most} set={setMost} /><p className="mut">Has now: {p.open} open {p.open === 1 ? 'lead' : 'leads'}{p.jobs.includes('delight') ? ` and ${p.roadshows} ${p.roadshows === 1 ? 'roadshow' : 'roadshows'}` : ''}</p></div><Bad e={bad} /><div className="row"><Btn busy={busy} off={same || most === ''} onClick={() => run(async () => { await ask(`/api/people/${p.id}/takes`, { takes, most: Number(most), away: p.away }); await done('Saved. It works for the next new lead.'); })}><Icon n="check" s={16} />Save</Btn></div></Card>;
}
function AddPerson({ done }: { done: (w: string) => Promise<void> }) {
  const [f, set] = useState({ name: '', email: '', phone: '' }), [jobs, setJobs] = useState<Job[]>(['member']), [papers, setPapers] = useState<Papers>(LEVEL_PAPERS.basic); const { busy, bad, run } = useWork();
  return <><button type="button" className="link back" onClick={() => go('/team/people')}>‹ All people</button><Head title="Add a person" sub={isHere() ? 'After this you make a door link for them' : 'They get an email with the door link'} /><Card c="request"><form onSubmit={(e) => { e.preventDefault(); void run(async () => { const r = await ask('/api/people/add', { ...f, jobs, papers }); await done(isHere() ? `${f.name} is in the team. Now make the door link.` : `${f.name} gets an email with the door link.`); go(`/team/person/${r.id}`); }); }}><div className="two-in"><Box label="Name" value={f.name} set={(name) => set({ ...f, name })} required bad={bad?.box === 'name'} autoFocus /><Box label="Phone" type="tel" value={f.phone} set={(phone) => set({ ...f, phone })} required placeholder="+91" bad={bad?.box === 'phone'} /></div><Box label="Work email" type="email" value={f.email} set={(email) => set({ ...f, email })} required bad={bad?.box === 'email'} /><h3>What can they do? Pick one or more.</h3><Jobs jobs={jobs} set={setJobs} long />{jobs.includes('admin') ? <Say tone="A" icon="crown">An Admin sees everything and can let people in.</Say> : null}{jobs.includes('delight') ? <><h3>Which papers can they open?</h3><PapersPick name={f.name || 'this person'} a={papers} set={setPapers} /></> : null}<Bad e={bad} /><div className="row"><Btn submit busy={busy} off={!jobs.length}><Icon n="send" s={15} />Add</Btn></div></form></Card></>;
}
function LostPhone({ p, done }: { p: Person; done: (w: string) => Promise<void> }) {
  const [saw, setSaw] = useState(false), [code, setCode] = useState(''); const { busy, bad, run } = useWork(); useFill((d) => { if (d.code) setCode(d.code); });
  return <><button type="button" className="link back" onClick={() => go(`/team/person/${p.id}`)}>‹ {p.name}</button><Card c="request narrow"><div className="req-top"><Face name={p.name} s={44} /><div><h1><Accent t={`${p.name} lost the phone`} /></h1><p className="mut">Do these three things</p></div></div>
    <ol className="do-three"><li><b>See {p.name} first</b><p>On a video call, or in person. Do not trust a call from the lost number.</p><Pick on={saw} set={setSaw}>Yes, I saw {p.name}</Pick></li><li className={saw ? '' : 'later-step'}><b>Type your own phone code</b><p>So we know it is really you.</p><SixBoxes value={code} set={setCode} auto={false} /></li><li className={saw && code.length === 6 ? '' : 'later-step'}><b>Stop the old phone</b><p>It stops at once, and the old password too. {p.name} gets an email to connect the new one.</p><Bad e={bad} /><Btn kind="red" busy={busy} off={!saw || code.length !== 6} onClick={() => run(async () => { try { await ask(`/api/people/${p.id}/lost-phone`, { saw, code }); } catch (e) { setCode(''); throw e; } await done(`${p.name}'s old phone is stopped. A letter is on its way.`); go(`/team/person/${p.id}`); })}>Do it now</Btn></li></ol><p className="mut">An Admin lost a phone? Another Admin does this. So we always need two Admins.</p></Card></>;
}
type Work = { leads: number; brought: number; clients: { id: number; name: string; roadshow: boolean; mis: boolean }[]; members: { id: number; name: string; away: boolean }[]; helpers: { id: number; name: string }[] };
function Leaving({ p, done }: { p: Person; done: (w: string) => Promise<void> }) {
  const { data: d, bad: b } = useData<Work>(`/api/people/${p.id}/work`), [to, setTo] = useState<number[] | null>(null), [cl, setCl] = useState<number | null>(null); const { busy, bad, run } = useWork(); if (!d) return <Wait bad={b} />; const team = to ?? d.members.filter((m) => !m.away).map((m) => m.id);
  return <><button type="button" className="link back" onClick={() => go(`/team/person/${p.id}`)}>‹ {p.name}</button><Card c="request narrow"><div className="req-top"><Face name={p.name} s={44} /><div><h1><Accent t={`${p.name} is leaving`} /></h1><p className="mut">Who gets the work?</p></div></div>
    {d.leads ? <><h3><b className="big-n">{d.leads}</b> open {d.leads === 1 ? 'lead' : 'leads'}: share them, least busy first</h3><div className="row">{d.members.map((m) => <Pick key={m.id} on={team.includes(m.id)} set={(on) => setTo(on ? [...team, m.id] : team.filter((x) => x !== m.id))}>{m.name}{m.away ? ' (away)' : ''}</Pick>)}</div></> : <p className="mut">No open leads.</p>}
    {d.clients.length ? <><h3><b className="big-n">{d.clients.length}</b> {d.clients.length === 1 ? 'client' : 'clients'}: {d.clients.map((c) => c.name).join(', ')}</h3><div className="row">{d.helpers.map((m) => <Pick key={m.id} on={cl === m.id} set={() => setCl(m.id)}>{m.name}</Pick>)}<Pick on={cl === null} set={() => setCl(null)}>I choose later</Pick></div></> : null}
    <ul className="ticks">{['Signed out of every computer and phone at once.', 'The new people get a message, with the whole story.', 'The name stays on the old calls. Nothing is lost.'].map((t) => <li key={t} className="ok"><Icon n="circle-check" s={15} />{t}</li>)}</ul><Bad e={bad} /><div className="row"><Btn kind="red" busy={busy} off={!!d.leads && !team.length} onClick={() => run(async () => { const r = await ask(`/api/people/${p.id}/leave`, { leadsTo: d.leads ? team : [], clientsTo: cl }); await done(`${p.name} is out. ${r.leads} leads and ${r.clients} clients were handed over.`); changed(); go('/team/people'); })}>Stop access and hand over</Btn><Btn kind="white" onClick={() => go(`/team/person/${p.id}`)}>Go back</Btn></div></Card></>;
}
