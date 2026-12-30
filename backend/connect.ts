// The pipes to LinkedIn, Meta (Facebook and Instagram), the FundRaiseo platform and our website.
// Each pipe only fetches and hands over; cleaning, duplicates and giving are the same for all (intake.ts).
// Keys come from the server's secret store (h.env). In the practice app there are none, so nothing is ever called.
import type { FastifyInstance } from 'fastify';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Row } from './db.ts';
import { DAY, MINUTE } from '../shared/door.ts';
import { at, keep, note, setting, Stop, tell, workDone, type House } from './house.ts';
import { receive, type Entry } from './intake.ts';
import * as L from './locks.ts';
import { fromPlatform } from './platform.ts';
import { liRef } from './reading.ts';
import { me } from './inside.ts';
import { mailHooks } from './mail.ts';

export class Broken extends Error {} // needs a person: signed out, wrong key
type Read = { entries: Entry[]; bookmark: string; more?: boolean };
export type Pipe = { name: string; every: number; needs: string[]; read: (h: House, bookmark: string) => Promise<Read> };
const json = async (h: House, url: string, init: RequestInit = {}): Promise<Row> => {
  for (let i = 0; ; i++) {
    const r = await h.fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
    if (r.ok) return (await r.json()) as Row;
    if ((r.status === 429 || r.status >= 500) && i < 2) { await new Promise((ok) => setTimeout(ok, 1500 * (i + 1))); continue; }
    const words = (await r.text()).slice(0, 300); // never the address: it can hold a key
    throw Object.assign(new (r.status === 401 || r.status === 403 ? Broken : Error)(`answered ${r.status}: ${words}`), { status: r.status });
  }
};
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const by = (list: Row[]) => (...names: string[]) => String(names.map((n) => list.find((f) => f.name === n)?.value).find((v) => v) ?? '');

