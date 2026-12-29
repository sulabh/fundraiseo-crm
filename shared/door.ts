// The rules of the front door: passwords, wrong tries, phone codes, links.
export const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
export const DOOR = {
  wrongTries: 5,              // after 5 wrong tries...
  lockFor: 15 * MINUTE,       // ...the door locks for 15 minutes
  rememberComputer: 30 * DAY, // legacy phone code setting
  pinLockAfter: 5 * MINUTE,   // inactive for 5 minutes = lock to PIN screen
  pinLength: 4,               // 4-digit personal quick PIN
  idleSignOut: 12 * HOUR,     // hard idle cap
  longestSignIn: 24 * HOUR,   // re-verified with email + password every day (IST)
  halfWay: 10 * MINUTE,       // time to type the phone code after the password
  openLink: 48 * HOUR,        // "You can come in" email
  resetLink: 30 * MINUTE,     // "Forgot password" email
  passwordMin: 12,
  passwordMax: 128,
  oldPasswords: 5,            // not one of your last 5
};

const EASY = ['password', 'qwerty', 'letmein', 'welcome', 'fundraiseo', 'samvedanam', 'iloveyou', 'abcdef', '123456', '111111', '000000'];

export type PasswordCheck = { long: boolean; hard: boolean; same: boolean };
/** The three ticks under the password boxes. "Not an old one" is checked by the server. */
export function checkPassword(password: string, again: string, about: string[] = []): PasswordCheck {
  const low = password.toLowerCase();
  const words = about.flatMap((a) => a.toLowerCase().split(/[^a-z0-9]+/)).filter((w) => w.length >= 4);
  const left = [...EASY, ...words].reduce((t, w) => t.split(w).join(''), low);
  const hard = left.length >= 6 && new Set(low).size >= 6;
  return {
    long: password.length >= DOOR.passwordMin && password.length <= DOOR.passwordMax,
    hard, same: password.length > 0 && password === again,
  };
}
export const passwordOk = (c: PasswordCheck) => c.long && c.hard && c.same;

/** Phone numbers are kept in one shape: +91 and ten digits, or + and the country code. Null = not a phone number. */
export function cleanPhone(raw: string): string | null {
  let t = raw.trim().replace(/[\s().-]/g, '');
  if (t.startsWith('00')) t = '+' + t.slice(2);
  if (t.startsWith('+')) {
    const d = t.slice(1);
    if (!/^[1-9]\d{7,14}$/.test(d)) return null;
    return d.startsWith('91') && !/^91[6-9]\d{9}$/.test(d) ? null : '+' + d;
  }
  if (!/^\d+$/.test(t)) return null;
  if (t.length === 11 && t.startsWith('0')) t = t.slice(1);
  if (t.length === 12 && t.startsWith('91')) t = t.slice(2);
  return /^[6-9]\d{9}$/.test(t) ? '+91' + t : null;
}
export const showPhone = (p: string) => (/^\+91\d{10}$/.test(p) ? `+91 ${p.slice(3, 8)} ${p.slice(8)}` : p);
export const cleanEmail = (e: string) => e.trim().toLowerCase();
