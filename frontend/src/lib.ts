// Small helpers: talk to the server, change page, say how long ago.
import { useEffect, useState } from 'react';

export class Oops extends Error { constructor(message: string, public status: number, public locked = 0, public box = '') { super(message); } }

/** Where are we? here = the real leads, on this computer only. */
export const place = { here: false };

export async function ask<T = any>(url: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new Oops('We cannot reach the app. Is it still running?', 0); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && url.startsWith('/api/me')) window.dispatchEvent(new Event('signed-out'));
    throw new Oops(data.message ?? 'Something went wrong. Please try again.', r.status, data.locked, data.box);
  }
  return data;
}

export function go(path: string, replace = false) {
  if (path !== location.pathname + location.hash) history[replace ? 'replaceState' : 'pushState'](null, '', path);
  window.dispatchEvent(new Event('moved'));
}
export function usePath() {
  const [path, set] = useState(location.pathname);
  useEffect(() => {
    const on = () => set(location.pathname);
    window.addEventListener('popstate', on); window.addEventListener('moved', on);
    return () => { window.removeEventListener('popstate', on); window.removeEventListener('moved', on); };
  }, []);
  return path;
}
/** Runs a button's work: shows "busy", catches the friendly error. */
export function useWork() {
  const [busy, setBusy] = useState(false), [bad, setBad] = useState<Oops | null>(null);
  const run = async (work: () => Promise<unknown>) => {
    if (busy) return; setBusy(true); setBad(null);
    try { await work(); } catch (e) { setBad(e instanceof Oops ? e : new Oops('Something went wrong. Please try again.', 0)); } finally { setBusy(false); }
  };
  return { busy, bad, run, setBad };
}
export function ago(when: string | null) {
  if (!when) return 'not yet';
  const m = Math.floor((Date.now() - new Date(when).getTime()) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return m === 1 ? '1 minute ago' : `${m} minutes ago`;
  if (m < 24 * 60) { const h = Math.floor(m / 60); return h === 1 ? '1 hour ago' : `${h} hours ago`; }
  const d = Math.floor(m / 1440); return d === 1 ? '1 day ago' : `${d} days ago`;
}
/** Remembers the list you came from, so Previous / Next walk through it and Back keeps your place. */
export const listTrail = {
  save(kind: 'lead' | 'client', ids: number[], back: string) {
    try { sessionStorage.setItem(`trail:${kind}`, JSON.stringify({ ids: ids.slice(0, 500), back })); } catch { /* fine */ }
  },
  get(kind: 'lead' | 'client', currentId: number): { prev: number | null; next: number | null; back: string | null } {
    try {
      const raw = sessionStorage.getItem(`trail:${kind}`); if (!raw) return { prev: null, next: null, back: null };
      const { ids, back } = JSON.parse(raw) as { ids: number[]; back: string };
      const i = ids.indexOf(currentId);
      if (i === -1) return { prev: null, next: null, back };
      return { prev: i > 0 ? ids[i - 1]! : null, next: i < ids.length - 1 ? ids[i + 1]! : null, back };
    } catch { return { prev: null, next: null, back: null }; }
  },
};

export function useSavedState<T>(key: string, initial: T): [T, (v: T) => void] {
  const [val, setVal] = useState<T>(() => {
    try { const raw = sessionStorage.getItem(`view:${key}`); return raw ? (JSON.parse(raw) as T) : initial; } catch { return initial; }
  });
  const set = (v: T) => {
    setVal(v);
    try { sessionStorage.setItem(`view:${key}`, JSON.stringify(v)); } catch { /* fine */ }
  };
  return [val, set];
}

/** The practice helper can fill in a box for you. */
export function useFill(fill: (d: { email?: string; password?: string; code?: string }) => void) {
  useEffect(() => {
    const on = (e: Event) => fill((e as CustomEvent).detail);
    window.addEventListener('practice-fill', on); return () => window.removeEventListener('practice-fill', on);
  });
}