// ---- LinkedIn (Lead Sync API). V1 showed that LinkedIn signs us out after 2 to 4 days: refresh once, ask LinkedIn why, tell the Admin, lose nothing.
const LI = 'https://api.linkedin.com/rest', LI_AUTH = 'https://www.linkedin.com/oauth/v2';
type Token = { access: string; refresh?: string; until: number };
const readToken = async (h: House): Promise<Token | null> => { const v = await setting<string>(h.db.q, 'linkedin_key', ''); return v ? JSON.parse(L.unlock(v, h.key)) : null; };
async function saveToken(h: House, t: Row, old?: Token) { const x: Token = { access: t.access_token, refresh: t.refresh_token ?? old?.refresh, until: h.now() + (t.expires_in ?? 0) * 1000 }; await keep(h, h.db.q, 'linkedin_key', L.lock(JSON.stringify(x), h.key)); return x; }
const form = (o: Row) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o as Record<string, string>).toString() });
const liKeys = (h: House) => ({ client_id: h.env.LINKEDIN_CLIENT_ID!, client_secret: h.env.LINKEDIN_CLIENT_SECRET! });
async function li(h: House, path: string, again = true): Promise<Row> {
  let t = await readToken(h); if (!t) throw new Broken('LinkedIn is not connected yet');
  try { return await json(h, LI + path, { headers: { authorization: `Bearer ${t.access}`, 'linkedin-version': h.env.LINKEDIN_VERSION ?? '202609', 'x-restli-protocol-version': '2.0.0' } }); } catch (e: any) {
    if (e.status !== 401) throw e;
    if (again && t.refresh) { const fresh = await json(h, `${LI_AUTH}/accessToken`, form({ grant_type: 'refresh_token', refresh_token: t.refresh, ...liKeys(h) })).catch(() => null); if (fresh?.access_token) { await saveToken(h, fresh, t); return li(h, path, false); } }
    const why = await json(h, `${LI_AUTH}/introspectToken`, form({ token: t.access, ...liKeys(h) })).catch(() => ({} as Row));
    throw new Broken(`LinkedIn signed us out${why.status ? ` (${why.status})` : ''}`);
  }
}
const linkedin: Pipe = { name: 'linkedin', every: 15, needs: ['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET', 'LINKEDIN_ACCOUNT'], async read(h, bookmark) {
  const since = Math.max(0, Number(bookmark || 0) - DAY), entries: Entry[] = [], forms = new Map<string, Row>(); let newest = Number(bookmark || 0); // one day back: a lead that LinkedIn shows late is not lost, and none comes twice
  const formOf = async (urn: string) => { const id = /leadGenForm:(\d+)/.exec(urn)?.[1] ?? ''; if (!forms.has(id)) forms.set(id, id ? await li(h, `/leadForms/${id}`) : {}); return forms.get(id)!; };
  for (let start = 0; start < 30_000; start += 100) {
    const r = await li(h, `/leadFormResponses?q=owner&owner=(sponsoredAccount:urn%3Ali%3AsponsoredAccount%3A${h.env.LINKEDIN_ACCOUNT})&leadType=(leadType:SPONSORED)&limitedToTestLeads=false${since ? `&submittedAtTimeRange=(start:${since})` : ''}&count=100&start=${start}`), rows: Row[] = r.elements ?? [];
    for (const x of rows) {
      const f = await formOf(x.versionedLeadGenFormUrn ?? ''), text = (o: Row) => (o?.localized ? o.localized.en_US ?? Object.values(o.localized)[0] : '') as string, got: Row = {}, extra: string[] = [];
      for (const a of (x.formResponse?.answers ?? []) as Row[]) {
        const qn: Row = (f.content?.questions ?? []).find((k: Row) => k.questionId === a.questionId) ?? {}, d = a.answerDetails ?? {}, opts: Row[] = qn.questionDetails?.multipleChoiceQuestionDetails?.options ?? [];
        const val = d.textQuestionAnswer?.answer ?? (d.multipleChoiceAnswer?.options ?? []).map((o: unknown) => text(opts.find((p) => p.id === o)?.text) || o).join(', '), label = text(qn.question) || qn.name || '';
        if (qn.predefinedField) got[qn.predefinedField] = val; else if (/start-?up|company/i.test(label)) got.COMPANY_NAME ??= val; else if (val) extra.push(`${label}: ${val}`);
      }
      entries.push({ ref: liRef(String(x.id)), raw: x, clean: { name: `${got.FIRST_NAME ?? ''} ${got.LAST_NAME ?? ''}`, email: got.EMAIL, phone: got.PHONE_NUMBER, company: got.COMPANY_NAME, linkedin: got.LINKEDIN_PROFILE_LINK, about: extra.join('. '), campaign: f.name, source: 'linkedin', registeredAt: at(x.submittedAt) } });
      newest = Math.max(newest, x.submittedAt ?? 0);
    }
    if (rows.length < 100) break;
  }
  return { entries, bookmark: String(newest || h.now()) };
} };

// ---- Meta. A notice comes at once (see /hooks/meta); this safety check every 15 minutes finds anything that was missed.
const graph = (h: House, path: string) => json(h, `https://graph.facebook.com/${h.env.META_VERSION}/${path}`, { headers: { authorization: `Bearer ${h.env.META_TOKEN}` } });
const META_FIELDS = 'id,created_time,field_data,ad_name,campaign_name,form_id,platform';
const fromMeta = (x: Row): Entry => { const v = by(((x.field_data ?? []) as Row[]).map((f) => ({ name: String(f.name).toLowerCase(), value: f.values?.[0] }))), known = /^(full_name|first_name|last_name|email|phone_number|phone|company_name|company)$/;
  return { ref: String(x.id), raw: x, clean: { name: v('full_name') || `${v('first_name')} ${v('last_name')}`, email: v('email'), phone: v('phone_number', 'phone'), company: v('company_name', 'company'), about: ((x.field_data ?? []) as Row[]).filter((f) => !known.test(String(f.name).toLowerCase()) && f.values?.[0]).map((f) => `${String(f.name).replace(/_/g, ' ')}: ${f.values[0]}`).join('. '), campaign: x.campaign_name ?? x.ad_name ?? '', source: /^(ig|instagram)$/i.test(x.platform ?? '') ? 'instagram' : 'facebook', registeredAt: at(Date.parse(x.created_time) || Date.now()) } }; };
