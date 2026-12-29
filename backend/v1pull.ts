// Read-only pull from the live V1 Google Sheet straight into PostgreSQL (Admin Syncs page button).
// STRICTLY uses spreadsheets.readonly scope — can NEVER write to or modify V1.
// STRICTLY strips App Users password columns (H, I, Q, R -> 0-based indices 7, 8, 16, 17).
import { createSign } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { bringIn, type Reading } from './reading.ts';
import { at, Stop, type House } from './house.ts';

const MASTER_TABS = [
  'Leads',
  'Rejected Leads',
  'Call Log',
  'App Users',
  'Platform Sync Data',
  'Email Log',
  'Held Duplicates',
  'Cleanup Log',
  'Not Duplicates',
  'Feedback',
  'Assignment Log',
];
const FORMS_TABS = ['Linkedin Leads', 'Meta leads'];
const SECRET_COLS = new Set([7, 8, 16, 17]);

const b64url = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');

async function accessToken(key: { client_email: string; private_key: string }) {
  const now = Math.floor(Date.now() / 1000);
  const head = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url({
    iss: key.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`;
  const sign = createSign('RSA-SHA256');
  sign.update(head);
  const jwt = `${head}.${sign.sign(key.private_key, 'base64url')}`;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  });
  if (!res.ok) throw new Error(`Google token failed (${res.status}).`);
  return ((await res.json()) as { access_token: string }).access_token;
}

async function fetchTabs(token: string, sheetId: string, names: string[]) {
  const qs = names.map((t) => `ranges=${encodeURIComponent(`'${t}'`)}`).join('&');
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values:batchGet?valueRenderOption=FORMATTED_VALUE&${qs}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Google Sheet read failed (${res.status}).`);
  const data = (await res.json()) as { valueRanges?: { values?: unknown[][] }[] };
  const out: Record<string, [number, ...string[]][]> = {};
  names.forEach((name, idx) => {
    const raw = data.valueRanges?.[idx]?.values ?? [];
    out[name] = raw.map((row, rIdx) => [
      rIdx + 1,
      ...row.map((cell, cIdx) => (name === 'App Users' && SECRET_COLS.has(cIdx) ? '' : cell == null ? '' : String(cell))),
    ]);
  });
  return out;
}

type SavedTwin = { kind: string; status: string; codeA: string; codeB: string | null; ref: string | null; why: string; decided_at: string | null; decided_by: number | null; undo: unknown; onPlatformA: boolean };
type SavedKnown = { code: string; kind: string; value: string; at: string };

type SavedHot = { person_id: number; code: string; note: string; created_at: string };

async function snapshotV2Duplicates(h: House): Promise<{ twins: SavedTwin[]; known: SavedKnown[]; hot: SavedHot[] }> {
  const q = h.db.q;
  const rows = await q(`select t.kind, t.status, t.why, t.decided_at, t.decided_by, t.undo,
      a.code as "codeA", b.code as "codeB", coalesce(i.ref, i.clean->'platform'->>'ref') as ref, a.on_platform as "onPlatformA"
    from twins t
    join leads a on a.id = t.lead_a
    left join leads b on b.id = t.lead_b
    left join intake i on i.id = t.intake_id
    where t.status in ('joined', 'different', 'ignored')
      and (t.undo is not null or t.status in ('different', 'ignored'))`);
  const knownRows = await q(`select l.code, ak.kind, ak.value, ak.at
    from also_known ak join leads l on l.id = ak.lead_id
    join twins t on t.id = ak.twin_id
    where t.undo is not null`);
  const hotRows = await q('select hl.person_id, l.code, hl.note, hl.created_at from hot_leads hl join leads l on l.id = hl.lead_id');
  return {
    twins: rows.map((x) => ({
      kind: x.kind, status: x.status, codeA: x.codeA, codeB: x.codeB ?? null, ref: x.ref ?? null,
      why: x.why, decided_at: x.decided_at ? new Date(x.decided_at).toISOString() : null,
      decided_by: x.decided_by ?? null, undo: x.undo ?? null, onPlatformA: !!x.onPlatformA,
    })),
    known: knownRows.map((x) => ({ code: x.code, kind: x.kind, value: x.value, at: new Date(x.at).toISOString() })),
    hot: hotRows.map((x) => ({ person_id: x.person_id, code: x.code, note: x.note ?? '', created_at: new Date(x.created_at).toISOString() })),
  };
}

async function restoreV2Duplicates(h: House, saved: { twins: SavedTwin[]; known: SavedKnown[]; hot: SavedHot[] }) {
  if (!saved.twins.length && !saved.known.length && !saved.hot.length) return 0;
  let restored = 0;
  await h.db.tx(async (q) => {
    for (const s of saved.twins) {
      const [a] = await q('select id, status, on_platform from leads where code = $1', [s.codeA]);
      if (!a) continue;
      if (s.kind === 'door' && s.ref) {
        const [t] = await q(`select t.id, t.intake_id from twins t join intake i on i.id = t.intake_id
          where t.kind = 'door' and t.lead_a = $1 and t.status = 'waiting'
            and (i.ref = $2 or i.clean->'platform'->>'ref' = $2) limit 1`, [a.id, s.ref]);
        if (!t) continue;
        await q('update twins set status = $2, decided_at = $3, decided_by = $4, undo = $5 where id = $1', [t.id, s.status, s.decided_at, s.decided_by, s.undo ? JSON.stringify(s.undo) : null]);
        if (s.status === 'joined') {
          await q("update intake set status = 'noted', lead_id = $2 where id = $1", [t.intake_id, a.id]);
          if (s.onPlatformA && !a.on_platform) await q('update leads set on_platform = true where id = $1', [a.id]);
        } else if (s.status === 'ignored') {
          await q("update intake set status = 'ignored' where id = $1", [t.intake_id]);
        }
        restored++;
      } else if (s.kind === 'list' && s.codeB) {
        const [b] = await q('select id, status from leads where code = $1', [s.codeB]);
        if (!b || b.id === a.id) continue;
        const [t] = await q("select id from twins where kind = 'list' and status = 'waiting' and ((lead_a = $1 and lead_b = $2) or (lead_a = $2 and lead_b = $1)) limit 1", [a.id, b.id]);
        if (t) {
          await q('update twins set status = $2, decided_at = $3, decided_by = $4, undo = $5 where id = $1', [t.id, s.status, s.decided_at, s.decided_by, s.undo ? JSON.stringify(s.undo) : null]);
          if (s.status === 'joined' && b.status !== 'joined') {
            await q("update leads set status = 'joined', joined_into = $2, email = null, phone = null, next_on = null where id = $1", [b.id, a.id]);
            if (s.onPlatformA && !a.on_platform) await q('update leads set on_platform = true where id = $1', [a.id]);
          }
          restored++;
        }
      }
    }
    for (const k of saved.known) {
      const [l] = await q('select id from leads where code = $1', [k.code]);
      if (!l) continue;
      const exists = await q('select 1 from also_known where lead_id = $1 and kind = $2 and value = $3 limit 1', [l.id, k.kind, k.value]);
      if (!exists.length) {
        await q('insert into also_known (lead_id, kind, value, at) values ($1,$2,$3,$4)', [l.id, k.kind, k.value, k.at]);
        restored++;
      }
    }
    for (const hl of saved.hot) {
      const [l] = await q('select id from leads where code = $1', [hl.code]);
      if (!l) continue;
      await q('insert into hot_leads (person_id, lead_id, note, created_at) values ($1,$2,$3,$4) on conflict (person_id, lead_id) do nothing', [hl.person_id, l.id, hl.note, hl.created_at]);
    }
  });
  return restored;
}

export async function pullV1Sheet(h: House) {
  const keyPath = h.env.GOOGLE_KEY_FILE || join(homedir(), 'FundRaiseo-CRM-Data', 'google-reader-key.json');
  const masterId = h.env.MASTER_SHEET_ID || '1yBfWY5habAK5kItxAU2drQci7IlY8g1qb3xpKoyXM1A';
  const formsId = h.env.FORMS_SHEET_ID || '';
  const backupDir = join(homedir(), 'FundRaiseo-CRM-Data', 'backups');
  const fallback = h.env.FALLBACK_READING || join(backupDir, 'reading-20261227.json');

  if (!existsSync(keyPath)) throw new Stop(409, `Read-only Google key not found at ${keyPath}.`);
  const key = JSON.parse(readFileSync(keyPath, 'utf8')) as { client_email: string; private_key: string };
  const token = await accessToken(key);
  const master = await fetchTabs(token, masterId, MASTER_TABS);

  let forms: Record<string, [number, ...string[]][]>;
  if (formsId) {
    forms = await fetchTabs(token, formsId, FORMS_TABS);
  } else if (existsSync(fallback)) {
    const prev = JSON.parse(readFileSync(fallback, 'utf8')) as Reading;
    if (!prev.books?.Forms) throw new Stop(409, 'Fallback backup has no Forms tab.');
    forms = prev.books.Forms;
  } else {
    throw new Stop(409, 'No Forms Sheet ID or backup snapshot found.');
  }

  const savedDupes = await snapshotV2Duplicates(h);
  const readAt = at(h.now());
  const reading: Reading = { kind: 'fundraiseo-reading', readAt, books: { Master: master, Forms: forms } };
  mkdirSync(backupDir, { recursive: true });
  const backupFile = join(backupDir, `reading-${readAt.replace(/[-:T]/g, '').slice(0, 12)}.json`);
  writeFileSync(backupFile, JSON.stringify(reading), { mode: 0o600 });
  chmodSync(backupFile, 0o600);

  const r = await bringIn(h, reading);
  const kept = await restoreV2Duplicates(h, savedDupes);
  await h.db.q('insert into readings (read_at, in_at, counts) values ($1,$1,$2)', [readAt, JSON.stringify(r.counts)]);
  const leadsCount = Math.max(0, (master['Leads']?.length ?? 1) - 1);
  const callsCount = Math.max(0, (master['Call Log']?.length ?? 1) - 1);
  await h.db.q("insert into sync_runs (source, at, got, fresh, known, ok, error) values ('sheet',$1,$2,$2,0,true,'')", [readAt, leadsCount]);
  return { ok: true, readAt, leads: leadsCount, calls: callsCount, kept, counts: r.counts };
}
