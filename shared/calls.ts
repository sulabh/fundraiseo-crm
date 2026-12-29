// The nine call results, the five colours, and what to do next.
import { addDays, daysFrom } from './days.ts';
export const RESULTS = ['no_answer', 'busy', 'interested', 'later', 'meeting', 'join', 'not_interested', 'reject', 'wrong'] as const;
export type Result = (typeof RESULTS)[number];
export const REJECTS: readonly Result[] = ['not_interested', 'reject', 'wrong'];
export const MISSED: readonly Result[] = ['no_answer', 'busy'];
export const RESULT_NAME: Record<Result, string> = { no_answer: 'No answer', busy: 'Busy', interested: 'Interested', later: 'Call back later', meeting: 'Meeting booked', join: 'Wants to join', not_interested: 'Not interested', reject: 'Reject lead', wrong: 'Wrong number' };
export const RESULT_TONE: Record<Result, string> = { no_answer: 'A', busy: 'A', interested: 'G', later: 'G', meeting: 'G', join: 'G', not_interested: 'R', reject: 'R', wrong: 'R' };

export const COLOURS = ['new', 'quiet', 'green', 'amber', 'red'] as const; // also the order in every list
export type Colour = (typeof COLOURS)[number];
export const COLOUR_NAME: Record<Colour, string> = { new: 'Not called', quiet: 'Quiet', green: 'Green', amber: 'Amber', red: 'Red' };
export const COLOUR_TONE: Record<Colour, string> = { new: 'R', quiet: 'A', green: 'G', amber: 'A', red: 'R' };

/** From the Next-step rules. wait = number of days, 'asked' (the day they said) or 'meeting' (the day of the meeting). */
export const NEXT_STEPS: [string, string, string][] = [
  ['new', 'Say hello and ask about the idea', '0'], ['no_answer', 'Try another time, send a WhatsApp', '1'], ['busy', 'Try again', '1'],
  ['later', 'Call when they asked', 'asked'], ['interested', 'Send the checklist', '2'], ['meeting', 'Send the video link', 'meeting'], ['join', 'Send to the Admin', '1'],
];
export const needsDay = (wait: string) => wait === 'asked' || wait === 'meeting';
export const nextDay = (wait: string, today: string) => (needsDay(wait) ? null : addDays(today, Number(wait)));
export const due = (nextOn: string | null, today: string): 'late' | 'today' | null => (!nextOn ? null : nextOn < today ? 'late' : nextOn === today ? 'today' : null);

export const SOURCES: [string, string][] = [['linkedin', 'LinkedIn'], ['facebook', 'Facebook'], ['instagram', 'Instagram'], ['platform', 'Our platform'], ['website', 'Website form'], ['prereg', 'Pre-registration'], ['event', 'Event'], ['friend', 'A friend told them'], ['old_list', 'Old list']];
export const STAGES = ['Idea', 'Pre-seed', 'Seed', 'Pre-Series A', 'Series A and later'];
export const IMPORTANT: [string, string][] = [['high', 'Very important'], ['normal', 'Normal'], ['low', 'Can wait']];
export const SECTORS = 'AdTech|Agriculture|AgriTech|AI/ML|Automotive|B2B Marketplace|Blockchain|Circular Economy|Clean Tech|Climate Tech|Consumer|Consumer Tech|D2C|DeepTech|DefenceTech|E-Commerce|EdTech|Education (Offline)|EnergyTech|EV|FinTech|FoodTech|Gaming/GameTech|Health Care (Offline)|Health Tech|HR Tech|Industry 4.0/Manufacturing Tech|InsureTech|IoT|Life Sciences|Logistics Tech|Manufacturing|Media|Mobility|Payments|Plastic Alternative|PropTech|Real Estate|Renewable Energy|Retail|Robotics|Software/SaaS|Space Tech|Sports Tech|Supply Chain Tech|Sustainability|Technology (general)|Travel & Hospitality Tech|Urban Lifestyle|UrbanTech|Virtual Reality|Others'.split('|');
export const WAITS = { quietLead: 7, quietClient: 30, tellAdminHours: 2 };

export const waited = (since: string, today: string) => { const n = daysFrom(since, today); return n <= 0 ? 'New today' : n === 1 ? 'Waiting 1 day' : `Waiting ${n} days`; };
/** A list opened in Excel or Sheets must never run a formula that someone typed as their name. */
export const safeCell = (v: unknown) => { const s = String(v ?? ''); return /^[=+\-@\t\r]/.test(s) && !/^\+\d+$/.test(s) ? "'" + s : s; };
export const toCsv = (rows: unknown[][]) => '\ufeff' + rows.map((r) => r.map((c) => { const s = safeCell(c); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n') + '\r\n';