const meta: Pipe = { name: 'meta', every: 15, needs: ['META_VERSION', 'META_TOKEN', 'META_PAGE_ID', 'META_APP_SECRET', 'META_VERIFY_WORD'], async read(h, bookmark) {
  const since = Math.max(0, Math.floor(Number(bookmark || 0) / 1000) - 86_400), entries: Entry[] = [];
  for (const f of ((await graph(h, `${h.env.META_PAGE_ID}/leadgen_forms?fields=id&limit=100`)).data ?? []) as Row[]) {
    let next = `${f.id}/leads?fields=${META_FIELDS}&limit=100${since ? `&filtering=${encodeURIComponent(JSON.stringify([{ field: 'time_created', operator: 'GREATER_THAN', value: since }]))}` : ''}`;
    for (let i = 0; next && i < 100; i++) { const r = await graph(h, next); entries.push(...((r.data ?? []) as Row[]).map(fromMeta)); const c = r.paging?.next && r.paging?.cursors?.after; next = c ? `${next.replace(/&after=[^&]*/, '')}&after=${encodeURIComponent(c)}` : ''; }
  }
  return { entries, bookmark: String(h.now()) };
} };
/** Fetches the full lead for each notice that came in. */
export async function fetchNotices(h: House) {
  if (!meta.needs.every((k) => h.env[k])) return;
  for (const i of await h.db.q("select id, ref from intake where source = 'meta' and status = 'waiting' and clean = '{}'::jsonb order by id limit 50")) { const e = fromMeta(await graph(h, `${i.ref}?fields=${META_FIELDS}`)); await h.db.q('update intake set raw = $2, clean = $3 where id = $1', [i.id, JSON.stringify(e.raw), JSON.stringify(e.clean)]); }
}

// ---- the FundRaiseo platform: every hour, page by page. The place marker only moves after the last page.
const platform: Pipe = { name: 'platform', every: 60, needs: ['PLATFORM_API_BASE', 'PLATFORM_API_KEY'], async read(h, bookmark) {
  const m = (bookmark ? JSON.parse(bookmark) : {}) as { token?: string; win?: string; cursor?: string; next?: string }, p = new URLSearchParams({ page_size: '100', include_events: 'false', include_documents: 'true', include_orders: 'false', include_mis: 'false' });
  if (m.win ?? m.token) p.set('sync_token', (m.win ?? m.token)!); else p.set('changed_since', at(h.now() - 30 * DAY)); // the platform refuses dates older than 31 days
  if (m.cursor) p.set('cursor', m.cursor);
  const r = await json(h, `${h.env.PLATFORM_API_BASE!.replace(/\/$/, '')}/api/integrations/crm/founders?${p}`, { headers: { authorization: `Bearer ${h.env.PLATFORM_API_KEY}`, accept: 'application/json' } }).catch(async (e) => { if (m.cursor && (e.status === 400 || e.status === 410)) await h.db.q("update syncs set bookmark = $1 where source = 'platform'", [m.token ? JSON.stringify({ token: m.token }) : '']); throw e; }); // the page is too old: next time we start again from the last good place
  if (String(r.schema_version) !== '1.0') throw new Error('The platform sent an unknown format. Nothing was saved.');
  const next = r.sync?.next_sync_token ?? m.next, more = !!(r.pagination?.has_more && r.pagination?.next_cursor);
  if (!more && !next) throw new Error('The platform sent no place marker. We try again.');
  return { entries: ((r.data ?? []) as Row[]).filter((f) => f.id && f.email).map((f) => ({ ref: `${f.id}:${f.updated_at ?? f.last_active_at ?? h.now()}`, raw: { id: f.id }, clean: fromPlatform(f) })), bookmark: JSON.stringify(more ? { token: m.token, win: m.win ?? r.sync?.current_sync_token, cursor: r.pagination.next_cursor, next } : { token: next }), more };
} };
export const PIPES: Record<string, Pipe> = { linkedin, meta, platform };
export const ready = (h: House, p: Pipe) => p.needs.every((k) => h.env[k]);

