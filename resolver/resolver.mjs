// Avatar Spec reference resolver, version 0.1.0.
// Turns raw claims about an agent into one expression (SPEC.md §3–§5).
// Zero dependencies. Plain ES module. Runs in Node 18+, browsers, Deno, Bun and workers.
// The behaviour is normative; vectors.json holds the test vectors and test.mjs runs them.

export const STATES = ['idle', 'listening', 'thinking', 'working', 'speaking', 'needs-you', 'error', 'offline'];
export const MOODS = ['glad', 'curious', 'sheepish'];
export const EVENTS = ['celebrate', 'greet'];

// Highest precedence first. A mood sits between `listening` and `idle`: it shows only while the
// resolved state is `idle` (SPEC.md §3.2, §3.5).
export const PRECEDENCE = ['offline', 'error', 'needs-you', 'speaking', 'working', 'thinking', 'listening', 'idle'];

// Default time to live in seconds; null means no expiry (SPEC.md §3.1).
export const DEFAULT_TTL = {
  idle: null, listening: 30, thinking: 120, working: 120, speaking: 120, 'needs-you': 86400, error: null, offline: null,
};
export const MOOD_TTL = { default: 600, max: 3600 };
export const EVENT_TTL = 3;
export const DETAIL_MAX = 50;
export const REASON_MAX = 140;

export const ATTENTION = ['input', 'approval', 'auth', 'select', 'alert'];
export const CAUSE = {
  error: ['failed', 'refused', 'timed-out', 'cancelled', 'stuck'],
  offline: ['paused', 'unavailable', 'limit', 'disconnected'],
};
export const SOURCES = ['runtime', 'agent', 'operator'];

const EXT_RE = /^([a-z][a-z0-9-]*|[a-z0-9-]+(\.[a-z0-9-]+)+):[a-z][a-z0-9-]*$/;
const CORE = { state: STATES, mood: MOODS, event: EVENTS };
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// A JavaScript Date holds at most ±8.64e15 ms around the epoch; a `since` outside that is refused, never thrown on.
const MAX_DATE_MS = 8.64e15;
// A `since` further ahead of `now` than this is a clock fault or a forgery, not skew; the claim is dropped.
const FUTURE_SKEW_MS = 5000;
// Removed from `detail` and `reason`: C0 and C1 controls, DEL, the bidi controls (ALM, LRM, RLM, LRE–RLO, LRI–PDI) and the BOM.
const STRIP_RE = /[\u0000-\u001F\u007F-\u009F؜‎‏‪-‮⁦-⁩﻿]/g;

/** Epoch ms for a number or a date string; NaN when it is missing, unparseable, not finite or outside the Date range. */
function toMs(t) {
  let ms;
  if (typeof t === 'number') ms = t;
  else if (typeof t === 'string') ms = Date.parse(t);
  else return NaN;
  return Number.isFinite(ms) && Math.abs(ms) <= MAX_DATE_MS ? ms : NaN;
}

function iso(ms) {
  return new Date(ms).toISOString();
}

/** A value for a warning: text is quoted, anything else is named by its type. */
function shown(value) {
  return typeof value === 'string' ? JSON.stringify(value) : `(${value === null ? 'null' : typeof value})`;
}

/** Free text for display: control and bidi characters removed, then cut to `max` code points (not UTF-16 units). */
function cleanText(s, max) {
  return Array.from(s.replace(STRIP_RE, '')).slice(0, max).join('');
}

/**
 * The claim's `ttl` in seconds, or `fallback` when it is absent. A `ttl` that is present but not a finite,
 * non-negative number (a string, NaN, Infinity, a negative) also takes the fallback, with a warning.
 */
function ttlOf(raw, fallback, kind, warnings) {
  const t = raw.ttl;
  if (t === undefined || t === null) return fallback;
  if (typeof t === 'number' && Number.isFinite(t) && t >= 0) return Math.max(0, t); // Math.max turns -0 into 0
  warnings.push(`invalid ttl on ${kind} ${shown(raw.value)}; the default applies`);
  return fallback;
}

/**
 * Map a value to its core fallback.
 * Returns { render, core } or null when the value is invalid (an extension without a declared fallback).
 * - core values: render = core = value
 * - known extension values (the host can draw them): render = value, core = fallback
 * - unknown extension values: render = core = fallback
 */
