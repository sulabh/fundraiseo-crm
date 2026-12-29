// Read-only pull from the live V1 Google Sheet into local-data/reading.json.
// STRICTLY uses spreadsheets.readonly scope — can NEVER write to or modify V1.
// STRICTLY strips App Users password columns (H, I, Q, R -> 0-based indices 7, 8, 16, 17).
import { createSign } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const KEY_PATH = process.env.GOOGLE_KEY_FILE || join(homedir(), 'FundRaiseo-CRM-Data', 'google-reader-key.json');
const MASTER_SHEET_ID = process.env.MASTER_SHEET_ID || '1yBfWY5habAK5kItxAU2drQci7IlY8g1qb3xpKoyXM1A';
const FORMS_SHEET_ID = process.env.FORMS_SHEET_ID || '';
const FALLBACK_READING = process.env.FALLBACK_READING || join(homedir(), 'FundRaiseo-CRM-Data', 'backups', 'reading-20261227.json');
const BACKUP_DIR = join(homedir(), 'FundRaiseo-CRM-Data', 'backups');
const OUT_READING = resolve(__dirname, '../local-data/reading.json');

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

// 0-based Excel column indices to ALWAYS blank out on "App Users" (H=7, I=8, Q=16, R=17).
const APP_USERS_SECRET_COLS = new Set([7, 8, 16, 17]);

function b64url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

async function getAccessToken(key) {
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
  if (!res.ok) throw new Error(`Google token request failed (${res.status}): ${await res.text()}`);
  const data = await res.json();
  return data.access_token;
}

async function getMeta(token, sheetId) {
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}?fields=properties.title,sheets.properties(title,gridProperties.rowCount)`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Failed reading sheet metadata (${res.status}): ${await res.text()}`);
  return res.json();
}

async function fetchTabs(token, sheetId, tabNames) {
  const qs = tabNames.map((t) => `ranges=${encodeURIComponent(`'${t}'`)}`).join('&');
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values:batchGet?valueRenderOption=FORMATTED_VALUE&${qs}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Failed reading tabs (${res.status}): ${await res.text()}`);
  const data = await res.json();
  const out = {};
  tabNames.forEach((name, idx) => {
    const rawRows = data.valueRanges?.[idx]?.values ?? [];
    // reading.ts expects [rowNumber, col1, col2, ...]
    out[name] = rawRows.map((row, rIdx) => {
      const cleaned = row.map((cell, cIdx) => {
        if (name === 'App Users' && APP_USERS_SECRET_COLS.has(cIdx)) return '';
        return cell == null ? '' : String(cell);
      });
      return [rIdx + 1, ...cleaned];
    });
  });
  return out;
}

async function main() {
  if (!existsSync(KEY_PATH)) throw new Error(`Key file not found at ${KEY_PATH}`);
  const key = JSON.parse(readFileSync(KEY_PATH, 'utf8'));
  const token = await getAccessToken(key);

  console.log('Connected read-only to Google Sheets API.');
  const meta = await getMeta(token, MASTER_SHEET_ID);
  const availableTabs = (meta.sheets ?? []).map((s) => s.properties.title);
  const missing = MASTER_TABS.filter((t) => !availableTabs.includes(t));
  if (missing.length) throw new Error(`Missing required tabs in Master sheet: ${missing.join(', ')}`);

  const extraTabs = availableTabs.filter((t) => !MASTER_TABS.includes(t));
  const master = await fetchTabs(token, MASTER_SHEET_ID, MASTER_TABS);

  let forms;
  let formsSource = '';
  if (FORMS_SHEET_ID) {
    const fMeta = await getMeta(token, FORMS_SHEET_ID);
    const fAvail = (fMeta.sheets ?? []).map((s) => s.properties.title);
    const fMissing = FORMS_TABS.filter((t) => !fAvail.includes(t));
    if (fMissing.length) throw new Error(`Missing required tabs in Forms sheet: ${fMissing.join(', ')}`);
    forms = await fetchTabs(token, FORMS_SHEET_ID, FORMS_TABS);
    formsSource = `live Forms sheet (${FORMS_SHEET_ID})`;
  } else if (existsSync(FALLBACK_READING)) {
    const prev = JSON.parse(readFileSync(FALLBACK_READING, 'utf8'));
    if (!prev.books?.Forms) throw new Error(`Fallback reading ${FALLBACK_READING} has no Forms book`);
    forms = prev.books.Forms;
    formsSource = `preserved from ${FALLBACK_READING}`;
  } else {
    throw new Error('No FORMS_SHEET_ID set and no fallback reading found.');
  }

  const readAt = new Date().toISOString();
  const reading = {
    kind: 'fundraiseo-reading',
    readAt,
    books: { Master: master, Forms: forms },
  };

  mkdirSync(BACKUP_DIR, { recursive: true });
  mkdirSync(dirname(OUT_READING), { recursive: true });
  const stamp = readAt.replace(/[-:T]/g, '').slice(0, 12);
  const backupFile = join(BACKUP_DIR, `reading-${stamp}.json`);
  const payload = JSON.stringify(reading);
  writeFileSync(backupFile, payload, { mode: 0o600 });
  chmodSync(backupFile, 0o600);
  writeFileSync(OUT_READING, payload, { mode: 0o600 });
  chmodSync(OUT_READING, 0o600);

  console.log(`\nMaster sheet: "${meta.properties?.title}"`);
  console.log('Imported Master tabs (data rows excluding header):');
  for (const t of MASTER_TABS) {
    const n = Math.max(0, (master[t]?.length ?? 0) - 1);
    console.log(`  - ${t}: ${n}`);
  }
  console.log(`\nForms book (${formsSource}):`);
  for (const t of FORMS_TABS) {
    const n = Math.max(0, (forms[t]?.length ?? 0) - 1);
    console.log(`  - ${t}: ${n}`);
  }
  if (extraTabs.length) {
    console.log(`\nOther tabs in Master sheet (not imported by reading.ts): ${extraTabs.join(', ')}`);
  }
  console.log(`\nBackup saved (0600): ${backupFile}`);
  console.log(`Staged for import (0600): ${OUT_READING}`);
  console.log('App Users password columns (H, I, Q, R): STRIPPED.');
}

main().catch((err) => {
  console.error('Pull failed:', err.message);
  process.exit(1);
});