const going = new Set<string>(), SHORT: Record<string, string> = { linkedin: 'LinkedIn', meta: 'Meta', platform: 'Platform' };
/** The line in the top bar: when did a sync last work, is one going on now, and which one stopped? Stopped: signed out, or three times too late. */
export async function syncNow(h: House) {
  const list = (await h.db.q('select source, state, last_ok_at, last_try_at from syncs')).filter((s) => PIPES[s.source] && (h.practice || ready(h, PIPES[s.source]!)));
  const time = (t: unknown) => (t ? new Date(t as string).getTime() : 0), last = Math.max(0, ...list.map((s) => time(s.last_ok_at)));
  return { at: last ? at(last) : null, mins: last ? Math.max(0, Math.floor((h.now() - last) / MINUTE)) : 0, busy: going.size > 0,
    stopped: list.filter((s) => s.state === 'broken' || (s.last_try_at && h.now() - time(s.last_ok_at) > 3 * PIPES[s.source]!.every * MINUTE)).map((s) => SHORT[s.source] ?? s.source),
    sheet: h.local && !h.practice ? (await h.db.q('select read_at from readings order by id desc limit 1'))[0]?.read_at ?? null : null };
}
/** Runs one pipe, writes down how it went, and tells the Admin one time when it breaks. */
export async function run(h: House, name: string): Promise<Row> { going.add(name); try { return await runIt(h, name); } finally { going.delete(name); } }
async function runIt(h: House, name: string): Promise<Row> {
  const q = h.db.q, pipe = PIPES[name], now = at(h.now()), total = { got: 0, fresh: 0, known: 0 };
  await q('insert into syncs (source) values ($1) on conflict do nothing', [name]);
  const [s] = await q('select * from syncs where source = $1', [name]);
  const log = (ok: boolean, error = '') => q('insert into sync_runs (source, at, got, fresh, known, ok, error) values ($1,$2,$3,$4,$5,$6,$7)', [name, now, total.got, total.fresh, total.known, ok, error]);
  try {
    if (h.practice) { if (s!.state === 'broken') throw new Broken(s!.error || 'signed out'); } else if (!pipe || !ready(h, pipe)) return { off: true };
    else { let mark = s!.bookmark; for (let i = 0; i < 200; i++) { const r = await pipe.read(h, mark), n = await receive(h, name, r.entries); for (const k of ['got', 'fresh', 'known'] as const) total[k] += n[k]; mark = r.bookmark; await q('update syncs set bookmark = $2 where source = $1', [name, mark]); if (!r.more) break; } }
    await q("update syncs set state = 'good', last_ok_at = $2, last_try_at = $2, error = '' where source = $1", [name, now]); await workDone(h, q, `sync:${name}`, null); await log(true); return total;
  } catch (e: any) {
    const words = (e instanceof Broken ? e.message : `did not answer: ${e.message}`).slice(0, 200); await q("update syncs set state = $3, last_try_at = $2, error = $4 where source = $1", [name, now, e instanceof Broken || s!.state === 'broken' ? 'broken' : 'good', words]); await log(false, words);
    if (e instanceof Broken && !(await q('select 1 from messages where about = $1 and done_at is null', [`sync:${name}`])).length) await tell(h, q, { to: 'admins', icon: 'unplug', tone: 'red', urgent: true, byItself: true, title: `${NAMES[name] ?? name} is not connected`, body: words, action: 'Connect', page: 'syncs', about: `sync:${name}` });
    return { ...total, error: words };
  }
}
export const NAMES: Record<string, string> = { linkedin: 'LinkedIn', meta: 'Facebook + Instagram', platform: 'FundRaiseo platform', website: 'Website form', sheet: 'Master Sheet copy', letters: 'Email letters' };

