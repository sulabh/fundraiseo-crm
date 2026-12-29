// Every form is checked here: first in the browser (to help you), then again on the server (to be safe).
import { z } from 'zod';
import { LEVELS, LOOKS } from './papers.ts';
import { cleanEmail, cleanPhone, DOOR } from './door.ts';

const words = (max: number) => z.string().trim().max(max).refine((s) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s));
export const emailBox = z.string().max(200).transform(cleanEmail).pipe(z.email('Please check the email.'));
const secret = z.string().min(1).max(DOOR.passwordMax);
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const codeBox = z.string().transform((s) => s.replace(/\s/g, '')).pipe(z.string().regex(/^\d{6}$/, 'Type all 6 numbers.'));
export const pinBox = z.string().transform((s) => s.replace(/\s/g, '')).pipe(z.string().regex(new RegExp(`^\\d{${DOOR.pinLength}}$`), `Type all ${DOOR.pinLength} digits.`));

export const signInForm = z.strictObject({ email: emailBox, password: secret });
export const emailForm = z.strictObject({ email: emailBox });
export const codeForm = z.strictObject({ code: codeBox, remember: z.boolean().default(true) });
export const setPinForm = z.strictObject({ pin: pinBox, again: pinBox });
export const unlockPinForm = z.strictObject({ pin: pinBox });
export const changePinForm = z.strictObject({ current: secret, pin: pinBox, again: pinBox });
export const askForm = z.strictObject({
  name: words(80).pipe(z.string().min(2, 'Please type your name.')),
  email: emailBox,
  phone: z.string().max(30).transform((s, ctx) => {
    const p = cleanPhone(s);
    if (!p) { ctx.addIssue({ code: 'custom', message: 'Please check the phone number.' }); return z.NEVER; }
    return p;
  }),
  jobs: z.array(z.enum(['member', 'delight'])).min(1, 'Pick what you will do.').max(2), // Admin is never offered here
  note: words(300).default(''),
});
export const linkForm = z.strictObject({ token });
export const setPasswordForm = z.strictObject({ token, password: secret, again: secret });
export const changePasswordForm = z.strictObject({ current: secret, password: secret, again: secret });
export const askMoreForm = z.strictObject({ note: words(300).default('') });
export const switchForm = z.strictObject({ on: z.boolean() });
export const accessForm = z.strictObject({
  jobs: z.array(z.enum(['member', 'delight', 'admin'])).min(1, 'Pick one job or more.').max(3),
  papers: z.strictObject({
    level: z.enum(LEVELS), papers: z.enum(LOOKS), dataRoom: z.enum(LOOKS), letter: z.enum(LOOKS),
  }),
});
export type AccessForm = z.infer<typeof accessForm>;

// ---- leads
import { RESULTS } from './calls.ts';
import { isDay } from './days.ts';
export const day = z.string().refine(isDay, 'Please check the day.');
const dayOrNone = day.nullable().default(null);
const phoneOrNone = z.string().max(30).default('').transform((s, ctx) => {
  if (!s.trim()) return null; const p = cleanPhone(s);
  if (!p) { ctx.addIssue({ code: 'custom', message: 'Please check the phone number.' }); return z.NEVER; } return p;
});
const emailOrNone = z.string().max(200).default('').transform((s) => cleanEmail(s) || null).pipe(z.email('Please check the email.').nullable());
export const web = z.string().trim().max(200).default('').transform((s) => (s && !/^https?:\/\//i.test(s) ? 'https://' + s : s)).refine((s) => !s || /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(s), 'Please check the link.');
export const idBox = z.strictObject({ id: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER) });
export const pid = z.number().int().positive();
export const word = (max = 80) => words(max).default('');
export const callForm = z.strictObject({ result: z.enum(RESULTS, 'Pick what happened.'), note: words(1000).default(''), docNote: words(300).default(''), nextOn: dayOrNone, key: z.string().max(60).optional(), at: z.iso.datetime().optional() }); // at: when it was saved without internet
export const leadForm = z.strictObject({ name: words(80).pipe(z.string().min(2, 'Please type the name.')), company: word(), phone: phoneOrNone, email: emailOrNone, source: z.string().max(40).default('event'), metAt: word(), about: words(1000).default(''), stage: word(60), sector: word(60), raising: word(300), website: web, linkedin: web, important: z.string().max(20).default('normal') });
export const addForm = leadForm.extend({ ownerId: pid.nullable().default(null) }).refine((f) => f.phone || f.email, { message: 'Please type a phone number or an email.', path: ['phone'] });
export const knownForm = z.strictObject({ phone: z.string().max(30).default(''), email: z.string().max(200).default('') });
export const findForm = z.strictObject({ find: z.string().trim().max(80) });
export const touchForm = z.strictObject({ what: z.enum(['whatsapp', 'phone']) });
export const letterForm = z.strictObject({ letter: z.string().max(40) });
export const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Please check the time.');
export const HOWS = ['Google Meet', 'Zoom', 'Phone', 'In person'] as const;
export const meetForm = z.strictObject({ investorId: pid.nullable().default(null), day, time, how: z.enum(HOWS), place: word(200), who: words(200).default('') });
