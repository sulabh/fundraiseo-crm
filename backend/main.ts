// Starts the app. Three ways:
//   server.mjs            the practice app on this computer, with invented people
//   server.mjs real       the real leads on this computer only, in a real PostgreSQL
//   with DATABASE_URL     the real server
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openLocal, openServer, setUp, type Db } from './db.ts';
import { build } from './app.ts';
import { tick } from './jobs.ts';
import { fillLists } from './lists.ts';
import { freshPractice } from './practice.ts';
import { at, keep, note, post, setting, tell, type House } from './house.ts';
import { newLink, welcomeLetter } from './door.ts';
import { DATA, NoPostgres, openHere, type Here } from './here.ts';
import { bringIn, type Reading } from './reading.ts';
import { checkHealth } from './extras.ts';
import { cleanEmail, cleanPhone } from '../shared/door.ts';
import { indiaDay } from '../shared/days.ts';

declare const BUILD: string;
const file = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const env = process.env, mode = env.DATABASE_URL ? 'server' : process.argv[2] === 'real' || process.argv[2] === 'help-me-in' ? 'real' : 'practice', port = Number(env.PORT ?? (mode === 'real' ? 4180 : 4170)), say = (...x: string[]) => console.log(x.map((s) => `  ${s}`).join('\n'));

function practiceKey() { // made by the app itself on the first start, kept only on this computer
  const f = file('../local-data/app-key');
  if (!existsSync(f)) { writeFileSync(f, randomBytes(32).toString('base64')); chmodSync(f, 0o600); }
  return readFileSync(f, 'utf8');
}

/** A new, empty server has nobody who can say yes. FIRST_ADMINS="Name <email> phone; Name <email> phone" sends the first two people a door link, one time. */
async function firstAdmins(h: House) {
  const list = [...(env.FIRST_ADMINS ?? '').matchAll(/([^<>;]+)<([^<>;\s]+@[^<>;\s]+)>\s*([^;]+)/g)]; if (!list.length || (await h.db.q('select 1 from people limit 1')).length) return;
  if (list.length < 2) throw new Error('FIRST_ADMINS needs two people. We always need two Admins.');
  await h.db.tx(async (q) => { for (const [, name, email, phone] of list) { const [p] = await q("insert into people (name, email, phone, jobs, created_at) values ($1,$2,$3,'{admin}',$4) returning id", [name!.trim(), cleanEmail(email!), cleanPhone(phone!), at(h.now())]); await post(h, q, cleanEmail(email!), 'open', welcomeLetter(name!.trim(), await newLink(h, q, p!.id, 'open'))); await note(h, q, null, { name: 'The app' }, `First Admin: ${name!.trim()}`, true, 'change'); } });
}

/** A new reading of the Google Sheet waits in "local-data" of the app folder. Bring it in, and move the file away from there, next to the database. */
async function takeReading(h: House, here: Here) {
  const f = file('../local-data/reading.json'); if (!existsSync(f) || Date.now() - statSync(f).mtimeMs < 2000) return; // 2 seconds: it could still be on its way
  const dir = join(DATA, 'readings'), stamp = new Date(h.now() + 5.5 * 3_600_000).toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-'); mkdirSync(dir, { recursive: true, mode: 0o700 });
  const away = (name: string) => { const to = join(dir, name); copyFileSync(f, to); chmodSync(to, 0o600); rmSync(f); for (const x of readdirSync(dir).filter((x) => /^reading-.*\.json$/.test(x)).sort().slice(0, -3)) rmSync(join(dir, x)); };
  say('A new reading of the Google Sheet is here. One moment...');
  try {
    if ((await h.db.q('select 1 from leads limit 1')).length) await here.copy(); // first a safe copy of what is here now
    const r = JSON.parse(readFileSync(f, 'utf8')) as Reading, { counts, look } = await bringIn(h, r); away(`reading-${stamp}.json`); await checkHealth(h);
    say(`Done: ${counts[0]!.here} leads from the tab "Leads". All ${counts.length} numbers fit.${look.length ? ' Some lines want a look: see "Data health".' : ''}`, '');
  } catch (e: any) { away(`not-used-${stamp}.json`); const words = String(e?.message ?? e).slice(0, 600); say(`The reading was not used, and nothing was changed: ${words}`, ''); await tell(h, h.db.q, { to: 'admins', icon: 'sheet', tone: 'red', byItself: false, title: 'The new reading of the Google Sheet was not used', body: words, action: 'OK' }); }
}
/** One safe copy every day, a little after the start or at night. */
async function dailyCopy(h: House, here: Here) { const t = indiaDay(h.now()); if ((await setting<{ day?: string }>(h.db.q, 'copy', {})).day === t || !(await h.db.q('select 1 from leads limit 1')).length) return; const c = await here.copy(); await keep(h, h.db.q, 'copy', { day: t, at: at(h.now()), size: c.size }); }

