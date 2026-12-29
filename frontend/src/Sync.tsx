// The sync status in the top bar: turning arrows while new leads come in, then "Synced 10 mins ago". Red when one of them stopped. Only the Admin has it.
import { useEffect, useRef, useState } from 'react';
import { lc } from '../../shared/days.ts';
import { when } from './common.tsx';
import { go } from './lib.ts';
import { Icon } from './parts.tsx';
export type Sync = { at: string | null; mins: number; busy: boolean; stopped: string[]; sheet: string | null };
const some = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many} ago`;
export const ago = (m: number) => m < 1 ? 'just now' : m < 60 ? some(m, 'min', 'mins') : m < 1440 ? some(Math.floor(m / 60), 'hour', 'hours') : some(Math.floor(m / 1440), 'day', 'days');
export function SyncPill({ s }: { s: Sync }) {
  const mark = s.at ?? s.sheet, last = useRef(mark), [turn, setTurn] = useState(false), bad = s.stopped.length;
  // Most syncs are over in less than a second, so the arrows turn a little longer: you can see that something came in.
  useEffect(() => { if (mark === last.current) return; last.current = mark; setTurn(true); const t = setTimeout(() => setTurn(false), 2600); return () => clearTimeout(t); }, [mark]);
  const busy = s.busy || turn, words = busy ? 'Syncing…' : bad ? (bad === 1 ? `${s.stopped[0]} stopped` : `${bad} syncs stopped`) : s.at ? `Synced ${ago(s.mins)}` : s.sheet ? `Sheet read ${lc(when(s.sheet))}` : 'Not connected yet';
  return <button type="button" className={'sync' + (busy ? ' busy' : bad ? ' bad' : '')} aria-label={`${words}. Open Syncs`} title={words} onClick={() => go('/syncs')}><Icon n={!busy && bad ? 'unplug' : 'refresh-cw'} s={15} /><span>{words}</span></button>;
}
