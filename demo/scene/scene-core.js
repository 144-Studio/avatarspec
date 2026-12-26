// Avatar Spec scene demo: the pure parts of the player (no DOM), shared by the page, the recorder and the tests.
// Everything here is a function of a recording and a replay time, so scrubbing backwards gives the same picture
// as playing forwards. SCENE.md section numbers are cited where a rule comes from.

export const PREFIX = 'org.avatarspec.';
export const RENDER_DELAY = 0.1; // seconds behind the latest pose (SCENE §3)
export const MAX_EXTRAPOLATION = 0.25; // never extrapolate further (SCENE §3)
export const DEADLINE_MAX = 3; // a proposal's deadline is at most 3 s after its time (SCENE §6.2 step 1)
export const ANCHOR_LIMIT = 5; // a body that is not anchored 5 s after acceptance runs where it stands (step 3)
export const T0_LEAD = 0.3; // t0 is at least 300 ms after `started` (step 4)
export const RUN_THRESHOLD = 2.5; // m/s, when the package declares none (SCENE §4)
export const CONVERSATION_DISTANCE = 1.3; // metres (SCENE §7)
export const MAX_POSE_HZ = 20; // per agent (SCENE §3, §8)
export const STATE_COALESCE = 0.25; // seconds between state.changed per agent (STREAM §5)

// Compass points clockwise from east, on a floor seen from above-front: +x is east, +z (toward the viewer) is south.
export const COMPASS = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'];
const ANGLE = Object.fromEntries(COMPASS.map((d, i) => [d, i * 45]));

const short = (type) => (typeof type === 'string' && type.startsWith(PREFIX) ? type.slice(PREFIX.length) : type);

// ---------------------------------------------------------------------------------------------------------
// Parsing and validation. A recording is untrusted input: every frame is checked against the STREAM and SCENE
// shapes before anything uses it, and the whole recording is bounded in bytes, frames and duration.

export const MAX_RECORDING_BYTES = 2 * 1024 * 1024;
export const MAX_FRAMES = 20000;
export const MAX_DURATION = 600; // seconds
export const MAX_ROSTER = 64; // agents on the roster at once, snapshot and agent.added alike
const MAX_ID = 64;
const MAX_COORD = 1000; // metres
const PATH_STATES = ['needsPath', 'waiting', 'moving', 'arrived'];
const CONV_STATES = ['invited', 'walkingOver', 'participating'];
const ANCHOR_MODES = ['facing', 'adjacent', 'transform'];

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v, max = MAX_ID) => typeof v === 'string' && v.length > 0 && v.length <= max;
const optStr = (v, max = MAX_ID) => v === undefined || v === null || isStr(v, max);
const isTime = (v) => typeof v === 'string' && v.length <= 40 && Number.isFinite(Date.parse(v));
const isNum = (v, max = MAX_COORD) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max;
const isVec3 = (v) => Array.isArray(v) && v.length === 3 && v.every((n) => isNum(n));
const isCompass = (v) => COMPASS.includes(v);

