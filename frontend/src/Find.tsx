// "Find a name" in the top bar. It only finds people I am allowed to see.
import { useEffect, useRef, useState } from 'react';
import type { Me } from './Shell.tsx';
import { ask, go, usePath } from './lib.ts';
import { Face, Icon } from './parts.tsx';
const STATE: Record<string, string> = { asked: 'New', open: 'Open lead', review: 'Waiting for the Admin', client: 'Client', rejected: 'Rejected' };
type Found = { id: number; code: string; name: string; company: string; status: string; owner?: string | null; helps?: boolean };
export function Find({ me }: { me: Me }) {
  const ref = useRef<HTMLInputElement>(null);
  const open = (l: Found) => go(`/${l.status === 'client' && (me.jobs.includes('admin') || me.jobs.includes('delight')) && l.helps !== false ? 'client' : 'lead'}/${l.id}`);
  const [t, set] = useState(''), [list, setList] = useState<Found[] | null>(null), [total, setTotal] = useState(0), path = usePath();
  useEffect(() => { set(''); setList(null); setTotal(0); }, [path]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); ref.current?.focus(); ref.current?.select(); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  useEffect(() => { if (t.trim().length < 2) { setList(null); setTotal(0); return; } let on = true; const x = setTimeout(() => { ask('/api/find', { find: t }).then((r) => { if (on) { setList(r.list); setTotal(r.total ?? r.list.length); } }, () => {}); }, 220); return () => { on = false; clearTimeout(x); }; }, [t]);
  const showAll = () => { const q = encodeURIComponent(t.trim()); set(''); setList(null); go(`${me.jobs.includes('admin') ? '/leads' : '/my-leads'}?find=${q}`); };
  return <div className="srch" role="search"><Icon n="search" s={14} /><input ref={ref} id="global-find" placeholder="Search Name, Company, Number or ID (⌘K)" aria-label="Search Name, Company, Number or ID" value={t} onChange={(e) => set(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') set(''); if (e.key === 'Enter' && list?.[0]) open(list[0]); }} />
    {t ? <button type="button" aria-label="Clear" onClick={() => set('')}><Icon n="x" s={14} /></button> : null}
    {list ? <div className="card found">{list.length ? <>{list.map((l) => <button key={l.id} type="button" onClick={() => open(l)}><Face name={l.name} s={26} /><span className="grow"><b>{l.name}</b><small>{[l.company, l.owner ? `with ${l.owner}` : ''].filter(Boolean).join(' · ')}</small></span><small>{STATE[l.status]} {l.code}</small></button>)}{total > list.length ? <button type="button" className="found-all" onClick={showAll}><b>{total} found, show all</b><Icon n="arrow-right" s={14} /></button> : null}</> : <p className="mut">Nobody found.</p>}</div> : null}</div>;
}