function resolveValue(kind, value, claim, options) {
  if (typeof value !== 'string') return null;
  if (CORE[kind].includes(value)) return { render: value, core: value };
  if (!EXT_RE.test(value)) return null;
  const vocab = options.vocabulary && options.vocabulary[kind + 's'];
  let fallback = vocab && Object.prototype.hasOwnProperty.call(vocab, value) ? vocab[value] : undefined;
  if (fallback === undefined && Object.prototype.hasOwnProperty.call(claim, 'fallback')) fallback = claim.fallback;
  if (fallback === undefined) return null;
  if (fallback === null) {
    if (kind === 'state') return null; // a state must fall back to a state
    return { render: null, core: null }; // a mood or event that falls back to nothing
  }
  if (!CORE[kind].includes(fallback)) return null;
  const known = options.known && options.known[kind + 's'];
  const render = Array.isArray(known) && known.includes(value) ? value : fallback;
  return { render, core: fallback };
}

/**
 * resolve(claims, options) → { expression, sessions, suppressedMood, warnings }
 *
 * claims: [{ kind: 'state'|'mood'|'event', value, since, ttl?, source?, session?, attention?, cause?, detail?, reason?, fallback? }]
 * options.now: ISO string or epoch ms (default Date.now())
 * options.vocabulary: { states: {ext: fallback}, moods: {...}, events: {...} } — fallbacks the producer declared
 * options.known: { states: [...], moods: [...], events: [...] } — extension values the host's package can render
 */
