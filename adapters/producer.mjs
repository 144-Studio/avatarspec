// AvatarProducer: a minimal Avatar Spec 0.1 producer (STREAM.md §2–§6.1, §6.3).
// Adapters call `claim()`; this class resolves the per-agent expression, applies the coalescing and
// renewal rules of STREAM.md §5, numbers frames (§4), and serves the SSE binding (§6.1) and the
// polling snapshot (§6.3). Prototype quality: in-memory, single process, no auth (the route is
// loopback-only in the demo server). Apache-2.0.

import { randomBytes } from 'node:crypto';

export const DEFAULT_TTL = { listening: 30, thinking: 120, working: 120, speaking: 120, 'needs-you': 86400 };
export const SCHEMA = 'https://avatarspec.org/schema/0.1';
const PREFIX = 'org.avatarspec.';
/** The public profile (STREAM.md §8): these members of an expression and no others. */
export const PUBLIC_MEMBERS = ['state', 'attention', 'cause', 'mood', 'event', 'since', 'ttl', 'source'];

/** UUIDv7 (RFC 9562): 48-bit ms timestamp, version 7, 74 random bits. */
export function uuidv7(now = Date.now()) {
  const b = randomBytes(16);
  b.writeUIntBE(now, 0, 6);
  b[6] = (b[6] & 0x0f) | 0x70;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const sameExpression = (a, b) =>
  !!a && !!b && a.state === b.state && (a.attention ?? null) === (b.attention ?? null) && (a.cause ?? null) === (b.cause ?? null);

export class AvatarProducer {
  /**
   * @param {object} [opts]
   * @param {string} [opts.producer]   URI naming this producer (informative, STREAM.md §8)
   * @param {number} [opts.coalesceMs] at most one state.changed per agent per window (§5), default 250
   * @param {number} [opts.heartbeatMs] heartbeat frame when idle (§5), default 25000
   * @param {() => number} [opts.now]  clock, for tests
   * @param {boolean} [opts.publicProfile] send only the public profile (§8), default false (loopback demo)
   */
  constructor(opts = {}) {
    this.producerUri = opts.producer ?? 'urn:avatarspec:prototype';
    this.coalesceMs = opts.coalesceMs ?? 250;
    this.heartbeatMs = opts.heartbeatMs ?? 25000;
    this.now = opts.now ?? (() => Date.now());
    this.publicProfile = opts.publicProfile ?? false;
    this.seq = 0;
    this.agents = new Map(); // id -> { name, package, expression, mood, lastEmitAt, pending, timer, renewedAt }
    this.subs = new Set();
    this.vocabulary = { states: {}, moods: {}, events: {} };
    this.lastFrameAt = this.now();
    this.hb = null;
  }

  iso(ms = this.now()) { return new Date(ms).toISOString(); }

  addAgent(id, { name, package: pkg, expression } = {}) {
    if (this.agents.has(id)) return;
    const rec = { name, package: pkg, expression: null, mood: null, lastEmitAt: 0, pending: null, timer: null, renewedAt: 0 };
    this.agents.set(id, rec);
    const now = this.now();
    rec.expression = expression ?? { state: 'idle', since: this.iso(now), source: 'runtime', mood: null, event: null };
    this.emit('agent.added', id, { package: pkg, expression: this.profile(rec.expression) });
  }

  removeAgent(id) {
    if (!this.agents.delete(id)) return;
    this.emit('agent.removed', id, {});
  }

  /** A state claim from an adapter. Same state again renews (no frame); a change is coalesced per §5. */
  claim(id, claim) {
    const rec = this.agents.get(id) ?? (this.addAgent(id), this.agents.get(id));
    const now = this.now();
    const ttl = claim.ttl ?? DEFAULT_TTL[claim.state];
    const expr = {
      state: claim.state,
      ...(claim.attention ? { attention: claim.attention } : {}),
      ...(claim.cause ? { cause: claim.cause } : {}),
      ...(claim.detail ? { detail: cleanText(claim.detail, 50) } : {}),
      mood: null, // flush() fills it in: the mood can change while this claim waits
      event: null,
      since: claim.since ?? this.iso(now),
      ...(ttl != null ? { ttl } : {}),
      source: claim.source ?? 'runtime',
    };
    if (sameExpression(rec.expression, expr) && !rec.pending) {
      rec.renewedAt = now; // §5: a renewal produces no state.changed
      return false;
    }
    rec.pending = expr;
    const wait = rec.lastEmitAt + this.coalesceMs - now;
    if (wait <= 0) this.flush(id);
    else if (!rec.timer) rec.timer = setTimeout(() => { rec.timer = null; this.flush(id); }, wait);
    return true;
  }

  flush(id) {
    const rec = this.agents.get(id);
    if (!rec || !rec.pending) return;
    const expr = { ...rec.pending, mood: rec.mood?.mood ?? null };
    rec.pending = null;
    if (sameExpression(rec.expression, expr)) { rec.renewedAt = this.now(); return; }
    rec.expression = expr;
    rec.lastEmitAt = this.now();
    this.emit('state.changed', id, this.profile(expr));
  }

  setMood(id, { mood, reason, ttl = 600 }) {
    const rec = this.agents.get(id) ?? (this.addAgent(id), this.agents.get(id));
    const since = this.iso();
    reason = reason == null ? reason : cleanText(reason, 140); // SPEC.md §3.5: cleaned and cut like detail
    rec.mood = { mood, reason, ttl, since, source: 'agent' };
    if (rec.expression) rec.expression = { ...rec.expression, mood };
    this.emit('mood.set', id, this.publicProfile ? { mood, ttl, since, source: 'agent' } : { mood, reason, ttl, since, source: 'agent' });
  }

  clearMood(id) {
    const rec = this.agents.get(id);
    if (!rec?.mood) return;
    const mood = rec.mood.mood;
    rec.mood = null;
    if (rec.expression) rec.expression = { ...rec.expression, mood: null };
    this.emit('mood.cleared', id, { mood });
  }

  fire(id, event, target) {
    if (!this.agents.has(id)) this.addAgent(id);
    target = target == null ? target : cleanText(target, 64); // an agent id, never free text
    this.emit('event', id, { event, ...(target ? { target } : {}), since: this.iso() });
  }

  profile(expr) {
    if (this.publicProfile) return Object.fromEntries(PUBLIC_MEMBERS.filter((k) => Object.hasOwn(expr, k)).map((k) => [k, expr[k]]));
    const { unread, ...rest } = expr; // one person's (SPEC.md §4.1); every subscriber here gets the same frames
    return rest;
  }

  snapshotFrame() {
    const now = this.now();
    return {
      type: `${PREFIX}snapshot`,
      seq: this.seq,
      time: this.iso(now),
      id: uuidv7(now),
      producer: this.producerUri,
      schema: SCHEMA,
      data: {
        seq: this.seq,
        schema: SCHEMA,
        agents: [...this.agents].map(([agent, r]) => ({
          agent,
          ...(r.name ? { name: r.name } : {}),
          expression: this.profile(r.expression),
          ...(r.package ? { package: r.package } : {}),
        })),
        vocabulary: this.vocabulary,
      },
    };
  }

  emit(type, agent, data) {
    const now = this.now();
    const frame = {
      type: `${PREFIX}${type}`,
      ...(agent != null ? { agent } : {}),
      seq: ++this.seq,
      time: this.iso(now),
      id: uuidv7(now),
      producer: this.producerUri,
      data,
    };
    this.lastFrameAt = now;
    for (const fn of this.subs) fn(frame);
    return frame;
  }

  heartbeat() {
    const agents = [...this.agents].filter(([, r]) => r.expression && DEFAULT_TTL[r.expression.state]).map(([id]) => id);
    return this.emit('heartbeat', undefined, { agents });
  }

  subscribe(fn) { this.subs.add(fn); return () => this.subs.delete(fn); }

  /** Node http handler for the SSE binding (STREAM.md §6.1). */
  sse(req, res) {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const write = (frame) => res.write(`event: ${frame.type}\nid: ${frame.seq}\ndata: ${JSON.stringify(frame)}\n\n`);
    res.write('retry: 2000\n\n');
    write(this.snapshotFrame()); // §4: snapshot first on every connection
    const unsub = this.subscribe(write);
    const keepAlive = setInterval(() => { if (this.now() - this.lastFrameAt > 14000) res.write(': keep-alive\n\n'); }, 5000);
    this.startHeartbeat();
    req.on('close', () => { unsub(); clearInterval(keepAlive); if (this.subs.size === 0) this.stopHeartbeat(); });
  }

  startHeartbeat() {
    if (this.hb) return;
    this.hb = setInterval(() => { if (this.now() - this.lastFrameAt >= this.heartbeatMs) this.heartbeat(); }, 1000);
  }

  stopHeartbeat() { if (this.hb) { clearInterval(this.hb); this.hb = null; } }

  close() {
    this.stopHeartbeat();
    for (const r of this.agents.values()) if (r.timer) { clearTimeout(r.timer); r.timer = null; }
  }
}

/** SPEC.md §3.4 hygiene for `detail` and `reason`: strip control and bidi characters, cut by code points. */
export function cleanText(s, max) {
  const cleaned = String(s).replace(/[\u0000-\u001f\u007f-\u009f؜‎‏‪-‮⁦-⁩﻿]/g, '');
  return [...cleaned].slice(0, max).join('');
}