const DATA_RULES = {
  snapshot: (d) => Array.isArray(d.agents) && d.agents.length <= 64 && d.agents.every((a) => isObj(a) && isStr(a.agent)
    && optStr(a.name, 100) && isObj(a.expression) && isStr(a.expression.state)
    && (a.package === undefined || (isObj(a.package) && isStr(a.package.id, 200) && optStr(a.package.url, 200) && optStr(a.package.level, 4)))),
  'state.changed': (d) => isStr(d.state) && ['attention', 'cause', 'mood', 'event', 'source'].every((k) => optStr(d[k])) && (d.since === undefined || isTime(d.since)) && (d.ttl === undefined || isNum(d.ttl, 1e7)),
  'mood.set': (d) => isStr(d.mood),
  'mood.cleared': (d) => isStr(d.mood),
  event: (d) => isStr(d.event) && optStr(d.target),
  'agent.added': (d) => (d.package === undefined || (isObj(d.package) && isStr(d.package.id, 200) && optStr(d.package.url, 200) && optStr(d.package.level, 4)))
    && (d.expression === undefined || (isObj(d.expression) && isStr(d.expression.state))) && optStr(d.name, 100),
  'agent.removed': () => true,
  heartbeat: (d) => d.agents === undefined || (Array.isArray(d.agents) && d.agents.length <= 64 && d.agents.every((a) => isStr(a))),
  'scene.pose': (d) => isVec3(d.position) && (d.velocity === undefined || isVec3(d.velocity)) && optStr(d.space)
    && (d.heading === undefined || isCompass(d.heading)) && (d.facing === undefined || isCompass(d.facing))
    && (d.gaze === undefined || d.gaze === null || (isObj(d.gaze) && (isStr(d.gaze.target, 80) || isCompass(d.gaze.direction))))
    && (d.path === undefined || d.path === null || (isObj(d.path) && PATH_STATES.includes(d.path.state)))
    && (d.conversation === undefined || d.conversation === null || (isObj(d.conversation) && isStr(d.conversation.id) && CONV_STATES.includes(d.conversation.status)))
    && optStr(d.posture),
  'scene.path': (d) => Array.isArray(d.waypoints) && d.waypoints.length >= 1 && d.waypoints.length <= 64 && d.waypoints.every(isVec3)
    && isNum(d.speed, 20) && d.speed > 0 && optStr(d.space) && (d.arriveBy === undefined || isTime(d.arriveBy)),
  'interaction.proposed': (d) => isStr(d.id) && isStr(d.verb) && isStr(d.from) && isStr(d.to) && d.from !== d.to && isTime(d.deadline)
    && (d.anchor === undefined || (isObj(d.anchor) && ANCHOR_MODES.includes(d.anchor.mode))) && (d.payload === undefined || isObj(d.payload)),
  'interaction.accepted': (d) => isStr(d.id) && (d.readyAt === undefined || isTime(d.readyAt)),
  'interaction.declined': (d) => isStr(d.id) && optStr(d.reason),
  'interaction.anchored': (d) => isStr(d.id),
  'interaction.started': (d) => isStr(d.id) && isTime(d.t0) && isNum(d.duration, 30) && d.duration > 0
    && (d.roles === undefined || (isObj(d.roles) && Object.keys(d.roles).length <= 4 && Object.values(d.roles).every((r) => isStr(r, 80)))),
  'interaction.ended': (d) => isStr(d.id),
  'interaction.aborted': (d) => isStr(d.id) && optStr(d.reason),
};

/** Why a frame is not a valid STREAM/SCENE frame, or null. Unknown types under the prefix are valid and ignored. */
export function frameProblem(f) {
  if (!isObj(f)) return 'not an object';
  if (!isStr(f.type, 100) || !f.type.startsWith(PREFIX)) return 'type';
  if (!Number.isInteger(f.seq) || f.seq < 0) return 'seq';
  if (!isTime(f.time)) return 'time';
  if (!isStr(f.id)) return 'id';
  if (!optStr(f.agent)) return 'agent';
  if (!optStr(f.producer, 200) || !optStr(f.schema, 200)) return 'producer or schema';
  if (f.ttl !== undefined && !(isNum(f.ttl, 1e7) && f.ttl >= 0)) return 'ttl';
  if (!isObj(f.data)) return 'data';
  const rule = DATA_RULES[short(f.type)];
  if (rule && !rule(f.data)) return `data for ${short(f.type)}`;
  return null;
}

/**
 * Parses an NDJSON recording into frames ordered by seq, each with `t`: seconds since the first frame's time.
 * Invalid frames are dropped and listed in `dropped`; a caller refuses a recording with any (the lint then also
 * fails on the seq gap). Throws on a recording over the byte, frame or duration caps, or one whose time runs
 * backwards.
 */
export function parseRecording(text) {
  const src = String(text);
  if (src.length > MAX_RECORDING_BYTES) throw new Error('recording over 2 MB');
  const frames = [];
  const dropped = [];
  const lines = src.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (frames.length + dropped.length >= MAX_FRAMES) throw new Error(`recording over ${MAX_FRAMES} frames`);
    let f;
    try { f = JSON.parse(line); } catch { dropped.push(`line ${i + 1}: not JSON`); continue; }
    const problem = frameProblem(f);
    if (problem) { dropped.push(`line ${i + 1}: ${problem}`); continue; }
    frames.push({ ...f, ms: Date.parse(f.time) });
  }
  frames.sort((a, b) => a.seq - b.seq);
  for (let i = 1; i < frames.length; i++) if (frames[i].ms < frames[i - 1].ms) throw new Error(`seq ${frames[i].seq}: time goes backwards`);
  const base = frames.length ? frames[0].ms : 0;
  for (const f of frames) f.t = (f.ms - base) / 1000;
  const duration = frames.length ? frames[frames.length - 1].t : 0;
  if (duration > MAX_DURATION) throw new Error(`recording longer than ${MAX_DURATION} s`);
  return { frames, base, duration, dropped };
}

/** Seconds on the replay clock for an RFC 3339 time in the recording. */
export const at = (rec, time) => (Date.parse(time) - rec.base) / 1000;

// ---------------------------------------------------------------------------------------------------------
// Geometry

export const dist = (a, b) => Math.hypot(b[0] - a[0], b[2] - a[2]);
const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

