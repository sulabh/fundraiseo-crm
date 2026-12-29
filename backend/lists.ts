// The words, next steps and waiting times. Filled one time, then the Admin can change them.
import type { Q } from './db.ts';
import * as C from '../shared/calls.ts';
import { setting } from './house.ts';

export async function fillLists(q: Q) {
  if ((await q('select 1 from words limit 1')).length) return;
  const put = (kind: string, code: string, name: string, place: number, fixed = false) => q('insert into words (kind, code, name, place, fixed) values ($1,$2,$3,$4,$5)', [kind, code, name, place, fixed]);
  let i = 0;
  for (const r of C.RESULTS) await put('result', r, C.RESULT_NAME[r], i++, true); // other rules need these nine
  for (const [c, n] of C.SOURCES) await put('source', c, n, i++, ['linkedin', 'facebook', 'instagram', 'platform', 'website', 'prereg'].includes(c));
  for (const s of C.STAGES) await put('stage', s, s, i++);
  for (const s of C.SECTORS) await put('sector', s, s, i++);
  for (const [c, n] of C.IMPORTANT) await put('important', c, n, i++, c === 'normal');
  i = 0; for (const [r, says, wait] of C.NEXT_STEPS) await q('insert into next_steps (result, says, wait, place) values ($1,$2,$3,$4)', [r, says, wait, i++]);
}
export const waits = (q: Q) => setting(q, 'waits', C.WAITS);
export async function allWords(q: Q) {
  const rows = await q('select kind, code, name, fixed from words order by place, name'), steps = await q('select result, says, wait from next_steps order by place');
  const of = (k: string) => rows.filter((r) => r.kind === k).map(({ code, name, fixed }) => ({ code, name, fixed }));
  return { results: of('result'), sources: of('source'), stages: of('stage'), sectors: of('sector'), important: of('important'), steps, waits: await waits(q) };
}
export const nameOf = async (q: Q, kind: string, code: string) => (await q('select name from words where kind = $1 and code = $2', [kind, code]))[0]?.name ?? code;
