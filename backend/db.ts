// The database. On your computer: PostgreSQL inside the app (PGlite). On the server: a real PostgreSQL. Same SQL for both.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export type Row = Record<string, any>;
export type Q = <T extends Row = Row>(sql: string, params?: unknown[]) => Promise<T[]>;
export type Db = { q: Q; tx: <T>(work: (q: Q) => Promise<T>) => Promise<T>; script: (sql: string) => Promise<void>; close: () => Promise<void> };

export async function openLocal(folder?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = await PGlite.create({ ...(folder ? { dataDir: folder } : {}), parsers: { 1082: (v: string) => v, 1700: Number } }); // days stay text, never a clock time
  await pg.exec("set time zone 'UTC'");
  return {
    q: async (sql, params = []) => (await pg.query(sql, params)).rows as any,
    tx: (work) => pg.transaction((t) => work(async (sql, params = []) => (await t.query(sql, params)).rows as any)) as any,
    script: async (sql) => { await pg.transaction(async (t) => { await t.exec(sql); }); },
    close: () => pg.close(),
  };
}

export async function openServer(url: string): Promise<Db> {
  const { default: pg } = await import('pg');
  pg.types.setTypeParser(20, Number); pg.types.setTypeParser(1700, Number); pg.types.setTypeParser(1082, (v) => v); // days stay text
  const pool = new pg.Pool({ connectionString: url, max: 10, options: '-c timezone=UTC' });
  const tx = async <T>(work: (q: Q) => Promise<T>) => {
    const c = await pool.connect();
    try {
      await c.query('begin');
      const out = await work(async (sql, params = []) => (await c.query(sql, params)).rows);
      await c.query('commit');
      return out;
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  };
  return {
    q: async (sql, params = []) => (await pool.query(sql, params)).rows,
    tx, script: (sql) => tx(async (q) => { await q(sql); }), close: () => pool.end(),
  };
}

/** Runs the numbered files in /database, each one time only. */
export async function setUp(db: Db, folder = fileURLToPath(new URL('../database', import.meta.url))) {
  await db.script('create table if not exists done_files (name text primary key, at timestamptz not null default now())');
  const done = new Set((await db.q('select name from done_files')).map((r) => r.name));
  for (const name of readdirSync(folder).filter((f) => /^\d{3}_.*\.sql$/.test(f)).sort()) {
    if (done.has(name)) continue;
    await db.script(readFileSync(join(folder, name), 'utf8') + `\n;insert into done_files (name) values ('${name}');`);
  }
}
