// A real Postgres of our own for the tests, in .temp, reached by a socket file and gone afterwards. Needs its programs:
//   POSTGRES_BIN=/path/to/postgresql/bin
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { PostgresLedger, SQL, pool } from '../store.mjs';

const TEMP = process.env.POSTGRES_TEMP ?? join(dirname(fileURLToPath(import.meta.url)), '../../.temp');
const BIN = [process.env.POSTGRES_BIN, '/opt/homebrew/opt/postgresql@16/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/17/bin'].find((d) => d && existsSync(join(d, 'initdb')));

export async function postgres() {
  if (!BIN) throw new Error('these tests need Postgres: set POSTGRES_BIN to its bin folder');
  mkdirSync(TEMP, { recursive: true });
  const home = mkdtempSync(join(TEMP, 'pg-')), data = join(home, 'data');
  const made = spawnSync(join(BIN, 'initdb'), ['-D', data, '-U', 'test', '-A', 'trust', '--no-sync', '-E', 'UTF8', '--locale=C'], { encoding: 'utf8' });
  if (made.status) throw new Error(made.stderr);
  const server = spawn(join(BIN, 'postgres'), ['-D', data, '-k', home, '-c', 'listen_addresses=', '-c', 'fsync=off', '-c', 'max_connections=200', '-c', 'deadlock_timeout=200ms'], { stdio: 'ignore', env: { ...process.env, LC_ALL: 'C' } }); // on a Mac it won't start without a locale
  const at = { host: home, user: 'test', database: 'postgres' }, pools = [];
  const db = new pg.Pool({ ...at, max: 4 });
  db.on('error', () => {});
  for (let i = 0; ; i++) { try { await db.query('select 1'); break; } catch (e) { if (i > 100) { server.kill('SIGINT'); rmSync(home, { recursive: true, force: true }); throw e; } await new Promise((ok) => { setTimeout(ok, 50); }); } }
  let n = 0;
  return {
    db, server,
    /** An empty store with its own clock when `now` is given. Each call of `another` is one more server on the same store. */
    async store(limits, { now = null, on = true } = {}) {
      const schema = `t${++n}`, sql = SQL.replaceAll('live.', `${schema}.`).replace('exists live;', `exists ${schema};`), q = (text, values) => db.query(text.replaceAll('live.', `${schema}.`), values);
      await db.query(sql);
      await db.query(sql); // it says it is safe to run again
      if (on) await q('update live.service set is_on = true');
      const set = async (ms) => { await q(`create or replace function live.clock() returns timestamptz language sql as $$ select to_timestamp(${ms / 1000}) $$`); };
      if (now !== null) await set(now);
      const another = (more = {}) => { const p = pool(undefined, limits, { ...at, ...more }); pools.push(p); return new PostgresLedger(limits, p, schema); };
      return { ledger: another(), another, q, set, spent: async () => Number((await q('select coalesce(sum(spent), 0) as n from live.days')).rows[0].n), open: async () => Number((await q('select count(*) as n from live.sessions')).rows[0].n) };
    },
    async stop() {
      await Promise.all([db, ...pools].map((p) => p.end().catch(() => {})));
      await new Promise((ok) => { server.once('exit', ok); server.kill('SIGINT'); });
      rmSync(home, { recursive: true, force: true });
    },
  };
}