export const EASE_DISTANCE = 0.15; // metres of ease at each end of a walk

/**
 * A trapezoidal speed profile over a walk of length L: linear distance s (at constant speed) to the distance d
 * actually covered, and the speed factor d'(s). Speed ramps up over the first `a` metres and down over the last
 * `a`, and the middle runs at L / (L - a) so the walk ends at s = L, on time.
 */
export function easeAlong(s, L, a = EASE_DISTANCE) {
  if (!(L > 0)) return { d: 0, rate: 0 };
  const e = Math.min(a, L / 2);
  const peak = L / (L - e);
  if (s <= 0) return { d: 0, rate: 0 };
  if (s >= L) return { d: L, rate: 0 };
  if (s < e) return { d: (peak * s * s) / (2 * e), rate: (peak * s) / e };
  if (s > L - e) { const r = L - s; return { d: L - (peak * r * r) / (2 * e), rate: (peak * r) / e }; }
  return { d: peak * (s - e / 2), rate: peak };
}

/** Where a body is `s` seconds after a path started, moving along its waypoints at `speed`. */
export function alongPath(waypoints, speed, s) {
  let left = Math.max(0, s) * speed;
  for (let i = 1; i < waypoints.length; i++) {
    const a = waypoints[i - 1];
    const b = waypoints[i];
    const d = dist(a, b);
    if (left <= d) {
      const k = d === 0 ? 1 : left / d;
      return { position: lerp3(a, b, k), velocity: d === 0 ? [0, 0, 0] : [(b[0] - a[0]) / d * speed, 0, (b[2] - a[2]) / d * speed], arrived: false };
    }
    left -= d;
  }
  return { position: waypoints[waypoints.length - 1].slice(), velocity: [0, 0, 0], arrived: true };
}

export function pathLength(waypoints) {
  let total = 0;
  for (let i = 1; i < waypoints.length; i++) total += dist(waypoints[i - 1], waypoints[i]);
  return total;
}

/** The compass point a vector points to (8 sectors of 45°). */
export function compassOf(vx, vz) {
  const deg = (Math.atan2(vz, vx) * 180) / Math.PI;
  return COMPASS[((Math.round(deg / 45) % 8) + 8) % 8];
}

const angularGap = (a, b) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/**
 * The facing for a velocity, with hysteresis: keep `prev` while the velocity angle stays within the sector plus
 * `slack` degrees, keep `prev` at rest (SCENE §3). `directions` is 8 or 4; with 4, facings are cardinal only.
 */
export function facingFromVelocity(vx, vz, prev, { directions = 8, slack = 12, minSpeed = 0.05 } = {}) {
  if (Math.hypot(vx, vz) < minSpeed) return prev ?? 's';
  const deg = ((Math.atan2(vz, vx) * 180) / Math.PI + 360) % 360;
  const step = directions === 4 ? 90 : 45;
  if (prev && ANGLE[prev] % step === 0 && angularGap(deg, ANGLE[prev]) <= step / 2 + slack) return prev;
  const i = Math.round(deg / step) % (360 / step);
  return COMPASS[(i * step) / 45];
}

/**
 * A facing for a package with fewer directions (SPEC §7.6, SCENE §3). A diagonal goes to whichever of its two
 * neighbouring cardinals comes first in the package's `order`. 2 directions keep e or w; 1 keeps the first.
 */
export function facingFor(facing, { directions = 8, order = ['s', 'w', 'e', 'n'] } = {}) {
  if (directions >= 8 || !facing) return facing ?? order[0];
  if (directions === 1) return order[0];
  if (directions === 2) {
    const a = ANGLE[facing];
    if (a === 90 || a === 270) return order[0]; // straight toward or away from the viewer: the package's first row
    return a < 90 || a > 270 ? 'e' : 'w';
  }
  if (ANGLE[facing] % 90 === 0) return facing;
  const i = COMPASS.indexOf(facing);
  const pair = [COMPASS[(i + 7) % 8], COMPASS[(i + 1) % 8]];
  const ranked = pair.map((d) => ({ d, r: order.indexOf(d) === -1 ? 99 : order.indexOf(d) })).sort((x, y) => x.r - y.r);
  return ranked[0].d;
}

// ---------------------------------------------------------------------------------------------------------
// Bodies: position and facing as a function of replay time

/**
 * Builds per-agent motion tracks from pose and path frames, and a facing track sampled at `hz` so hysteresis
 * stays a function of time. Returns { agents: Map<agent, track> }.
 */
