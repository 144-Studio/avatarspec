// Who may start a session, and what the day has cost. Money is taken at its worst case before a session opens, and what
// was not used goes back when it ends. A session that never reports back keeps its whole worst case.
//
// This one lives in memory, for one process: tests and the local demo. The deployed service runs many processes and uses
// store.mjs, which keeps the same rules in Postgres. test/store.test.mjs holds both to them.

export class MemoryLedger {
  #days = new Map();
  #open = new Map();
  #shutUntil = 0;
  #shutFor = 'provider';
  #ids = 0;

  constructor(limits, { now = Date.now } = {}) {
    this.limits = limits;
    this.now = now;
    this.on = true; // the off switch
  }

  #day() {
    const key = new Date(this.now()).toISOString().slice(0, 10);
    if (!this.#days.has(key)) {
      for (const old of this.#days.keys()) if (this.#days.size > 1) this.#days.delete(old); // yesterday stays, for sessions over midnight
      this.#days.set(key, { spent: 0, visits: new Map() });
    }
    return this.#days.get(key);
  }

  /** Why no session can run now, or null. */
  async closed() {
    if (!this.on) return 'off';
    return this.now() < this.#shutUntil ? this.#shutFor : null;
  }

  /** @returns {Promise<{ ok: true, id: string } | { ok: false, reason: string }>} */
  async reserve({ id = `r${++this.#ids}`, mode, visitor, cost }) {
    const no = (reason) => ({ ok: false, reason }), { limits } = this, now = this.now();
    if (!Number.isSafeInteger(cost) || cost <= 0) throw new Error('a session needs a worst-case cost');
    const closed = await this.closed();
    if (closed) return no(closed);
    const day = this.#day(), key = `${mode} ${visitor}`, visits = day.visits.get(key) ?? 0;
    for (const [id, r] of this.#open) if (r.until <= now) this.#open.delete(id); // it died without a word: its money stays spent
    if ([...this.#open.values()].filter((r) => r.visitor === visitor && r.mode === mode).length >= limits.together[mode]) return no('already');
    if (visits >= limits.perVisitor[mode]) return no('visitor');
    if ([...this.#open.values()].filter((r) => r.mode === mode).length >= limits.atOnce[mode]) return no('busy');
    const free = Math.ceil((((now % 86_400_000) + 1) / 86_400_000) * limits.portions) / limits.portions; // what was not used earlier carries on
    if (day.spent + cost > limits.day * free) return no('budget');
    day.spent += cost;
    day.visits.set(key, visits + 1);
    this.#open.set(id, { mode, visitor, cost, day, until: now + limits.sessionMs[mode] + 60_000 });
    return { ok: true, id };
  }

  /** The session is over. More than was reserved is counted too, so that the day still adds up. */
  async settle(id, cost) {
    const r = this.#open.get(id);
    if (!r) return;
    this.#open.delete(id);
    const real = Number.isFinite(cost) && cost >= 0 ? Math.ceil(cost) : r.cost; // unknown: assume the worst
    r.day.spent += real - r.cost;
  }

  /** A provider ran out of money or refused us: nobody else needs to find that out by trying. The longest one counts, with its reason: 'provider', or 'resting' when the day's budget is spent. */
  async shut(ms = this.limits.closedMs, why = 'provider') { const until = this.now() + ms; if (until > this.#shutUntil) { this.#shutUntil = until; this.#shutFor = why; } }

  get spent() { return this.#day().spent; }
  get open() { return this.#open.size; }
}
