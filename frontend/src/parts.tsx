// The building blocks of every screen.
import { useId, useState, type ReactNode, type InputHTMLAttributes } from 'react';
import {
  ArrowRight, Ban, Bell, Briefcase, CalendarDays, Check, ChevronDown, ChevronRight, Circle, CircleCheck, CircleDashed, CircleX, Copy, Crown, DoorOpen, Footprints, HandHeart, HeartPulse,
  History, Hourglass, Inbox, KeyRound, LayoutDashboard, List, Lock, LockOpen, LogOut, Mail, MailOpen, Megaphone, Menu, MessageCircle, Moon, NotebookPen, PartyPopper, Phone, PhoneCall, Pin,
  Presentation, RefreshCw, Search, Send, ShieldCheck, Shuffle, SlidersHorizontal, Smartphone, Snowflake, Star, Sun, Table2, Users, Wrench, X, type LucideIcon,
  Plus, Pencil, Undo2, Video, Lightbulb, ArrowUp, ArchiveRestore, Gift, Download, Upload, FileText, FolderOpen, MapPin, Trash2, Scale, Palmtree, BatteryFull, Unplug, Globe, Rocket, Sheet, Eraser, Minus, Clock, UserPlus, UserCheck, ListChecks, Activity, WifiOff, ChevronLeft, Eye, UserX, Banknote, Target, Flag, Flame,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  'arrow-right': ArrowRight, ban: Ban, bell: Bell, briefcase: Briefcase, 'calendar-days': CalendarDays, check: Check, 'chevron-down': ChevronDown, 'chevron-right': ChevronRight, circle: Circle, 'circle-check': CircleCheck,
  'circle-dashed': CircleDashed, 'circle-x': CircleX, copy: Copy, crown: Crown, 'door-open': DoorOpen, footprints: Footprints, 'hand-heart': HandHeart, 'heart-pulse': HeartPulse, history: History, hourglass: Hourglass,
  inbox: Inbox, 'key-round': KeyRound, 'layout-dashboard': LayoutDashboard, list: List, lock: Lock, 'lock-open': LockOpen, 'log-out': LogOut, mail: Mail, 'mail-open': MailOpen, megaphone: Megaphone, menu: Menu,
  'message-circle': MessageCircle, moon: Moon, 'notebook-pen': NotebookPen, 'party-popper': PartyPopper, phone: Phone, 'phone-call': PhoneCall, pin: Pin, presentation: Presentation, 'refresh-cw': RefreshCw, search: Search,
  send: Send, 'shield-check': ShieldCheck, shuffle: Shuffle, 'sliders-horizontal': SlidersHorizontal, smartphone: Smartphone, snowflake: Snowflake, star: Star, sun: Sun, 'table-2': Table2, users: Users, wrench: Wrench, x: X,
  'plus': Plus, 'pencil': Pencil, 'undo-2': Undo2, 'video': Video, 'lightbulb': Lightbulb, 'arrow-up': ArrowUp, 'archive-restore': ArchiveRestore, 'gift': Gift, 'download': Download, 'upload': Upload, 'file-text': FileText, 'folder-open': FolderOpen, 'map-pin': MapPin, 'trash-2': Trash2, 'scale': Scale, 'palmtree': Palmtree, 'battery-full': BatteryFull, 'unplug': Unplug, 'globe': Globe, 'rocket': Rocket, 'sheet': Sheet, 'eraser': Eraser, 'minus': Minus, 'clock': Clock, 'user-plus': UserPlus, 'user-check': UserCheck, 'list-checks': ListChecks, 'activity': Activity, 'wifi-off': WifiOff, 'chevron-left': ChevronLeft, 'eye': Eye, 'user-x': UserX, 'banknote': Banknote, 'target': Target, 'flag': Flag, 'flame': Flame,
};
export function Icon({ n, s = 18, w = 2, c }: { n: string; s?: number; w?: number; c?: string }) {
  const I = ICONS[n] ?? Circle;
  return <I size={s} strokeWidth={w} className={'ic ' + (c ?? '')} aria-hidden />;
}
type BtnProps = { children: ReactNode; onClick?: () => void; kind?: 'main' | 'white' | 'green' | 'no' | 'red'; small?: boolean; wide?: boolean; busy?: boolean; off?: boolean; submit?: boolean };
export function Btn({ children, onClick, kind = 'main', small, wide, busy, off, submit }: BtnProps) {
  return <button type={submit ? 'submit' : 'button'} className={`btn ${kind}${small ? ' small' : ''}${wide ? ' wide' : ''}`} onClick={onClick} disabled={off || busy} aria-busy={busy}>{busy ? <span className="spin" aria-hidden /> : null}{children}</button>;
}
/** The last word of a heading is slanted, from gold to purple. */
export function Accent({ t }: { t: string }) {
  const i = t.lastIndexOf(' ') + 1;
  return <>{t.slice(0, i)}<span className="accent">{t.slice(i)}</span></>;
}
export const Pill = ({ children, tone = '' }: { children: ReactNode; tone?: string }) => <span className={'pill ' + tone}>{children}</span>;
export const Card = ({ children, c = '' }: { children: ReactNode; c?: string }) => <div className={'card ' + c}>{children}</div>;
const FACES = ['#560591', '#0F766E', '#8F5F00', '#9D174D', '#1D4ED8'];
export function Face({ name, s = 34 }: { name: string; s?: number }) {
  const n = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % FACES.length;
  return <span className="face" style={{ width: s, height: s, fontSize: s * 0.42, background: FACES[n] }} aria-hidden>{name.slice(0, 1).toUpperCase()}</span>;
}
type BoxProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & { label: string; value: string; set: (v: string) => void; bad?: boolean };
export function Box({ label, value, set, bad, type, ...rest }: BoxProps) {
  const id = useId(), [show, setShow] = useState(false), secret = type === 'password';
  return (
    <div className="box"><label htmlFor={id}>{label}</label>
      <div className={'inp' + (bad ? ' bad' : '')}>
        <input id={id} value={value} onChange={(e) => set(e.target.value)} type={secret && show ? 'text' : type} aria-invalid={bad || undefined} spellCheck={false} {...rest} />
        {secret ? <button type="button" className="show" onClick={() => setShow(!show)} aria-pressed={show} aria-label={show ? 'Hide the password' : 'Show the password'}>{show ? 'Hide' : 'Show'}</button> : null}
      </div>
    </div>
  );
}
/** Number boxes for codes or PINs. In truth it is one input, so paste and phone keyboards work. */
export function SixBoxes({ value, set, auto = true, length = 6, label = 'The 6 numbers from your phone', masked = false }: { value: string; set: (v: string) => void; auto?: boolean; length?: number; label?: string; masked?: boolean }) {
  return (
    <label className="six"><span className="hide">{label}</span>
      <input value={value} onChange={(e) => set(e.target.value.replace(/\D/g, '').slice(0, length))} inputMode="numeric" autoComplete="one-time-code" autoFocus={auto} />
      {Array.from({ length }, (_, i) => <span key={i} className={value[i] ? 'full' : i === value.length ? 'next' : ''} aria-hidden>{value[i] ? (masked ? '•' : value[i]) : ''}</span>)}
    </label>
  );
}
export const Say = ({ tone, icon, children }: { tone: 'R' | 'G' | 'A'; icon: string; children: ReactNode }) => <div className={'say ' + tone} role={tone === 'R' ? 'alert' : 'status'}><Icon n={icon} s={17} /><span>{children}</span></div>;
export const Bad = ({ e }: { e: { message: string } | null }) => (e ? <Say tone="R" icon="circle-x">{e.message}</Say> : null);
export const Toggle = ({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }) => <button type="button" role="switch" aria-checked={on} aria-label={label} className={'tgl' + (on ? ' on' : '')} onClick={() => set(!on)} />;
export function Pick({ on, set, children, radio }: { on: boolean; set: (v: boolean) => void; children: ReactNode; radio?: boolean }) {
  return <button type="button" role={radio ? 'radio' : 'checkbox'} aria-checked={on} className={'pick' + (on ? ' on' : '')} onClick={() => set(!on)}>{on ? <Icon n="check" s={14} w={3} /> : null}{children}</button>;
}
export function PopUp({ children, close, label, wide }: { children: ReactNode; close: () => void; label: string; wide?: boolean | 'xl' }) {
  return <div className="dim" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }} onKeyDown={(e) => { if (e.key === 'Escape') close(); }}><div className={'card pop scroll auto' + (wide ? ' wide' : '') + (wide === 'xl' ? ' xl' : '')} role="dialog" aria-modal aria-label={label}>{children}</div></div>;
}
export const Head = ({ title, sub, children }: { title: string; sub: string; children?: ReactNode }) => <header className="head"><div><h1><Accent t={title} /></h1><p>{sub}</p></div><div className="row">{children}</div></header>;
export function HotBtn({ isHot, anyHot, admin, busy, onMark, onClear }: { isHot: boolean; anyHot: boolean; admin: boolean; busy: boolean; onMark: () => void; onClear: () => void }) {
  const [open, setOpen] = useState(false);
  const lit = isHot || (admin && anyHot);
  if (!lit) return <button type="button" className="btn small white" disabled={busy} onClick={onMark}><Icon n="flame" s={14} />Mark hot</button>;
  return <div className="v1-dd">
    <button type="button" className="btn small hot-on" disabled={busy} onClick={() => setOpen((x) => !x)}><Icon n="flame" s={14} />{isHot ? 'Hot (mine)' : 'Hot'}<Icon n="chevron-down" s={13} /></button>
    {open ? <>
      <button type="button" className="away" aria-label="Close hot menu" onClick={() => setOpen(false)} />
      <div className="v1-menu hot-menu card" role="menu">
        {admin && !isHot ? <button type="button" role="menuitem" disabled={busy} onClick={() => { setOpen(false); onMark(); }}><Icon n="flame" s={14} /><span><b>Mark hot (mine)</b></span></button> : null}
        <button type="button" role="menuitem" className="warn" disabled={busy} onClick={() => { setOpen(false); onClear(); }}><Icon n="circle-x" s={14} /><span><b>Not hot anymore</b></span></button>
      </div>
    </> : null}
  </div>;
}