// ---- doors for other computers. No sign-in here, so every message must carry the right signature.
export async function hooks(app: FastifyInstance, h: House) {
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_r, body, done) => done(null, body));
  const signed = (secret: string | undefined, body: Buffer | string, sent: unknown) => !!secret && typeof sent === 'string' && same(`sha256=${createHmac('sha256', secret).update(body).digest('hex')}`, sent);
  mailHooks(app, h);
  app.get('/hooks/meta', async (req, reply) => { const p = req.query as Row; if (p['hub.mode'] !== 'subscribe' || !h.env.META_VERIFY_WORD || !same(String(p['hub.verify_token'] ?? ''), h.env.META_VERIFY_WORD)) throw new Stop(403, 'No.'); return reply.type('text/plain').send(String(p['hub.challenge'] ?? '').replace(/[^\w-]/g, '').slice(0, 200)); });
  app.post('/hooks/meta', { bodyLimit: 256 * 1024 }, async (req) => { // check, keep, answer at once. Nothing else.
    const body = req.body as Buffer; if (!signed(h.env.META_APP_SECRET, body, req.headers['x-hub-signature-256'])) throw new Stop(403, 'No.');
    const n = JSON.parse(body.toString('utf8')) as Row, entries: Entry[] = [];
    for (const e of (n.entry ?? []) as Row[]) for (const c of (e.changes ?? []) as Row[]) if (c.field === 'leadgen' && /^\d+$/.test(String(c.value?.leadgen_id))) entries.push({ ref: String(c.value.leadgen_id), raw: c.value, clean: {} });
    await receive(h, 'meta', entries); return { ok: true };
  });
  app.post('/hooks/website', { config: { rateLimit: { max: 60, timeWindow: MINUTE } } }, async (req) => {
    const body = req.body as Buffer, time = String(req.headers['x-timestamp'] ?? ''); if (!/^\d{10,13}$/.test(time) || Math.abs(h.now() - Number(time) * (time.length === 10 ? 1000 : 1)) > 5 * MINUTE || !signed(h.env.WEBSITE_SECRET, `${time}.${body.toString('utf8')}`, req.headers['x-signature'])) throw new Stop(403, 'No.');
    const f = JSON.parse(body.toString('utf8')) as Row; if (!f.id) throw new Stop(400, 'Every form needs an id.');
    const n = await receive(h, 'website', [{ ref: String(f.id).slice(0, 100), raw: f, clean: { name: f.name, email: f.email, phone: f.phone, company: f.company, about: f.message, campaign: f.utm_campaign ?? '', source: 'website', registeredAt: at(h.now()) } }]);
    await h.db.q("insert into syncs (source, last_ok_at) values ('website',$1) on conflict (source) do update set last_ok_at = excluded.last_ok_at", [at(h.now())]); await h.db.q("insert into sync_runs (source, at, got, fresh, known) values ('website',$1,1,$2,$3)", [at(h.now()), n.fresh, n.known]); return { ok: true };
  });
}

