// Days are Indian calendar days, for everybody, no matter where the computer is. "Yesterday evening" is yesterday.
const SHIFT = 5.5 * 3_600_000, DAY = 86_400_000;
export const indiaDay = (ms: number) => new Date(ms + SHIFT).toISOString().slice(0, 10);
export const indiaTime = (when: string | number | Date) => new Date(new Date(when).getTime() + SHIFT).toISOString().slice(11, 16);
export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
export const daysFrom = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
export const fromIndia = (day: string, time: string) => new Date(Date.parse(`${day}T${time}:00Z`) - SHIFT).toISOString();
const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "Today", "Yesterday", "Friday", or "3 March". */
export function dayName(day: string, today: string) {
  const n = daysFrom(today, day);
  if (n === 0) return 'Today'; if (n === -1) return 'Yesterday'; if (n === 1) return 'Tomorrow';
  const d = new Date(Date.parse(day));
  if (n > 1 && n < 7) return NAMES[d.getUTCDay()]!;
  if (n < 0 && n > -7) return 'Last ' + NAMES[d.getUTCDay()]!;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${d.getUTCFullYear() === new Date(Date.parse(today)).getUTCFullYear() ? '' : ' ' + d.getUTCFullYear()}`;
}
/** For the middle of a sentence: "today", but "3 March" and "Friday". */
export const lc = (s: string) => s.replace(/^(Today|Yesterday|Tomorrow|Last)/, (w) => w.toLowerCase());
export const whenName = (when: string | Date, today: string) => `${dayName(indiaDay(new Date(when).getTime()), today)} ${indiaTime(when)}`;
export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(Date.parse(s)).toISOString().slice(0, 10) === s;
