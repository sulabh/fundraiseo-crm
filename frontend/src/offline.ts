// Working without internet, on a phone. Only today's list is kept, only on this phone, and it is gone when you sign out.
// A call that is saved without internet waits here and goes out by itself. It has a key, so it is never saved two times.
import { indiaDay } from '../../shared/days.ts';
import { ask, Oops } from './lib.ts';
import { changed, toast, type Line } from './common.tsx';

export type Form = { result: string; note: string; docNote?: string; nextOn: string | null; key: string; at?: string };
export type Kept = { who: number; lead: { id: number; name: string }; form: Form; bad?: string };
export type KeptLine = Pick<Line, 'id' | 'name' | 'company' | 'phone' | 'colour' | 'says' | 'nextOn' | 'since' | 'lastAt' | 'backNote' | 'important' | 'lastResult'>;
type Today = { who: number; name: string; day: string; list: KeptLine[] };
const read = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') as T | null; } catch { return null; } }, write = (k: string, v: unknown) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
export const isPhone = () => window.matchMedia('(max-width: 900px), (pointer: coarse)').matches;

export function keepToday(who: { id: number; name: string }, list: Line[]) { if (isPhone()) write('today', { who: who.id, name: who.name, day: indiaDay(Date.now()), list: list.slice(0, 200).map(({ id, name, company, phone, colour, says, nextOn, since, lastAt, backNote, important, lastResult }) => ({ id, name, company, phone, colour, says, nextOn, since, lastAt, backNote, important, lastResult })) } satisfies Today); }
export function readToday(): Today | null { const t = read<Today>('today'); if (t && t.day !== indiaDay(Date.now())) { write('today', null); return null; } return t; }
export const waitingCalls = () => read<Kept[]>('calls') ?? [];
const told = () => window.dispatchEvent(new Event('kept'));
let owner = 0; export const setOwner = (id: number) => { owner = id; };

/** Returns true when it could not be sent now and is kept on this phone. */
export async function saveOrKeep(lead: Kept['lead'], form: Form): Promise<boolean> {
  try { await ask(`/api/leads/${lead.id}/call`, form); return false; } catch (e) {
    if (!(e instanceof Oops) || e.status !== 0 || !isPhone()) throw e; const who = owner || readToday()?.who; if (!who) throw e;
    if (!write('calls', [...waitingCalls().filter((k) => k.form.key !== form.key), { who, lead, form: { ...form, at: new Date().toISOString() } }])) throw e; told(); return true;
  }
}
let busy = false;
/** Sends what waits. Stops when there is still no internet; a call that the server refuses stays with the reason. */
export async function sendKept(who: number) {
  if (busy) return; busy = true; let n = 0;
  try { for (const k of waitingCalls().filter((x) => x.who === who && !x.bad)) {
    const rest = (bad?: string) => write('calls', waitingCalls().flatMap((x) => (x.form.key !== k.form.key ? [x] : bad ? [{ ...x, bad }] : [])));
    try { await ask(`/api/leads/${k.lead.id}/call`, k.form); rest(); n++; } catch (e) { if ((e as Oops).status === 0 || (e as Oops).status === 401 || (e as Oops).status === 429 || (e as Oops).status >= 500) break; rest((e as Oops).message); }
  } } finally { busy = false; }
  told(); if (n) { toast(n === 1 ? 'The call you saved without internet is sent.' : `${n} calls you saved without internet are sent.`); changed(); }
}
export const throwAway = (key: string) => { write('calls', waitingCalls().filter((k) => k.form.key !== key)); told(); };
export function forgetAll(calls: boolean) { write('today', null); if (calls) write('calls', null); told(); }

// ---- the buzz
export async function buzzState(): Promise<'on' | 'off' | 'no' | 'later'> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'no'; const { key } = await ask<{ key: string | null }>('/api/buzz'); if (!key) return 'later';
  return (await (await navigator.serviceWorker.ready).pushManager.getSubscription()) && Notification.permission === 'granted' ? 'on' : 'off';
}
export async function buzzOn() { const { key } = await ask<{ key: string }>('/api/buzz'); if ((await Notification.requestPermission()) !== 'granted') throw new Oops('Your phone said no. Allow messages for this app in the settings of your phone.', 0); const s = await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); await ask('/api/buzz', s.toJSON()); }
export async function buzzOff() { if (!('serviceWorker' in navigator)) return; const s = await (await navigator.serviceWorker.getRegistration())?.pushManager?.getSubscription(); if (s) { await ask('/api/buzz/off', { endpoint: s.endpoint }).catch(() => {}); await s.unsubscribe(); } }
