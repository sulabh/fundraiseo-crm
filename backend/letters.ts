// Letters to leads and clients: one person at a time, or (Admin only) to many. The rules are checked here, never only on the screen.
import type { Q, Row } from './db.ts';
import { LETTERS_A_DAY, letterById, type LetterKind } from '../shared/letters.ts';
import { indiaDay } from '../shared/days.ts';
import { at, Stop, type House, type Letter } from './house.ts';
import { newToken } from './locks.ts';

export const sentToday = async (h: House, q: Q) => (await q("select count(*)::int as n from mails where india_day(created_at) = $1::date and status <> 'failed'", [indiaDay(h.now())]))[0]!.n as number;
/** Why this person does not get this letter. Empty = fine. "stop" only stops adverts, a bad address stops everything. */
export const cannot = (l: Row, k: LetterKind) => (!l.email ? 'no email' : l.bad_email ? 'bad address' : k.news && !l.news_ok ? 'said stop' : '');

export async function sendLetter(h: House, q: Q, lead: Row, letterId: string, by: { id: number; name: string } | null, own?: Letter) {
  const k = letterById(letterId); if (!k && !own) throw new Stop(400, 'We do not know this letter.');
  const kind = k ? { ...k } : { id: letterId, name: own!.title, news: false, title: own!.title, lines: own!.lines };
  const no = cannot(lead, kind);
  if (no) throw new Stop(409, { 'no email': `${lead.name} has no email yet.`, 'bad address': `Letters to ${lead.name} come back. Please check the email.`, 'said stop': `${lead.name} said "stop" to adverts.` }[no]!);
  if ((await sentToday(h, q)) >= LETTERS_A_DAY) throw new Stop(409, `We sent ${LETTERS_A_DAY} letters today. Try again tomorrow.`);
  const stop = kind.news ? newToken() : null;
  if (letterId === 'next_steps') { const line = await nextStep(q, lead); if (line) kind.lines = [kind.lines[0]!, line, ...kind.lines.slice(2)]; }
  const letter: Letter = own ?? { title: kind.title, hello: `Hello ${lead.name}!`, lines: kind.lines, ...(kind.button ? { button: { words: kind.button, link: 'https://fundraiseo.com' } } : {}), ...(stop ? { foot: 'You do not want adverts from us? Press here to stop.', stop: `${h.address}/stop#${stop}` } : {}) };
  const [m] = await q('insert into mails (to_email, kind, subject, letter, status, created_at, lead_id, by_person, news, stop_key) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id',
    [lead.email, kind.name, letter.title, letter, h.local ? 'practice' : 'waiting', at(h.now()), lead.id, by?.id ?? null, kind.news, stop]);
  return m!.id as number;
}
/** The "Next steps" letter says what THIS person has to do next on FundRaiseo. */
async function nextStep(q: Q, lead: Row): Promise<string> {
  const [c] = await q('select phases, late_steps, checks, client_signed_at, asked_at from clients where lead_id = $1', [lead.id]); if (!c) return lead.on_platform ? '' : 'Please make your page on fundraiseo.com and answer the first questions. It takes 10 minutes.';
  if (!c.checks?.questions && lead.status !== 'client') return 'Please open your page on FundRaiseo and answer the first questions.'; if (c.late_steps.length) return `These steps are late: ${c.late_steps.slice(0, 3).join(', ')}. Tell us if you need help.`; if (c.asked_at && !c.client_signed_at) return 'Please sign the engagement letter on FundRaiseo. Then your Roadshow can start.';
  const p = (c.phases as { p: string; all: number; done: number }[]).find((x) => x.all && x.done < x.all)?.p; return ({ A: 'Please add your company papers: CIN, GST and DPIIT.', B: 'Your next step: the checks of your money and legal papers.', C: 'Your next step: the pitch deck and the money plan.', D: 'Your next step: the list of investors and your data room.', E: 'Your next step: talk to investors with us.' } as Record<string, string>)[p ?? ''] ?? '';
}
/** What happened with a letter, in one word. */
export const letterState = (m: Row) => (m.back_at || m.status === 'failed' ? 'back' : m.clicked_at ? 'clicked' : m.opened_at ? 'opened' : m.status === 'waiting' ? 'waiting' : 'arrived');