export function buildTracks(rec, { hz = 20, roster = rosterIds(rec) } = {}) {
  const agents = new Map();
  const track = (id) => {
    if (!roster.has(id)) return null; // only agents on the roster get a track (bounds the work to 64 bodies)
    if (!agents.has(id)) agents.set(id, { id, motion: [], facing: [], gazeEvents: [], convEvents: [] });
    return agents.get(id);
  };
  for (const f of rec.frames) {
    const type = short(f.type);
    if (type === 'scene.pose') {
      const d = f.data;
      if (!Array.isArray(d.position)) continue;
      const tr = track(f.agent);
      if (!tr) continue;
      tr.motion.push({ kind: 'pose', t: f.t, position: d.position, velocity: d.velocity ?? [0, 0, 0], facing: d.facing ?? null, heading: d.heading ?? null, ttl: f.ttl ?? null, pathState: d.path?.state ?? null });
      tr.gazeEvents.push({ t: f.t, gaze: d.gaze ?? null });
      tr.convEvents.push({ t: f.t, conversation: d.conversation ?? null });
    } else if (type === 'scene.path') {
      const d = f.data;
      if (!Array.isArray(d.waypoints) || d.waypoints.length < 1 || !(d.speed > 0)) continue;
      const tr = track(f.agent);
      if (!tr) continue;
      tr.motion.push({ kind: 'path', t: f.t, waypoints: d.waypoints, speed: d.speed, length: pathLength(d.waypoints) });
    }
  }
  for (const tr of agents.values()) {
    let prev = null;
    const end = rec.duration + 1;
    for (let i = 0; i <= end * hz; i++) {
      const t = i / hz;
      const m = motionAt(tr, t);
      if (m.explicitFacing) prev = m.explicitFacing;
      else prev = facingFromVelocity(m.velocity[0], m.velocity[2], prev);
      tr.facing.push(prev);
    }
    tr.hz = hz;
  }
  return { agents };
}

const lastAtOrBefore = (list, t) => {
  let lo = 0;
  let hi = list.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].t <= t) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return found;
};

/**
 * Where a body is drawn at replay time `t`: RENDER_DELAY behind, interpolating between poses, following a path
 * at its speed, extrapolating a pose's velocity for at most MAX_EXTRAPOLATION. A later path or pose supersedes
 * an earlier one (SCENE §4). `explicitFacing` is the pose's own `facing`, which wins over velocity (SCENE §3).
 */
export function motionAt(tr, t, { delay = RENDER_DELAY } = {}) {
  const list = tr.motion;
  if (!list.length) return { position: [0, 0, 0], velocity: [0, 0, 0], explicitFacing: null, moving: false, speed: 0 };
  const tr0 = t - delay;
  const i = lastAtOrBefore(list, tr0);
  if (i === -1) {
    const first = list[0];
    const position = first.kind === 'pose' ? first.position : first.waypoints[0];
    return { position: position.slice(), velocity: [0, 0, 0], explicitFacing: first.kind === 'pose' ? first.facing : null, moving: false, speed: 0 };
  }
  const e = list[i];
  if (e.kind === 'path') {
    // The walk eases in and out over its first and last EASE_DISTANCE metres; it still arrives exactly when the
    // path says, because the middle runs a little faster. Rendering only: the recording is untouched.
    const s = Math.min(e.length, Math.max(0, (tr0 - e.t) * e.speed));
    const { d, rate } = easeAlong(s, e.length);
    const p = alongPath(e.waypoints, 1, d);
    const arrived = s >= e.length;
    const v = arrived ? [0, 0, 0] : p.velocity.map((n) => n * e.speed * rate);
    return { position: p.position, velocity: v, explicitFacing: null, moving: !arrived, speed: arrived ? 0 : e.speed * rate, path: e, arrived };
  }
  const n = list[i + 1];
  // Interpolate only between poses that belong to one movement: a gap longer than the earlier pose's ttl means the
  // host went quiet with the body at rest, so it holds (and extrapolates at most 250 ms) instead of creeping.
  const gapLimit = typeof e.ttl === 'number' && e.ttl > 0 ? e.ttl : 1;
  if (n && n.kind === 'pose' && n.t > e.t && n.t - e.t <= gapLimit) {
    const k = (tr0 - e.t) / (n.t - e.t);
    const v = lerp3(e.velocity, n.velocity, k);
    const speed = Math.hypot(v[0], v[2]);
    return { position: lerp3(e.position, n.position, k), velocity: v, explicitFacing: speed < 0.05 ? (e.facing ?? null) : (n.facing ?? e.facing ?? null), moving: speed >= 0.05, speed };
  }
  const ahead = Math.min(Math.max(0, tr0 - e.t), MAX_EXTRAPOLATION);
  const v = e.velocity;
  const frozen = tr0 - e.t > MAX_EXTRAPOLATION;
  const speed = frozen ? 0 : Math.hypot(v[0], v[2]);
  return {
    position: [e.position[0] + v[0] * ahead, e.position[1] + v[1] * ahead, e.position[2] + v[2] * ahead],
    velocity: frozen ? [0, 0, 0] : v,
    explicitFacing: e.facing ?? null,
    moving: speed >= 0.05,
    speed,
    frozen,
  };
}