/** "I cannot sign in": whoever can start files on this computer may make one new door link for an Admin. */
async function helpMeIn(db: Db, h: House) {
  const list = await db.q("select id, name from people where 'admin' = any(jobs) and status <> 'stopped' order by name"); if (!list.length) { say('There is no Admin yet.'); return; }
  say('Who are you?', '', ...list.map((p, i) => `${i + 1}  ${p.name}`), ''); const io = createInterface({ input: process.stdin, output: process.stdout }), n = Number(await io.question('  Type the number, then press Enter: ')); io.close(); const p = list[n - 1]; if (!p) { say('Nothing was changed.'); return; }
  const link = await db.tx(async (q) => { await q('update people set password_hash = null, phone_key = null, phone_key_new = null where id = $1', [p.id]); for (const t of ['sessions', 'computers']) await q(`delete from ${t} where person_id = $1`, [p.id]); await q('delete from wrong_tries where email = (select email from people where id = $1)', [p.id]); await note(h, q, null, p as { id: number; name: string }, 'Made a new door link with the help file on this computer', true, 'change'); return newLink(h, q, p.id, 'open'); });
  say('', 'Your new door link. It works one time. Pick a new password and connect your phone:', '', link, ''); if (process.platform === 'darwin') { const { execFile } = await import('node:child_process'); execFile('open', [link], () => {}); }
}

async function start() {
  if (mode !== 'server') {
    const other = await fetch(`http://localhost:${port}/api/hello`).then((r) => r.json(), () => null) as { build?: string } | null;
    if (process.argv[2] === 'help-me-in') { if (!other?.build) { say('Please start the app first, then double-click me again.'); process.exit(1); } }
    else {
      if (other?.build && other.build !== BUILD) { console.log('\n  An older version of the app is still open.\n  Close its black window first, then double-click the start file again.\n'); process.exit(1); }
      if (other?.build) { console.log(`\n  The app is open already: http://localhost:${port}\n`); process.exit(0); }
    }
    mkdirSync(file('../local-data'), { recursive: true, mode: 0o700 });
  } else if (!env.APP_KEY || !env.APP_ADDRESS?.startsWith('https://')) {
    throw new Error('The real server needs APP_KEY and APP_ADDRESS (https). Set them in the secret store.');
  }
  const here = mode === 'real' ? await openHere() : null, practice = mode === 'practice';
  const key = Buffer.from(here ? here.key : practice ? practiceKey() : env.APP_KEY!, 'base64');
  if (key.length !== 32) throw new Error('APP_KEY must be 32 bytes, in base64.');
  const db = here ? here.db : practice ? await openLocal(file('../local-data/database')) : await openServer(env.DATABASE_URL!);
  const h: House = { db, key, practice, local: mode !== 'server', address: mode === 'server' ? env.APP_ADDRESS!.replace(/\/$/, '') : `http://localhost:${port}`, now: Date.now, build: BUILD, env: mode === 'server' ? env : {}, fetch };
  if (process.argv[2] === 'help-me-in') { await helpMeIn(db, h); await db.close(); return; }
  if (!here) await setUp(db); // on this computer the tables are made with the owner's key, see here.ts
  if (practice) await freshPractice(h); else { await db.tx((q) => fillLists(q)); if (here) await takeReading(h, here); else await firstAdmins(h); }
  const app = await build(h, file('./screens'));
  await app.listen({ port, host: mode === 'server' ? '0.0.0.0' : 'localhost' }); // on this computer: nobody else can reach it
  console.log(`\n  FundRaiseo CRM ${h.build}\n  ${practice ? 'Practice app, invented people only.' : here ? `The real leads, on this computer only. PostgreSQL ${here.major}.` : ''}\n\n  Open: ${h.address}\n\n  To stop: press Control + C, or close this window.\n`);
  if (here && !(await db.q('select 1 from people limit 1')).length) say('There is no reading of the Google Sheet yet, so nobody can sign in.', '');
  let busy = false; const work = async () => { if (busy) return; busy = true; try { if (here) { await takeReading(h, here); await dailyCopy(h, here); } } catch (e: any) { console.error('  ', e?.message ?? e); } await tick(h); busy = false; };
  void work(); const timer = setInterval(work, 20_000); // the background jobs
  let closing = false;
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(s, async () => {
    if (closing) return; closing = true;
    clearInterval(timer); await app.close(); if (here) await here.stop(); else await db.close(); process.exit(0);
  });
}
start().catch((e) => {
  if (e instanceof NoPostgres) { console.error(`\n  ${e.message}\n`); process.exit(3); }
  console.error('\n  The app could not start:', e?.code === 'EADDRINUSE' ? `another program uses door number ${port}.` : e?.message ?? e, '\n');
  process.exit(1);
});