export function resolve(claims, options = {}) {
  const warnings = [];
  const now = Number.isNaN(toMs(options.now)) ? Date.now() : toMs(options.now);
  const stateClaims = [];
  const moodClaims = [];
  const eventClaims = [];

  for (const raw of Array.isArray(claims) ? claims : []) {
    if (!raw || typeof raw !== 'object') { warnings.push('ignored: claim is not an object'); continue; }
    const kind = raw.kind;
    if (typeof kind !== 'string' || !own(CORE, kind)) { warnings.push(`ignored: unknown claim kind ${shown(kind)}`); continue; }
    const since = toMs(raw.since);
    if (Number.isNaN(since)) { warnings.push(`ignored: ${kind} ${shown(raw.value)} has no valid since`); continue; }
    if (since > now + FUTURE_SKEW_MS) { warnings.push(`ignored: ${kind} ${shown(raw.value)} has a since in the future`); continue; }
    const mapped = resolveValue(kind, raw.value, raw, options);
    if (mapped === null) { warnings.push(`ignored: ${kind} ${shown(raw.value)} has no declared core fallback`); continue; }
    if (mapped.core === null) continue; // extension mood/event that falls back to nothing: silently dropped
    const source = SOURCES.includes(raw.source) ? raw.source : 'runtime';

    if (kind === 'state') {
      if (raw.session !== null && typeof raw.session === 'object') { warnings.push(`ignored: state ${shown(raw.value)} has an invalid session`); continue; }
      const ttl = ttlOf(raw, DEFAULT_TTL[mapped.core], kind, warnings);
      if (ttl !== null && since + ttl * 1000 <= now) continue; // lapsed → falls to idle by absence
      const claim = { kind, render: mapped.render, core: mapped.core, since, ttl, source, session: raw.session === undefined ? null : String(raw.session) };
      if (mapped.core === 'needs-you') claim.attention = ATTENTION.includes(raw.attention) ? raw.attention : (raw.attention !== undefined ? 'alert' : undefined);
      if (mapped.core === 'error' || mapped.core === 'offline') {
        if (raw.cause !== undefined && CAUSE[mapped.core].includes(raw.cause)) claim.cause = raw.cause;
      }
      if (typeof raw.detail === 'string') {
        const detail = cleanText(raw.detail, DETAIL_MAX);
        if (detail.length > 0) claim.detail = detail;
      }
      stateClaims.push(claim);
    } else if (kind === 'mood') {
      const reason = typeof raw.reason === 'string' ? cleanText(raw.reason, REASON_MAX) : '';
      if (reason.trim().length === 0) { warnings.push(`ignored: mood ${raw.value} has no reason`); continue; }
      const ttl = Math.min(ttlOf(raw, MOOD_TTL.default, kind, warnings), MOOD_TTL.max);
      if (since + ttl * 1000 <= now) continue;
      moodClaims.push({ render: mapped.render, core: mapped.core, since, ttl, source, reason });
    } else if (kind === 'event') {
      const end = since + EVENT_TTL * 1000;
      if (since > now) continue; // not yet
      if (end > now) {
        eventClaims.push({ render: mapped.render, core: mapped.core, since, source });
      } else if (mapped.core === 'celebrate' && end + MOOD_TTL.default * 1000 > now) {
        // A finished celebrate resolves into the mood glad for the default mood TTL (SPEC.md §3.5).
        moodClaims.push({ render: 'glad', core: 'glad', since: end, ttl: MOOD_TTL.default, source, reason: 'celebrate', implicit: true });
      }
    }
  }

  // Per-session resolution (SPEC.md §3.6).
  const bySession = new Map();
  for (const c of stateClaims) {
    const key = c.session === null ? '' : c.session;
    if (!bySession.has(key)) bySession.set(key, []);
    bySession.get(key).push(c);
  }
  const winners = new Map();
  for (const [key, list] of bySession) winners.set(key, pickState(list));

  // Agent level: highest precedence across sessions, ties by latest since.
  const sessionWinners = [...winners.values()];
  const winner = sessionWinners.length ? pickState(sessionWinners) : null;

  const counts = new Map();
  for (const w of sessionWinners) counts.set(w.render, (counts.get(w.render) || 0) + 1);
  const sessions = Object.fromEntries(counts);

  const expression = winner
    ? { state: winner.render, since: iso(winner.since), source: winner.source }
    : { state: 'idle', since: iso(now), source: 'runtime' };
  if (winner) {
    if (winner.attention !== undefined) expression.attention = winner.attention;
    if (winner.cause !== undefined) expression.cause = winner.cause;
    if (winner.detail !== undefined) expression.detail = winner.detail;
    if (winner.ttl !== null && winner.ttl !== undefined) expression.ttl = winner.ttl;
    if (winner.session !== null && bySession.size > 0 && [...bySession.keys()].some((k) => k !== '')) expression.session = winner.session;
  }
  if (sessionWinners.length) expression.sessions = sessions;

  // Mood: latest live mood; shown only while idle.
  let suppressedMood = null;
  moodClaims.sort((a, b) => b.since - a.since || (a.implicit === b.implicit ? 0 : a.implicit ? 1 : -1));
  const mood = moodClaims[0] || null;
  if (mood && expression.state === 'idle') {
    expression.mood = mood.render;
    expression.reason = mood.reason;
    expression.ttl = mood.ttl;
    expression.source = mood.source;
    expression.since = iso(mood.since);
  } else {
    expression.mood = null;
    if (mood) suppressedMood = { mood: mood.render, reason: mood.reason, since: iso(mood.since), ttl: mood.ttl };
  }

  // Event: latest live one-shot.
  eventClaims.sort((a, b) => b.since - a.since);
  expression.event = eventClaims.length ? eventClaims[0].render : null;

  // Accumulated in a Map and emitted with Object.fromEntries so that a session id such as "__proto__" becomes
  // an own property of the result instead of setting its prototype (and silently vanishing from the output).
  const perSession = new Map();
  for (const [key, w] of winners) {
    const e = { state: w.render, since: iso(w.since), source: w.source };
    if (w.attention !== undefined) e.attention = w.attention;
    if (w.cause !== undefined) e.cause = w.cause;
    if (w.detail !== undefined) e.detail = w.detail;
    if (w.ttl !== null && w.ttl !== undefined) e.ttl = w.ttl;
    perSession.set(key, e);
  }

  return { expression, sessions: Object.fromEntries(perSession), suppressedMood, warnings };
}

function pickState(list) {
  let best = null;
  for (const c of list) {
    if (best === null) { best = c; continue; }
    const pc = PRECEDENCE.indexOf(c.core);
    const pb = PRECEDENCE.indexOf(best.core);
    if (pc < pb || (pc === pb && c.since > best.since)) best = c;
  }
  return best;
}

/** Glyph hint for a needs-you attention kind (SPEC.md §3.4). */
export function glyphFor(attention) {
  return attention === 'input' || attention === 'select' ? '?' : '!';
}
