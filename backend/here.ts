// The real database on this computer: a PostgreSQL of its own, only for this app, with its data outside the Desktop.
// Nobody from outside can reach it: it listens on this computer only, and every role has its own long password.
//   crm_owner  makes and changes the tables, and makes the safe copies
//   crm_app    the app: reads and writes the lists, cannot change the tables or the security log
//   crm_read   only looks. No passwords, no sign-ins, no keys
import { execFile, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { openServer, setUp, type Db } from './db.ts';

export class NoPostgres extends Error {}
const env = process.env, OLDEST = 15, TESTED = [18, 16, 17], MAC = '/Applications/Postgres.app/Contents/Versions';
export const DATA = env.FR_DATA ?? join(homedir(), 'FundRaiseo-CRM-Data'), PORT = Number(env.FR_DATABASE_PORT ?? 54180);
const CLUSTER = join(DATA, 'database'), LOG = join(DATA, 'database.log'), quiet = { ...env, LC_ALL: 'C', LANG: 'C', PGPASSWORD: undefined, PGHOST: undefined, PGPORT: undefined, PGUSER: undefined, PGDATABASE: undefined, PGDATA: undefined };

/** Every PostgreSQL we can find on this computer, the newest first. */
export function programs(): { bin: string; major: number }[] {
  const inside = (d: string) => { try { return readdirSync(d).map((x) => join(d, x, 'bin')); } catch { return []; } }, all = [...inside(MAC), ...inside('/Library/PostgreSQL'), ...['/opt/homebrew/opt', '/usr/local/opt'].flatMap((d) => inside(d).filter((x) => /postgresql/.test(x))), ...inside('/usr/lib/postgresql'), ...(env.PATH ?? '').split(':')], out = new Map<number, string>();
  for (const bin of all) { if (!bin || !existsSync(join(bin, 'initdb')) || !existsSync(join(bin, 'pg_ctl')) || !existsSync(join(bin, 'pg_dump'))) continue; const r = spawnSync(join(bin, 'postgres'), ['--version'], { encoding: 'utf8', timeout: 20_000 }), major = Number(/(\d+)(?:\.|\s|$)/.exec(r.stdout ?? '')?.[1] ?? 0); if (major && !/(beta|rc|devel)/.test(r.stdout) && !out.has(major)) out.set(major, bin); }
  return [...out].map(([major, bin]) => ({ major, bin })).sort((a, b) => b.major - a.major);
}
/** A long password that the app makes itself on the first start. It stays in this folder; nobody types it. */
export function secret(name: string) { const d = join(DATA, 'keys'), f = join(d, name); mkdirSync(d, { recursive: true, mode: 0o700 }); if (!existsSync(f)) { writeFileSync(f, randomBytes(32).toString(name === 'app-key' ? 'base64' : 'base64url'), { mode: 0o600 }); chmodSync(f, 0o600); } return readFileSync(f, 'utf8').trim(); }
const run = (bin: string, tool: string, args: string[], more: NodeJS.ProcessEnv = {}) => { const r = spawnSync(join(bin, tool), args, { encoding: 'utf8', env: { ...quiet, ...more }, timeout: 120_000, stdio: ['ignore', tool === 'pg_ctl' ? 'ignore' : 'pipe', tool === 'pg_ctl' ? 'ignore' : 'pipe'] }); return { ok: r.status === 0, says: `${r.stderr ?? ''}${r.stdout ?? ''}`.trim() || (r.error?.message ?? '') }; }; // pg_ctl: the database keeps the pipes open, so we do not wait for them

/** Finds PostgreSQL, makes the database the first time, starts it, and gives back what the app needs. */
export async function openHere(): Promise<Here> {
  mkdirSync(DATA, { recursive: true, mode: 0o700 }); chmodSync(DATA, 0o700);
  const found = programs(), has = existsSync(join(CLUSTER, 'PG_VERSION')) ? Number(readFileSync(join(CLUSTER, 'PG_VERSION'), 'utf8').trim()) : 0, use = has ? found.find((p) => p.major === has) : TESTED.map((v) => found.find((p) => p.major === v)).find(Boolean) ?? found.find((p) => p.major >= OLDEST);
  if (!use) throw new NoPostgres(has ? `The database was made with PostgreSQL ${has}, and that is not on this computer any more. Please install PostgreSQL ${has} again.` : 'PostgreSQL is not on this computer yet.');
  const { bin } = use, owner = secret('database-owner'), appPass = secret('database-app'), readPass = secret('database-read'), url = (who: string, pass: string, db = 'crm') => `postgres://${who}:${pass}@127.0.0.1:${PORT}/${db}`;
  if (!has) {
    const half = `${CLUSTER}-new`; rmSync(half, { recursive: true, force: true }); const pw = join(DATA, 'keys', 'database-owner'); let r = { ok: false, says: '' };
    for (const words of [['--locale-provider=icu', '--icu-locale=en-US'], []]) { r = run(bin, 'initdb', ['-D', half, '-U', 'crm_owner', `--pwfile=${pw}`, '-A', 'scram-sha-256', '-E', 'UTF8', '--locale=C', '--data-checksums', ...words]); if (r.ok) break; rmSync(half, { recursive: true, force: true }); }
    if (!r.ok) throw new Error(`The database could not be made. ${r.says.slice(-400)}`);
    writeFileSync(join(half, 'postgresql.auto.conf'), `listen_addresses = '127.0.0.1'\nport = ${PORT}\nunix_socket_directories = ''\nmax_connections = 30\npassword_encryption = 'scram-sha-256'\nlog_statement = 'none'\nlog_min_error_statement = 'panic'\nlog_parameter_max_length_on_error = 0\nlog_error_verbosity = 'terse'\n`, { mode: 0o600 }); // the log never gets a name or a phone number
    renameSync(half, CLUSTER);
  }
  const on = run(bin, 'pg_ctl', ['-D', CLUSTER, 'status']).ok;
  if (!on && !run(bin, 'pg_ctl', ['-D', CLUSTER, '-l', LOG, '-w', '-t', '60', '-o', `-p ${PORT}`, 'start']).ok) { const tail = existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').slice(-4).join('\n  ') : ''; throw new Error(`The database did not start.\n  ${tail}`); }
  try { chmodSync(LOG, 0o600); } catch { /* it was running already */ }
  const first = await openServer(url('crm_owner', owner, 'postgres')); try { if (!(await first.q("select 1 from pg_database where datname = 'crm'")).length) await first.q('create database crm'); } finally { await first.close(); }
  const boss = await openServer(url('crm_owner', owner)); try { await setUp(boss); await roles(boss, appPass, readPass); } finally { await boss.close(); }
  const db = await openServer(url('crm_app', appPass));
  return {
    db, major: use.major, key: secret('app-key'),
    copy: () => copy(bin, owner),
    stop: async () => { await db.close(); run(bin, 'pg_ctl', ['-D', CLUSTER, '-m', 'fast', '-w', '-t', '30', 'stop']); },
  };
}
export type Here = { db: Db; major: number; key: string; copy: () => Promise<{ name: string; size: number }>; stop: () => Promise<void> };

const SECRET = ['sessions', 'links', 'old_passwords', 'computers', 'wrong_tries', 'settings', 'buzz'];
/** Who may do what. Set again on every start, so a new table is never forgotten. */
async function roles(db: Db, appPass: string, readPass: string) {
  const word = (s: string) => { if (!/^[\w-]{40,}$/.test(s)) throw new Error('A database password looks wrong.'); return `'${s}'`; };
  for (const [name, pass] of [['crm_app', appPass], ['crm_read', readPass]] as const) { if (!(await db.q('select 1 from pg_roles where rolname = $1', [name])).length) await db.q(`create role ${name} login`); await db.q(`alter role ${name} with login nosuperuser nocreatedb nocreaterole nobypassrls password ${word(pass)}`); }
  await db.script(`revoke all on database crm from public; revoke all on schema public from public; grant connect on database crm to crm_app, crm_read; grant usage on schema public to crm_app, crm_read;
    grant select, insert, update, delete on all tables in schema public to crm_app; grant usage, select on all sequences in schema public to crm_app; revoke update, delete on security_log from crm_app; revoke insert, update, delete on done_files from crm_app;
    revoke all on all tables in schema public from crm_read; grant select on all tables in schema public to crm_read; revoke all on ${SECRET.join(', ')}, people from crm_read;
    grant select (id, name, email, phone, status, jobs, papers, takes, most_a_day, away, created_at, last_in_at) on people to crm_read; alter role crm_read set default_transaction_read_only = on;`);
}

const COPIES = join(DATA, 'copies'), KEEP = 14;
/** One safe copy of everything, in a file on this computer. The newest 14 stay. */
function copy(bin: string, owner: string): Promise<{ name: string; size: number }> {
  mkdirSync(COPIES, { recursive: true, mode: 0o700 }); const name = `crm-${new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')}.dump`, half = join(COPIES, `.${name}`);
  return new Promise((ok, no) => execFile(join(bin, 'pg_dump'), ['-h', '127.0.0.1', '-p', String(PORT), '-U', 'crm_owner', '-d', 'crm', '-Fc', '-f', half], { env: { ...quiet, PGPASSWORD: owner }, timeout: 600_000 }, (e, _o, says) => {
    if (e) { rmSync(half, { force: true }); no(new Error(`The safe copy did not work. ${String(says).trim().split('\n')[0]!.slice(0, 200)}`)); return; }
    chmodSync(half, 0o600); renameSync(half, join(COPIES, name)); for (const f of readdirSync(COPIES).filter((f) => /^crm-.*\.dump$/.test(f)).sort().slice(0, -KEEP)) rmSync(join(COPIES, f), { force: true }); ok({ name, size: statSync(join(COPIES, name)).size });
  }));
}