/** The sampled facing (with hysteresis) at replay time `t`. */
export function facingAt(tr, t) {
  if (!tr.facing.length) return 's';
  const i = Math.max(0, Math.min(tr.facing.length - 1, Math.floor(t * tr.hz)));
  return tr.facing[i];
}

export function gazeAt(tr, t) {
  const i = lastAtOrBefore(tr.gazeEvents, t);
  return i === -1 ? null : tr.gazeEvents[i].gaze;
}

export function conversationAt(tr, t) {
  const i = lastAtOrBefore(tr.convEvents, t);
  return i === -1 ? null : tr.convEvents[i].conversation;
}

/** The locomotion clip for a speed (SCENE §4, §5): run above the threshold, else walk; idle at rest. */
export function locomotionClip(speed, clips = {}, runThreshold = RUN_THRESHOLD) {
  if (speed < 0.05) return 'locomotion.idle';
  if (speed > runThreshold && clips['locomotion.run']) return 'locomotion.run';
  return 'locomotion.walk';
}

/**
 * The clip a body plays for its role (SCENE §5, §6.3): the role clip, else `interact.greet.<role>`, else null,
 * which means locomotion.idle plus the host's rendering of the semantic event `greet`.
 */
export function roleClip(clips, verb, role) {
  const has = (name) => clips && Object.prototype.hasOwnProperty.call(clips, name);
  if (has(`interact.${verb}.${role}`)) return `interact.${verb}.${role}`;
  const greetRole = { giver: 'initiator', receiver: 'responder' }[role] ?? role;
  if (has(`interact.greet.${greetRole}`)) return `interact.greet.${greetRole}`;
  return null;
}

/** Role names per verb (SCENE §6.1). Extension verbs take the greet pair. */
export const ROLES = {
  greet: ['initiator', 'responder'],
  handoff: ['giver', 'receiver'],
  'celebrate-with': ['initiator', 'responder'],
};
export const rolesFor = (verb) => ROLES[verb] ?? ROLES.greet;

// ---------------------------------------------------------------------------------------------------------
// The handshake (SCENE §6.2), observed

const TERMINAL = ['released', 'declined', 'timed-out', 'aborted', 'refused'];
export const isLive = (ix) => !TERMINAL.includes(ix.phase);

/** Clock-driven transitions for one interaction at replay time `now`. */
function advance(ix, now) {
  if (ix.phase === 'proposed' && now > ix.deadline) {
    ix.phase = 'timed-out';
    ix.beats.push({ t: ix.deadline, beat: 'timed-out', agent: ix.to });
    return;
  }
  if (!isLive(ix) || ix.phase === 'proposed') return;
  if (ix.acceptedAt !== null && ix.t0 === null) {
    for (const who of Object.keys(ix.anchored)) {
      if (!ix.anchored[who] && now >= ix.acceptedAt + ANCHOR_LIMIT) {
        ix.anchored[who] = 'where-it-stands';
        ix.beats.push({ t: ix.acceptedAt + ANCHOR_LIMIT, beat: 'anchor-timeout', agent: who });
      }
    }
    if (Object.values(ix.anchored).every(Boolean)) ix.phase = 'anchored';
  }
  if (ix.t0 !== null) {
    const end = Math.min(ix.t0 + ix.duration, ix.endedAt ?? Infinity);
    ix.phase = now < ix.t0 ? 'scheduled' : now < end ? 'playing' : 'released';
  }
}

function refuse(ix, f, why) {
  ix.phase = 'refused';
  ix.reason = why;
  ix.notes.push(`seq ${f.seq}: ${why}`);
  ix.beats.push({ t: f.t, beat: 'refused', agent: f.agent ?? null });
}

/**
 * Replays every interaction frame up to replay time `t` and returns one record per interaction id:
 * { id, verb, from, to, payload, phase, anchored: { [agent]: 'reported' | 'bodiless' | 'where-it-stands' | null },
 *   t0, duration, beats: [{ t, beat, agent? }], notes: [string] }.
 * Phases: proposed, accepted, anchored, scheduled, playing, released, declined, timed-out, aborted, refused.
 *
 * Strict by design (it is reference code): a message out of order, from the wrong party, or repeated refuses the
 * interaction, and nothing after a refusal moves it on. `started` is taken only from the initiator, only once, and
 * only when every participant is anchored (reported, timed out after 5 s, or bodiless).
 * `bodiless` names participants without a body (L0/L1): they skip the anchor step and count as anchored where they
 * stand (SCENE §6.3). Producer times (deadline, readyAt, t0) are read relative to their own frame's `time` (STREAM §4).
 */
