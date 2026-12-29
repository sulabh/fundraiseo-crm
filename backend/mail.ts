// Sending the letters (Brevo), hearing what happened with them, and the "stop" link. In the practice app nothing is ever sent.
import type { FastifyInstance } from 'fastify';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Q, Row } from './db.ts';
import { LETTERS_A_DAY } from '../shared/letters.ts';
import { MINUTE } from '../shared/door.ts';
import { indiaDay } from '../shared/days.ts';
import { at, Stop, tell, type House, type Letter } from './house.ts';
import { addEvent } from './leads.ts';
import { tellTheirs } from './notices.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export function asHtml(l: Letter, home: string): string {
  const P = 'font-family:Montserrat,Arial,sans-serif;color:#27272a;font-size:15px;line-height:1.6;margin:0 0 12px';
  return `<!doctype html><html><body style="margin:0;background:#EAEAEF;padding:24px 12px"><table role="presentation" align="center" width="100%" style="max-width:540px;margin:0 auto;background:#ffffff;border-radius:20px"><tr><td style="padding:28px 30px;text-align:center"><img src="${esc(home)}/logo-mail.png" width="190" alt="FundRaiseo" style="margin:0 auto 18px;display:block"><h1 style="font-family:Montserrat,Arial,sans-serif;color:#560591;font-size:20px;margin:0 0 14px">${esc(l.hello)}</h1>${l.lines.map((t) => `<p style="${P}">${esc(t)}</p>`).join('')}${l.button ? `<p style="margin:20px 0 6px"><a href="${esc(l.button.link)}" style="background:#560591;color:#ffffff;text-decoration:none;font-family:Montserrat,Arial,sans-serif;font-weight:700;font-size:14px;padding:12px 24px;border-radius:99px;display:inline-block">${esc(l.button.words)}</a></p>` : ''}${l.foot ? `<p style="${P};font-size:12px;color:#52525b;margin-top:18px">${l.stop ? `<a href="${esc(l.stop)}" style="color:#560591">${esc(l.foot)}</a>` : esc(l.foot)}</p>` : ''}</td></tr></table></body></html>`;
}
export const asText = (l: Letter) => [l.hello, '', ...l.lines, ...(l.button ? ['', `${l.button.words}: ${l.button.link}`] : []), ...(l.foot ? ['', l.foot + (l.stop ? ` ${l.stop}` : '')] : [])].join('\n');