export function syncs(app: FastifyInstance, h: House) {
  const q = h.db.q;
  app.get('/api/syncs', async (req) => {
    me(req, 'admin'); const rows = new Map((await q('select * from syncs')).map((s) => [s.source, s]));
    const [w] = await q('select count(*)::int as n, min(at) as at from sheet_wait'), [m] = await q("select count(*)::int as n from mails where india_day(created_at) = india_day($1::timestamptz)", [at(h.now())]);
    const line = (source: string, how: string, x: Row = {}) => { const s = rows.get(source), pipe = PIPES[source], on = h.practice || (pipe ? ready(h, pipe) : true); return { source, name: NAMES[source], how, state: !on ? 'off' : s?.state ?? 'good', error: s?.error ?? '', lastOk: s?.last_ok_at ?? null, ...x }; };
    const list = [line('linkedin', 'Every 15 minutes', { connect: true }), line('meta', 'At once, and a safety check every 15 minutes'), line('platform', 'Every hour'), line('website', 'At once', { state: h.practice || h.env.WEBSITE_SECRET ? 'good' : 'off' }), line('sheet', w!.n ? `${w!.n} changes on the way` : 'A few seconds behind', { state: h.practice || h.env.SHEET_ID ? rows.get('sheet')?.state ?? 'good' : 'off' }), line('letters', `${m!.n} letters today`, { state: h.practice || h.env.BREVO_KEY ? rows.get('letters')?.state ?? 'good' : 'off' })];
    const { getV1PullState } = await import('./v1pull.ts');
    return { list, runs: await q('select id, source, at, got, fresh, known, ok, error from sync_runs order by id desc limit 40'), waiting: (await q("select count(*)::int as n from intake where status = 'waiting'"))[0]!.n, v1Pull: await getV1PullState(h) };
  });
  app.post('/api/syncs/v1-sheet/toggle', { config: { rateLimit: { max: 20, timeWindow: 10 * MINUTE } } }, async (req) => {
    const p = me(req, 'admin');
    if (h.practice) throw new Stop(409, 'V1 Sheet pull works on real data only.');
    const disabled = !!(req.body as { disabled?: boolean } | null)?.disabled;
    const { setV1PullState } = await import('./v1pull.ts');
    const state = await setV1PullState(h, disabled, p.name);
    await note(h, q, req, p, disabled ? 'Disabled V1 Sheet pull' : 'Re-enabled V1 Sheet pull (add-only mode)', false, 'change');
    return state;
  });
  app.post('/api/syncs/v1-sheet/pull', { config: { rateLimit: { max: 10, timeWindow: 10 * MINUTE } } }, async (req) => {
    const p = me(req, 'admin');
    if (h.practice) throw new Stop(409, 'V1 Sheet pull works on real data only.');
    const { pullV1Sheet } = await import('./v1pull.ts');
    try {
      const r = await pullV1Sheet(h);
      await note(h, q, req, p, r.mode === 'add-only' ? `Checked V1 Sheet (add-only: +${r.leads} missing, ${r.skipped} skipped)` : `Pulled V1 Sheet (${r.leads} leads, ${r.calls} calls)`, false, 'change');
      return r;
    } catch (e) {
      if (e instanceof Stop) throw e;
      await q("insert into sync_runs (source, at, got, fresh, known, ok, error) values ('sheet',$1,0,0,0,false,$2)", [at(h.now()), (e as Error).message]);
      throw new Stop(500, `Could not pull V1 Sheet: ${(e as Error).message}`);
    }
  });
  app.post('/api/syncs/:source/run', { config: { rateLimit: { max: 30, timeWindow: 10 * MINUTE } } }, async (req) => {
    me(req, 'admin'); const { source } = req.params as { source: string }; if (!NAMES[source]) throw new Stop(404, 'We do not know this one.');
    const { tick } = await import('./jobs.ts'); if (!PIPES[source]) { await tick(h); return { ok: true }; }
    const r = await run(h, source); if (r.error) throw new Stop(409, `${NAMES[source]}: ${r.error}.`); if (r.off) throw new Stop(409, 'The keys are not set yet.'); await tick(h); return r;
  });
  // LinkedIn asks a person to say yes on LinkedIn's own page. The state word works one time, for 10 minutes.
  app.post('/api/syncs/linkedin/connect', async (req) => {
    const p = me(req, 'admin');
    if (h.practice) { await q("update syncs set state = 'good', error = '' where source = 'linkedin'"); await workDone(h, q, 'sync:linkedin', p.id); const { missedLead } = await import('./practice-data.ts'); await missedLead(h); const { tick } = await import('./jobs.ts'); await tick(h); await note(h, q, req, p, 'Connected LinkedIn again', true, 'change'); return { ok: true }; }
    if (!ready(h, linkedin)) throw new Stop(409, 'The LinkedIn keys are not set yet.');
    const state = L.newToken(); await keep(h, q, 'linkedin_state', { print: L.fingerprint(state), until: h.now() + 10 * MINUTE, by: p.name });
    return { go: `${LI_AUTH}/authorization?${new URLSearchParams({ response_type: 'code', client_id: h.env.LINKEDIN_CLIENT_ID!, redirect_uri: `${h.address}/connect/linkedin`, scope: 'r_marketing_leadgen_automation', state })}` };
  });
  app.get('/connect/linkedin', async (req, reply) => {
    const p = req.query as Row, s = await setting<Row>(q, 'linkedin_state', {}); if (!p.code || !p.state || !s.print || h.now() > s.until || !same(L.fingerprint(String(p.state)), s.print)) throw new Stop(403, 'This connection is too old. Press Connect again.');
    await q("delete from settings where name = 'linkedin_state'"); const t = await json(h, `${LI_AUTH}/accessToken`, form({ grant_type: 'authorization_code', code: String(p.code), redirect_uri: `${h.address}/connect/linkedin`, ...liKeys(h) }));
    await saveToken(h, t); await q("update syncs set state = 'good', error = '' where source = 'linkedin'"); await note(h, q, req, { name: s.by }, 'Connected LinkedIn again', true, 'change'); void run(h, 'linkedin'); return reply.redirect('/syncs');
  });
}