export function interactionsAt(rec, t, { bodiless = new Set() } = {}) {
  const out = new Map();
  for (const f of rec.frames) {
    if (f.t > t) break;
    const type = short(f.type);
    if (!type.startsWith('interaction.')) continue;
    const step = type.slice('interaction.'.length);
    const d = f.data;
    let ix = out.get(d.id);
    if (ix) advance(ix, f.t);
    if (step === 'proposed') {
      if (ix) { if (isLive(ix)) refuse(ix, f, 'a second proposal for a live interaction'); continue; }
      if (f.agent !== d.from) continue; // a proposal is the initiator's to make; otherwise it never existed
      let deadline = f.t + (Date.parse(d.deadline) - f.ms) / 1000;
      const notes = [];
      if (!(deadline > f.t) || deadline - f.t > DEADLINE_MAX + 1e-9) { notes.push('deadline clamped to 3 s'); deadline = f.t + DEADLINE_MAX; }
      ix = {
        id: d.id, verb: d.verb, from: d.from, to: d.to, anchor: d.anchor ?? { mode: 'adjacent' }, payload: d.payload ?? null,
        proposedAt: f.t, deadline, phase: 'proposed', anchored: { [d.from]: null, [d.to]: null },
        acceptedAt: null, t0: null, duration: null, roles: null, endedAt: null, beats: [{ t: f.t, beat: 'proposed', agent: d.from }], notes,
      };
      out.set(d.id, ix);
      continue;
    }
    if (!ix || !isLive(ix)) continue; // nothing to refuse: unknown, or already over
    if (step === 'accepted' || step === 'declined') {
      if (ix.phase !== 'proposed') { refuse(ix, f, `${step} out of order`); continue; }
      if (f.agent !== ix.to) { refuse(ix, f, `${step} from someone other than the target`); continue; }
      if (step === 'declined') { ix.phase = 'declined'; ix.reason = d.reason ?? null; ix.beats.push({ t: f.t, beat: 'declined', agent: ix.to }); continue; }
      ix.phase = 'accepted';
      ix.acceptedAt = f.t;
      ix.readyAt = d.readyAt ? f.t + (Date.parse(d.readyAt) - f.ms) / 1000 : null;
      ix.beats.push({ t: f.t, beat: 'accepted', agent: ix.to });
      for (const who of [ix.from, ix.to]) {
        if (bodiless.has(who)) { ix.anchored[who] = 'bodiless'; ix.beats.push({ t: f.t, beat: 'skips-anchor', agent: who }); }
      }
      advance(ix, f.t);
    } else if (step === 'anchored') {
      const who = f.agent;
      if (ix.phase !== 'accepted' || !(who in ix.anchored)) { refuse(ix, f, 'anchored out of order'); continue; }
      if (ix.anchored[who] === 'bodiless') { ix.notes.push(`seq ${f.seq}: ${who} has no body to anchor; ignored`); continue; }
      if (ix.anchored[who]) { refuse(ix, f, `${who} anchored twice`); continue; }
      ix.anchored[who] = 'reported';
      ix.beats.push({ t: f.t, beat: 'anchored', agent: who });
      advance(ix, f.t);
    } else if (step === 'started') {
      if (f.agent !== ix.from) { refuse(ix, f, 'started by someone other than the initiator'); continue; }
      if (ix.phase !== 'anchored') { refuse(ix, f, ix.t0 !== null ? 'started twice' : 'started before both were anchored'); continue; }
      let t0 = f.t + (Date.parse(d.t0) - f.ms) / 1000;
      if (t0 - f.t < T0_LEAD - 1e-9) { ix.notes.push('t0 less than 300 ms ahead, moved'); t0 = f.t + T0_LEAD; }
      ix.t0 = t0;
      ix.duration = d.duration;
      ix.roles = d.roles ?? null;
      ix.startedAt = f.t;
      ix.beats.push({ t: f.t, beat: 'started', agent: ix.from });
      advance(ix, f.t);
    } else if (step === 'ended') {
      if (f.agent !== ix.from || ix.t0 === null || f.t < ix.t0) { refuse(ix, f, 'ended out of order'); continue; }
      ix.endedAt = f.t;
      ix.beats.push({ t: f.t, beat: 'ended', agent: ix.from });
      advance(ix, f.t);
    } else if (step === 'aborted') {
      ix.phase = 'aborted';
      ix.reason = d.reason ?? null;
      ix.abortedAt = f.t;
      ix.beats.push({ t: f.t, beat: 'aborted', agent: f.agent ?? null });
    }
  }
  for (const ix of out.values()) { advance(ix, t); ix.beats.sort((a, b) => a.t - b.t); }
  return out;
}