export async function sendLetters(h: House) {
  if (h.local || !h.env.BREVO_KEY || !h.env.MAIL_FROM) return; const q = h.db.q, [n] = await q("select count(*)::int as n from mails where status = 'sent' and india_day(sent_at) = $1::date", [indiaDay(h.now())]);
  // door letters first: somebody is waiting for them
  for (const m of await q("select * from mails where status = 'waiting' and tries < 5 order by (lead_id is not null), id limit $1", [Math.max(0, Math.min(30, LETTERS_A_DAY - n!.n))])) {
    await q('update mails set tries = tries + 1 where id = $1', [m.id]); const l = m.letter as Letter;
    const r = await h.fetch('https://api.brevo.com/v3/smtp/email', { method: 'POST', signal: AbortSignal.timeout(20_000), headers: { accept: 'application/json', 'content-type': 'application/json', 'api-key': h.env.BREVO_KEY }, body: JSON.stringify({ sender: { name: h.env.MAIL_NAME ?? 'FundRaiseo', email: h.env.MAIL_FROM }, to: [{ email: m.to_email }], subject: m.subject, htmlContent: asHtml(l, h.address), textContent: asText(l), tags: [m.news ? 'news' : 'crm'], ...(m.stop_key ? { headers: { 'List-Unsubscribe': `<${h.address}/hooks/stop?key=${m.stop_key}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } : {}) }) });
    if (r.ok) { const id = ((await r.json()) as Row).messageId ?? null; await q("update mails set status = 'sent', sent_at = $2, message_id = $3, error = '', letter = case when kind in ('open','reset') then letter #- '{button,link}' else letter end where id = $1", [m.id, at(h.now()), id]); if (m.lead_id && !m.news) await letterNews(h, q, m, 'is on its way', 'send', m.by_person); } // a door link does not stay in our list
    else { const words = `${r.status}: ${(await r.text()).slice(0, 200)}`; await q("update mails set error = $2, status = case when $3 or tries >= 5 then 'failed' else 'waiting' end where id = $1", [m.id, words, r.status === 400]); if (r.status === 401 || r.status === 403 || r.status === 402) throw new Error(`Brevo said no (${words})`); }
  }
}
/** "Riya opened the letter." Quiet ones: they are on the page and in the panel, but nothing rings. Adverts to many: only when somebody presses the link. */
const letterNews = async (h: House, q: Q, m: Row, what: string, icon: string, not: number | null = null) => { const [l] = await q("select name from leads where id = $1 and status not in ('joined','forgotten')", [m.lead_id]); if (l) await tellTheirs(h, q, m.lead_id, { icon, quiet: true, title: `${l.name}: the letter ${what}`, body: String(m.kind), action: 'See' }, not); };
const stopNews = async (h: House, q: Q, leadId: number) => { const [l] = await q('update leads set news_ok = false where id = $1 and news_ok returning id, name', [leadId]); if (l) { await addEvent(h, q, leadId, 'ban', 'amber', `${l.name} said stop to adverts`, 'Other letters still go out'); await tellTheirs(h, q, leadId, { icon: 'ban', tone: 'amber', kind: 'update', title: `${l.name} said stop to adverts`, body: 'Other letters still go out.', action: 'See' }); } };
export async function stopBy(h: House, key: unknown) { const k = z.string().regex(/^[\w-]{43}$/).safeParse(key); if (!k.success) throw new Stop(410, 'This link does not work any more.'); return h.db.tx(async (q) => { const [m] = await q('select lead_id from mails where stop_key = $1', [k.data]); if (!m) throw new Stop(410, 'This link does not work any more.'); if (m.lead_id) await stopNews(h, q, m.lead_id); return { ok: true }; }); }
/** What Brevo tells us. A letter that came back stops all letters to that address; "unsubscribed" stops only adverts. */
export async function heard(h: House, e: Row) {
  await h.db.tx(async (q) => {
    const [m] = await q('select * from mails where message_id = $1 for update', [String(e['message-id'] ?? '')]); if (!m) return; const now = at(typeof e.ts_event === 'number' ? e.ts_event * 1000 : h.now()), kind = String(e.event ?? '');
    const one = !!m.lead_id && !m.news;
    if (kind === 'delivered') { await q('update mails set arrived_at = coalesce(arrived_at, $2) where id = $1', [m.id, now]); if (one && !m.arrived_at) await letterNews(h, q, m, 'arrived', 'mail'); }
    else if (kind === 'opened' || kind === 'unique_opened') { await q('update mails set opened_at = coalesce(opened_at, $2) where id = $1', [m.id, now]); if (one && !m.opened_at) await letterNews(h, q, m, 'was opened', 'mail-open'); }
    else if (kind === 'click') { await q('update mails set opened_at = coalesce(opened_at, $2), clicked_at = coalesce(clicked_at, $2) where id = $1', [m.id, now]); if (m.lead_id && !m.clicked_at) await letterNews(h, q, m, 'link was pressed', 'target'); }
    else if (kind === 'soft_bounce' || kind === 'deferred') { await q('update mails set late_at = coalesce(late_at, $2) where id = $1', [m.id, now]); if (one && !m.late_at) await letterNews(h, q, m, 'is held up', 'clock'); }
    else if (kind === 'unsubscribed') { if (m.lead_id) await stopNews(h, q, m.lead_id); }
    else if (['hard_bounce', 'invalid_email', 'blocked', 'spam'].includes(kind)) {
      await q('update mails set back_at = coalesce(back_at, $2), error = $3 where id = $1', [m.id, now, kind]); if (!m.lead_id) { await tell(h, q, { to: 'admins', icon: 'mail', tone: 'red', title: 'A letter to the team came back', body: `To ${m.to_email}. Please check the address.` }); return; }
      const [l] = await q('update leads set bad_email = true where id = $1 and email = $2 and not bad_email returning id, name, owner_id', [m.lead_id, m.to_email]); if (kind === 'spam') await stopNews(h, q, m.lead_id);
      if (l) { await addEvent(h, q, l.id, 'mail', 'red', 'The letter came back', kind === 'spam' ? 'They said it is spam' : 'The email address does not work'); if (l.owner_id) await tell(h, q, { to: l.owner_id, icon: 'mail', tone: 'amber', kind: 'action', title: `Letter to ${l.name} came back`, body: 'Ask for the right email.', action: 'See', page: `lead/${l.id}` }); }
    }
  });
}
export function mail(app: FastifyInstance, h: House) { app.post('/api/stop', { config: { rateLimit: { max: 20, timeWindow: 10 * MINUTE } } }, async (req) => stopBy(h, (req.body as Row)?.key)); }
/** Doors for Brevo and for the "unsubscribe" button that Gmail shows. */
export function mailHooks(app: FastifyInstance, h: House) {
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 4096 }, (_r, _b, done) => done(null, {}));
  app.post('/hooks/stop', { config: { rateLimit: { max: 60, timeWindow: MINUTE } } }, async (req) => stopBy(h, (req.query as Row).key));
  app.post('/hooks/brevo', { bodyLimit: 1024 * 1024 }, async (req) => { const want = h.env.BREVO_HOOK_WORD, got = Buffer.from(String(req.headers.authorization ?? '')), ok = Buffer.from(`Bearer ${want}`); if (!want || got.length !== ok.length || !timingSafeEqual(got, ok)) throw new Stop(403, 'No.'); const b = JSON.parse((req.body as Buffer).toString('utf8')) as Row | Row[]; for (const e of (Array.isArray(b) ? b : [b]).slice(0, 1000)) await heard(h, e); return { ok: true }; });
}
