// The ledger that many servers share, in Postgres. Every rule is in store.sql: here each operation is one call.
//   DATABASE_URL=... node live/store.mjs setup     makes the tables. The service starts switched off
//   DATABASE_URL=... node live/store.mjs on|off    the off switch: new sessions stop at once, running ones in about two seconds. `on` also ends a rest
//   DATABASE_URL=... node live/store.mjs days      money and refusals, day by day
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export const SQL = readFileSync(new URL('./store.sql', import.meta.url), 'utf8');

export class PostgresLedger {
  /** @param {string} [schema] only tests use another */
  constructor(limits, pool, schema = 'live') {
    if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error('not a schema name');
    Object.assign(this, { limits, pool, schema });
    pool.on('error', () => {}); // a connection that died while idle: the next call opens another
  }

  async #call(name, ...values) {
    const { rows } = await this.pool.query(`select ${this.schema}.${name}(${values.map((_, i) => `$${i + 1}`)}) as it`, values);
    return rows[0].it;
  }

  closed() { return this.#call('closed'); }

  async reserve({ id = randomUUID(), mode, visitor, cost }) {
    if (!Number.isSafeInteger(cost) || cost <= 0) throw new Error('a session needs a worst-case cost');
    const l = this.limits, reason = await this.#call('reserve', id, mode, visitor, cost, l.day, l.portions, l.together[mode], l.perVisitor[mode], l.atOnce[mode], l.sessionMs[mode]);
    return reason ? { ok: false, reason } : { ok: true, id };
  }

  async settle(id, cost) { await this.#call('settle', id, Number.isFinite(cost) && cost >= 0 ? Math.ceil(cost) : null); }

  async shut(ms = this.limits.closedMs, why = 'provider') { await this.#call('shut', ms, why); }

  async refused(counts) { await this.#call('refused', JSON.stringify(counts)); }
}

/** The store's address, read. An address that can't be read is never repeated: it has the password in it. */
export function address(text) {
  try { return new URL(text); } catch { throw new Error('DATABASE_URL can’t be read as an address. A password with # / ? or % in it must be written as a URL writes it'); }
}

/** A few connections, and no waiting: a store that doesn't answer in time counts as gone. */
export const pool = (connectionString, limits, more = {}) => new pg.Pool({ connectionString, max: 4, connectionTimeoutMillis: limits.storeMs, query_timeout: limits.storeMs, idleTimeoutMillis: 5000, ...more });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const what = process.argv[2];
  if (!process.env.DATABASE_URL || !['setup', 'on', 'off', 'days'].includes(what)) { console.error('DATABASE_URL=... node live/store.mjs setup|on|off|days'); process.exit(1); }
  try { address(process.env.DATABASE_URL); } catch (e) { console.error(e.message); process.exit(1); }
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10_000 });
  await db.connect();
  try {
    if (what === 'setup') await db.query(SQL);
    if (what === 'on') await db.query('update live.service set is_on = true, shut_until = default');
    if (what === 'off') await db.query('update live.service set is_on = false');
    console.log((await db.query('select is_on, shut_until from live.service')).rows[0].is_on ? 'The service is on.' : 'The service is off.');
    if (what === 'days') console.table((await db.query('select to_char(day, \'YYYY-MM-DD\') as day, round(spent / 1e6, 3) as dollars, refused::text from live.days order by day desc limit 31')).rows);
  } finally { await db.end(); }
}