/** The body's part in its live interaction at `t`, or null: { ix, role, partner, playing, progress }. */
export function partOf(interactions, agent) {
  for (const ix of interactions.values()) {
    if (ix.from !== agent && ix.to !== agent) continue;
    if (!isLive(ix)) continue;
    const [first, second] = rolesFor(ix.verb);
    const role = ix.from === agent ? first : second;
    return { ix, role, partner: ix.from === agent ? ix.to : ix.from };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------
// Semantic state per agent

/** The expression record per agent at replay time `t`, from snapshot, agent.added and state.changed frames. */
export function expressionsAt(rec, t) {
  const out = new Map();
  for (const f of rec.frames) {
    if (f.t > t) break;
    const type = short(f.type);
    if (type === 'snapshot') {
      out.clear();
      for (const a of f.data.agents ?? []) out.set(a.agent, { expression: a.expression, t: f.t, ms: f.ms });
    } else if (type === 'state.changed') {
      out.set(f.agent, { expression: f.data, t: f.t, ms: f.ms });
    } else if (type === 'agent.added' && f.data.expression) {
      out.set(f.agent, { expression: f.data.expression, t: f.t, ms: f.ms });
    } else if (type === 'agent.removed') {
      out.delete(f.agent);
    }
  }
  return out;
}

/**
 * The same-origin path for a package URL in a recording, or null. Only the site's own sample packages are
 * accepted: https://avatarspec.org/packages/<name>/avatar.json maps to <prefix>packages/<name>/avatar.json.
 * Anything else (another host, another folder, another file) is never fetched.
 * The scene never fetches a snapshot's package.url itself (STREAM.md); it only takes the name from it.
 */
export function localPackagePath(url, prefix = '../../') {
  const m = /^https:\/\/avatarspec\.org\/packages\/([a-z0-9][a-z0-9-]{0,63})\/avatar\.json$/.exec(typeof url === 'string' ? url : '');
  return m ? `${prefix}packages/${m[1]}/avatar.json` : null;
}

/** Agents whose package (by the snapshot's declared level) has no body: L0 and L1 (SCENE §6.3). */
export function bodilessOf(rec) {
  return new Set(rosterOf(rec).filter((r) => !['L2', 'L3'].includes(r.package?.level)).map((r) => r.agent));
}

/** Every agent the stream ever names on its roster: the snapshot's, plus any agent.added. */
export function rosterIds(rec) {
  const ids = new Set(rosterOf(rec).map((r) => r.agent).slice(0, MAX_ROSTER));
  for (const f of rec.frames) {
    if (ids.size >= MAX_ROSTER) break; // the lint refuses a recording that goes past this; the cap holds regardless
    if (short(f.type) === 'agent.added' && f.agent) ids.add(f.agent);
  }
  return ids;
}

/** The roster from the snapshot: [{ agent, name, package }]. */
export function rosterOf(rec) {
  const snap = rec.frames.find((f) => short(f.type) === 'snapshot');
  return snap ? (snap.data.agents ?? []).map((a) => ({ agent: a.agent, name: a.name ?? a.agent, package: a.package ?? null })) : [];
}

/** Semantic one-shot events (`event` frames) that fired in (t - window, t]. */
export function eventsBetween(rec, from, to) {
  return rec.frames.filter((f) => f.t > from && f.t <= to && short(f.type) === 'event');
}

// ---------------------------------------------------------------------------------------------------------
// Describing frames for the event log (plain text, never markup)

export function describe(f, nameOf = (id) => id) {
  const type = short(f.type);
  const d = f.data;
  const who = f.agent ? nameOf(f.agent) : '';
  switch (type) {
    case 'snapshot': return `snapshot: ${(d.agents ?? []).length} agents`;
    case 'state.changed': return `${who} is ${d.state}${d.attention ? ` (${d.attention})` : ''}${d.mood ? `, ${d.mood}` : ''}`;
    case 'event': return `${who}: ${d.event}${d.target ? ` → ${nameOf(d.target)}` : ''}`;
    case 'heartbeat': return 'heartbeat';
    case 'scene.path': return `${who} walks ${pathLength(d.waypoints ?? []).toFixed(1)} m at ${d.speed} m/s`;
    case 'scene.pose': return `${who} at ${(d.position ?? []).filter((_, i) => i !== 1).map((n) => n.toFixed(1)).join(', ')} facing ${d.facing ?? '?'}${d.path?.state ? ` (${d.path.state})` : ''}`;
    case 'interaction.proposed': return `${nameOf(d.from)} → ${nameOf(d.to)}: ${d.verb} proposed`;
    case 'interaction.accepted': return `${who} accepts`;
    case 'interaction.declined': return `${who} declines${d.reason ? ` (${d.reason})` : ''}`;
    case 'interaction.anchored': return `${who} anchored`;
    case 'interaction.started': return `${who} starts the ${d.roles ? 'clips' : 'interaction'}, ${d.duration} s`;
    case 'interaction.ended': return `${who} releases`;
    case 'interaction.aborted': return `${who || 'host'} aborts${d.reason ? ` (${d.reason})` : ''}`;
    default: return type;
  }
}

// ---------------------------------------------------------------------------------------------------------
// Lint: the timing rules a recording must keep (used by the recorder and the tests)

export function lintRecording(rec) {
  const problems = [];
  const f0 = rec.frames;
  for (let i = 0; i < f0.length; i++) {
    const f = f0[i];
    if (f.seq !== f0[0].seq + i) problems.push(`seq ${f.seq}: not contiguous`);
    if (i && f.ms < f0[i - 1].ms) problems.push(`seq ${f.seq}: time goes backwards`);
    if (!f.type.startsWith(PREFIX)) problems.push(`seq ${f.seq}: type outside ${PREFIX}`);
    if (typeof f.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(f.id)) problems.push(`seq ${f.seq}: id is not a UUIDv7`);
    for (const k of Object.keys(f)) if (!['ms', 't'].includes(k) && (k.length > 20 || /[^a-z]/.test(k))) problems.push(`seq ${f.seq}: member name ${k}`);
    const type = short(f.type);
    if (type !== 'snapshot' && type !== 'heartbeat' && !f.agent) problems.push(`seq ${f.seq}: ${type} needs agent`);
  }
  if (short(f0[0]?.type) !== 'snapshot') problems.push('the first frame is not a snapshot');
  // Every per-agent frame names an agent on the roster at that point (snapshot, then agent.added / agent.removed).
  const onRoster = new Set();
  for (const f of f0) {
    const type = short(f.type);
    if (type === 'snapshot') { onRoster.clear(); for (const a of f.data.agents ?? []) onRoster.add(a.agent); continue; }
    if (type === 'agent.added') {
      onRoster.add(f.agent);
      if (onRoster.size > MAX_ROSTER) problems.push(`seq ${f.seq}: agent.added takes the roster past ${MAX_ROSTER}`);
      continue;
    }
    if (f.agent && !onRoster.has(f.agent)) problems.push(`seq ${f.seq}: ${type} for an agent not on the roster`);
    if (type === 'agent.removed') onRoster.delete(f.agent);
    if (type === 'interaction.proposed' && (!onRoster.has(f.data.from) || !onRoster.has(f.data.to))) problems.push(`seq ${f.seq}: proposal names an agent not on the roster`);
  }
  const lastPose = new Map();
  const lastState = new Map();
  let lastAny = 0;
  for (const f of f0) {
    const type = short(f.type);
    if (type === 'scene.pose') {
      const p = lastPose.get(f.agent);
      if (p !== undefined && f.t - p < 1 / MAX_POSE_HZ - 1e-6) problems.push(`seq ${f.seq}: pose faster than ${MAX_POSE_HZ} Hz for ${f.agent}`);
      lastPose.set(f.agent, f.t);
    }
    if (type === 'state.changed') {
      const p = lastState.get(f.agent);
      if (p !== undefined && f.t - p < STATE_COALESCE - 1e-6) problems.push(`seq ${f.seq}: state.changed within 250 ms for ${f.agent}`);
      lastState.set(f.agent, f.t);
    }
    if (f.t - lastAny > 30 + 1e-6) problems.push(`seq ${f.seq}: more than 30 s without a frame`);
    lastAny = f.t;
    if (type === 'interaction.proposed') {
      const dl = (Date.parse(f.data.deadline) - f.ms) / 1000;
      if (!(dl > 0 && dl <= DEADLINE_MAX)) problems.push(`seq ${f.seq}: deadline ${dl} s after time`);
    }
    if (type === 'interaction.started') {
      const lead = (Date.parse(f.data.t0) - f.ms) / 1000;
      if (lead < T0_LEAD - 1e-9) problems.push(`seq ${f.seq}: t0 only ${lead} s ahead`);
    }
  }
  return problems;
}
