// The world host: the one authority on where every body is (SCENE.md §2). It runs on a fixed step, so the same
// minds and the same seed always make the same performance. Minds never move a body; they send an `intent`, and
// this file accepts or refuses it, then walks, turns and looks on its own. No renderer and no DOM.

import { angleDelta, clamp, damp } from './math.js';

export const STEP = 1 / 60;
export const WALK = { speed: 0.95, accelerate: 2.2, brake: 1.7, turn: 3.4, radius: 0.33, talk: 1.25 };

const CORE_VERBS = ['look-at', 'go-to', 'follow', 'gesture', 'say', 'use', 'give', 'stop'];
const GESTURES = { wave: 1.6, nod: 0.9, shrug: 1.4, point: 1.8, cheer: 1.8 };
const HEARING = 6; // metres
const LONGEST = 400; // characters in one thing said

/**
 * place: { id, front (optional: the yaw toward the audience), bounds: { x0, x1, z0, z1 }, obstacles: [{ x, z, r } | { x0, x1, z0, z1 }], spots: { name: { x, z, yaw, label } },
 *          objects: { id: { x, z, label, slots: [{ x, z, yaw }], make(world) } } }. `make` gives the object's behaviour:
 *          { use(body, intent) -> true or why not, step(dt), release(body), state() }.
 * voice(agent, text) gives how something sounds: { audio, ms, cues }, or null for words without a voice.
 */
export function createWorld(place, { onEvent = () => {}, voice = () => null } = {}) {
  const bodies = new Map();
  let time = 0;
  let serial = 0;
  const emit = (type, agent, data) => onEvent({ at: Math.round(time * 1000), type, ...(agent ? { agent } : {}), data });
  const objects = new Map();

  // ---------- where a body may stand ----------

  const cell = 0.2;
  const cols = Math.ceil((place.bounds.x1 - place.bounds.x0) / cell) + 1;
  const rows = Math.ceil((place.bounds.z1 - place.bounds.z0) / cell) + 1;
  const gap = (x, z) => { // distance to the nearest solid thing
    let d = Infinity;
    for (const o of place.obstacles) {
      if (o.r !== undefined) d = Math.min(d, Math.hypot(x - o.x, z - o.z) - o.r);
      else d = Math.min(d, Math.hypot(Math.max(o.x0 - x, 0, x - o.x1), Math.max(o.z0 - z, 0, z - o.z1)));
    }
    return d;
  };
  const inside = (x, z) => x >= place.bounds.x0 && x <= place.bounds.x1 && z >= place.bounds.z0 && z <= place.bounds.z1;
  const free = (x, z, r = WALK.radius) => inside(x, z) && gap(x, z) >= r;
  const grid = new Uint8Array(cols * rows);
  for (let j = 0; j < rows; j += 1) for (let i = 0; i < cols; i += 1) grid[j * cols + i] = free(place.bounds.x0 + i * cell, place.bounds.z0 + j * cell) ? 1 : 0;

  const clear = (a, b) => { // can a body walk straight from a to b?
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.08);
    for (let i = 1; i < n; i += 1) if (gap(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n) < WALK.radius * 0.96) return false;
    return true;
  };

  /** A* over the grid, then pulled tight. Returns the corners to walk through, or null. */
  function route(from, to) {
    if (!free(to.x, to.z, WALK.radius * 0.9)) return null;
    if (clear(from, to)) return [to];
    const near = (p) => {
      const ci = Math.round((p.x - place.bounds.x0) / cell);
      const cj = Math.round((p.z - place.bounds.z0) / cell);
      for (let r = 0; r < 6; r += 1) for (let j = cj - r; j <= cj + r; j += 1) for (let i = ci - r; i <= ci + r; i += 1) {
        if (i >= 0 && j >= 0 && i < cols && j < rows && grid[j * cols + i]) return j * cols + i;
      }
      return -1;
    };
    const start = near(from);
    const goal = near(to);
    if (start < 0 || goal < 0) return null;
    const cost = new Float32Array(cols * rows).fill(Infinity);
    const back = new Int32Array(cols * rows).fill(-1);
    const guess = (n) => Math.hypot((n % cols) - (goal % cols), Math.floor(n / cols) - Math.floor(goal / cols));
    const open = [[guess(start), start]];
    cost[start] = 0;
    while (open.length) {
      let best = 0;
      for (let k = 1; k < open.length; k += 1) if (open[k][0] < open[best][0]) best = k;
      const [, n] = open.splice(best, 1)[0];
      if (n === goal) break;
      const ci = n % cols;
      const cj = Math.floor(n / cols);
      for (let dj = -1; dj <= 1; dj += 1) for (let di = -1; di <= 1; di += 1) {
        const i = ci + di;
        const j = cj + dj;
        if ((!di && !dj) || i < 0 || j < 0 || i >= cols || j >= rows) continue;
        const m = j * cols + i;
        if (!grid[m] || (di && dj && (!grid[cj * cols + i] || !grid[j * cols + ci]))) continue;
        const c = cost[n] + Math.hypot(di, dj);
        if (c < cost[m]) { cost[m] = c; back[m] = n; open.push([c + guess(m), m]); }
      }
    }
    if (back[goal] < 0) return null;
    const points = [to];
    for (let n = goal; n >= 0 && n !== start; n = back[n]) points.unshift({ x: place.bounds.x0 + (n % cols) * cell, z: place.bounds.z0 + Math.floor(n / cols) * cell });
    const out = [];
    let at = from;
    for (let i = 0; i < points.length;) {
      let far = i;
      for (let k = points.length - 1; k > i; k -= 1) if (clear(at, points[k])) { far = k; break; }
      out.push(points[far]);
      at = points[far];
      i = far + 1;
    }
    return out;
  }

  /** The way to face somebody standing toward `yaw`: with an audience, turned a little its way, as people on a stage do. */
  const open = (yaw) => (place.front === undefined ? yaw : yaw + clamp(angleDelta(yaw, place.front), -0.85, 0.85));

  // ---------- bodies ----------

  function addBody(id, { x, z, yaw = 0, name = id, speed = WALK.speed, form = 'body' }) {
    const body = {
      form, // 'body', or 'picture': flat, in a frame, and able to do no more than look and talk
      attend: null, // who has its attention right now; `look` is what it looks at the rest of the time
      speech: null, using: null,
      id, name, x, z, yaw, vx: 0, vz: 0, speed: 0, yawRate: 0, cruise: speed,
      path: null, goalYaw: null, look: null, face: 'far', turning: false, faceWait: 0, state: 'idle', gesture: null, wait: 0, stuck: 0,
      running: new Map(), // intent id -> { verb, ... }
      inbox: [], conversation: null, follow: null,
    };
    bodies.set(id, body);
    return body;
  }

  const point = (target) => { // resolves 'agent:nova', 'obj:lever', 'spot:bench' or { x, z }
    if (!target) return null;
    if (typeof target === 'object') return Number.isFinite(target.x) && Number.isFinite(target.z) ? target : null;
    if (typeof target !== 'string') return null;
    const [kind, id] = target.split(':');
    const own = (list) => (list && Object.hasOwn(list, id) ? list[id] : null); // never a built-in such as 'constructor'
    if (kind === 'agent') return bodies.get(id) || null;
    if (kind === 'obj') return objects.get(id) || null;
    if (kind === 'spot') return own(place.spots);
    return null;
  };

  // ---------- ACT: offer, intent, result, percept ----------

  const tell = (body, message) => body.inbox.push(message);
  function result(body, intent, status, reason) {
    const data = { id: intent.id, status, ...(reason ? { reason } : {}) };
    emit('act.result', body.id, data);
    tell(body, { type: 'act.result', data });
    if (status !== 'accepted' && status !== 'running') body.running.delete(intent.id);
  }

  /** What this body could do right now. Hosts send it when it changes; a mind picks from it. */
  function offers(id) {
    const body = bodies.get(id);
    const list = [];
    const add = (verb, target, label) => list.push({ id: `${verb}:${target || 'self'}`, verb, ...(target ? { target } : {}), label, ttl: 5 });
    const flat = body.form !== 'body';
    if (!flat) for (const [name, spot] of Object.entries(place.spots || {})) if (!spot.hidden) add('go-to', `spot:${name}`, `Walk to ${spot.label || name}`);
    for (const other of bodies.values()) {
      if (other === body) continue;
      if (!flat) add('go-to', `agent:${other.id}`, `Walk over to ${other.name}`);
      add('look-at', `agent:${other.id}`, `Look at ${other.name}`);
      if (Math.hypot(other.x - body.x, other.z - body.z) < HEARING) add('say', `agent:${other.id}`, `Say something to ${other.name}`);
    }
    for (const [name, object] of objects) {
      if (object.offer?.(body) === false) continue;
      if (object.slotOf(body)) add('use', `obj:${name}`, object.label || `Use ${name}`);
      else if (!flat && object.slots) add('go-to', `obj:${name}`, `Walk to ${object.name || name}`);
    }
    if (!flat) for (const name of Object.keys(GESTURES)) add('gesture', name, `Gesture: ${name}`);
    add('stop', null, 'Stop');
    return list;
  }

  function release(body, status, reason, verbs) {
    for (const intent of [...body.running.values()]) if (!verbs || verbs.includes(intent.verb)) result(body, intent, status, reason);
  }

  /** Speech ends here and nowhere else: finished, or cut off by somebody. */
  function hush(body, reason) {
    const { utterance, intent, listeners, text, words, from } = body.speech;
    body.speech = null;
    const heard = Math.round((time - from) * 1000);
    emit('voice.end', body.id, { utterance, reason, heard });
    setState(body.id, 'idle');
    const said = reason === 'completed' || !words.length ? text : words.filter((w) => w.t < heard).map((w) => w.word).join(' ');
    for (const other of listeners) {
      if (other.attend === body.id) other.attend = null;
      if (other.state === 'listening') setState(other.id, 'idle');
      percept(other.id, { kind: 'heard', agent: body.id, text: said, ...(reason === 'completed' ? {} : { cut: true }) });
    }
    result(body, intent, reason === 'completed' ? 'done' : 'cancelled', reason === 'completed' ? undefined : reason);
  }

  function say(body, intent) {
    const text = typeof intent.args?.text === 'string' ? intent.args.text.trim() : '';
    if (!text || text.length > LONGEST) return 'nothing-to-say';
    if (body.speech) return 'already-talking';
    const near = [...bodies.values()].filter((o) => o !== body && Math.hypot(o.x - body.x, o.z - body.z) < HEARING);
    const talking = near.filter((o) => o.speech);
    if (talking.length && !intent.args.interrupt) return 'someone-is-talking';
    for (const other of talking) hush(other, 'interrupted');
    const sound = voice(body.id, text);
    const utterance = `u${(serial += 1)}`;
    const words = sound?.cues.filter((c) => c.word) || [];
    body.speech = { utterance, intent, text, words, from: time, until: time + (sound?.ms ?? 500 + text.length * 62) / 1000, listeners: near };
    if (intent.target) body.look = intent.target;
    setState(body.id, 'speaking');
    emit('voice.start', body.id, { utterance, text, ...(sound?.audio ? { audio: sound.audio } : {}) });
    if (sound) emit('voice.cues', body.id, { utterance, cues: sound.cues });
    for (const other of near) { // a reflex, not a decision: people look up when somebody talks
      if (other.path?.length) continue;
      other.attend = body.id;
      setState(other.id, 'listening');
    }
    return true;
  }

  function halt(body) {
    body.path = null;
    body.follow = null;
    body.goalYaw = null;
  }

  /** A mind asks. The world answers with a result at once, and again when the action ends. */
  function intend(id, request) {
    const body = bodies.get(id);
    if (!body) throw new Error(`no body called ${id}`);
    const intent = { id: request.id || `i${(serial += 1)}`, ...request };
    emit('act.intent', id, { ...intent });
    const refuse = (reason) => { result(body, intent, 'refused', reason); return intent.id; };
    if (request.cancel) {
      const running = body.running.get(request.cancel);
      if (running?.verb === 'say') hush(body, 'interrupted');
      else if (running?.verb === 'gesture') { body.gesture = null; result(body, running, 'cancelled'); } // the feet go on
      else if (running) { halt(body); if (running.verb === 'use') body.using?.release(body); result(body, running, 'cancelled'); }
      return intent.id;
    }
    if (!CORE_VERBS.includes(intent.verb)) return refuse('unknown-verb');

    if (intent.verb === 'stop') {
      halt(body);
      body.gesture = null;
      if (body.speech) hush(body, 'interrupted');
      body.using?.release(body);
      release(body, 'cancelled', 'stopped');
      result(body, intent, 'done');
      return intent.id;
    }
    if (intent.verb === 'look-at') {
      if (intent.target && !point(intent.target)) return refuse('no-such-target');
      body.look = intent.target || null;
      body.attend = null;
      body.face = intent.args?.turn ?? 'far';
      body.turning = false;
      body.faceWait = 0.35; // the eyes and head go first
      result(body, intent, 'done');
      return intent.id;
    }
    if (intent.verb === 'say') {
      if (intent.target && !bodies.has(point(intent.target)?.id)) return refuse('no-such-target');
      const answer = say(body, intent);
      if (answer !== true) return refuse(answer);
      body.running.set(intent.id, intent);
      result(body, intent, 'running');
      return intent.id;
    }
    if (body.form !== 'body' && intent.verb !== 'use') return refuse('only-a-picture');
    if (intent.verb === 'gesture') {
      if (!Object.hasOwn(GESTURES, intent.target)) return refuse('unknown-gesture');
      release(body, 'cancelled', 'replaced', ['gesture']);
      const lasts = GESTURES[intent.target] + (Number.isFinite(intent.args?.hold) ? clamp(intent.args.hold, 0, 2) : 0); // hold: seconds longer than usual
      body.gesture = { name: intent.target, at: time, until: time + lasts, intent };
      body.running.set(intent.id, intent);
      emit('scene.gesture', id, { name: intent.target, ms: Math.round(lasts * 1000), ...(intent.args?.hand === 'left' ? { hand: 'left' } : {}), ...(typeof intent.args?.at === 'string' && point(intent.args.at) ? { at: intent.args.at } : {}) });
      result(body, intent, 'running');
      return intent.id;
    }
    if (intent.verb === 'go-to' || intent.verb === 'follow') {
      const target = point(intent.target);
      if (!target) return refuse('no-such-target');
      if (body.using) return refuse('hands-full');
      let goal = { x: target.x, z: target.z };
      let yaw = target.yaw;
      if (target.slots) {
        const slot = freeSlot(body, target);
        if (!slot) return refuse('no-room');
        goal = { x: slot.x, z: slot.z };
        yaw = slot.yaw;
      } else if (typeof intent.target === 'string' && !intent.target.startsWith('spot:')) {
        const stand = approach(body, target, intent.args?.distance || (target.reach ? target.reach * 0.8 : WALK.talk));
        if (!stand) return refuse('no-room');
        goal = stand;
        yaw = Math.atan2(target.x - goal.x, target.z - goal.z);
        if (bodies.has(target.id)) yaw = open(yaw);
      }
      const path = route(body, goal);
      if (!path) return refuse('no-way-there');
      halt(body);
      release(body, 'cancelled', 'replaced', ['go-to', 'follow']);
      body.path = path;
      body.goalYaw = yaw ?? null;
      body.follow = intent.verb === 'follow' ? intent.target : null;
      body.cruise = intent.args?.speed ? clamp(intent.args.speed, 0.4, 1.3) : body.cruise;
      body.wait = 0.28; // the eyes and head go first
      body.look = intent.args?.look ?? (typeof intent.target === 'string' ? intent.target : null);
      body.face = false; // it ends facing the way it was asked to
      body.running.set(intent.id, intent);
      result(body, intent, 'running');
      return intent.id;
    }
    if (intent.verb === 'use') {
      const object = point(intent.target);
      if (!object?.use) return refuse('nothing-to-use');
      if (!object.slotOf(body)) return refuse('too-far');
      if (body.path?.length) return refuse('still-walking');
      const answer = object.use(body, intent);
      if (answer !== true) return refuse(answer || 'not-now');
      body.running.set(intent.id, intent);
      result(body, intent, 'running');
      return intent.id;
    }
    return refuse('not-supported-here');
  }

  /** A free place to stand at `distance` from `target`: near the body's own side, and beside rather than in front or behind for the audience. */
  function approach(body, target, distance) {
    const from = Math.atan2(body.x - target.x, body.z - target.z);
    const cost = (a) => Math.abs(angleDelta(from, a)) + (place.front === undefined || !bodies.has(target.id) ? 0 : Math.abs(Math.cos(a - place.front)) * 1.6);
    const ways = Array.from({ length: 24 }, (_, k) => from + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 12)).sort((a, b) => cost(a) - cost(b));
    for (const a of ways) {
      const p = { x: target.x + Math.sin(a) * distance, z: target.z + Math.cos(a) * distance };
      if (!free(p.x, p.z)) continue;
      let taken = false;
      for (const other of bodies.values()) {
        if (other === body || other === target) continue;
        const end = other.path?.length ? other.path[other.path.length - 1] : other;
        if (Math.hypot(end.x - p.x, end.z - p.z) < WALK.radius * 2 + 0.12) taken = true;
      }
      if (!taken) return p;
    }
    return null;
  }

  const slotOf = (object, body) => object.slots?.find((s) => Math.hypot(s.x - body.x, s.z - body.z) < 0.25) || null;
  const freeSlot = (body, object) => object.slots
    .filter((s) => [...bodies.values()].every((o) => { const end = o.path?.length ? o.path[o.path.length - 1] : o; return o === body || Math.hypot(end.x - s.x, end.z - s.z) > WALK.radius * 2; }))
    .sort((a, b) => Math.hypot(a.x - body.x, a.z - body.z) - Math.hypot(b.x - body.x, b.z - body.z))[0];

  // ---------- movement ----------

  /** The direction and speed to use now: the way there, bent around anyone in the way. */
  function steer(body, want, speed) {
    const others = [...bodies.values()].filter((o) => o !== body && Math.hypot(o.x - body.x, o.z - body.z) < 2.6);
    if (!others.length) return { yaw: want, speed };
    let best = null;
    for (const s of [1, 0.6, 0.25]) {
      for (let k = -6; k <= 6; k += 1) {
        const yaw = want + k * 0.2;
        const vx = Math.sin(yaw) * speed * s;
        const vz = Math.cos(yaw) * speed * s;
        let soonest = 3;
        for (const o of others) {
          const rx = o.x - body.x;
          const rz = o.z - body.z;
          const ux = vx - o.vx;
          const uz = vz - o.vz;
          const r = WALK.radius * 2 + 0.14;
          const a = ux * ux + uz * uz;
          const b = rx * ux + rz * uz;
          const c = rx * rx + rz * rz - r * r;
          if (c <= 0) { if (b > 0) soonest = 0; continue; } // already close: only moving apart is fine
          const disc = b * b - a * c;
          if (a < 1e-6 || b <= 0 || disc <= 0) continue;
          soonest = Math.min(soonest, (b - Math.sqrt(disc)) / a);
        }
        const ahead = { x: body.x + Math.sin(yaw) * 0.45, z: body.z + Math.cos(yaw) * 0.45 };
        const wall = gap(ahead.x, ahead.z) < WALK.radius * 0.9 ? 2 : 0;
        // Everyone prefers to pass on the same side, so two people never dance.
        const score = Math.abs(k) * 0.16 + (k > 0 ? 0.05 : 0) + (1 - s) * 0.9 + (3 - soonest) * (soonest < 1.6 ? 1.5 : 0.35) + wall;
        if (!best || score < best.score) best = { score, yaw, speed: speed * s, soonest };
      }
    }
    return best.soonest < 0.25 ? { yaw: best.yaw, speed: 0 } : best;
  }

  /** A long look brings the body round too, until the neck is comfortable. Asked with `args.turn`: true, false, only when far, or 'square': right round to them, audience or not. */
  function faceLook(body, dt) {
    if (body.form !== 'body' || !body.face || !body.look || body.path?.length || body.follow || body.speed > 0.02) { body.turning = false; return; }
    if (body.faceWait > 0) { body.faceWait -= dt; return; }
    const target = point(body.look);
    if (!target || target === body) return;
    const toward = Math.atan2(target.x - body.x, target.z - body.z);
    const off = angleDelta(body.yaw, toward);
    const goal = place.front === undefined || body.face === 'square' ? toward - Math.sign(off) * 0.3 : open(toward);
    const left = Math.abs(angleDelta(body.yaw, goal));
    if (!body.turning && left > 0.2 && (body.face !== 'far' || Math.abs(off) > 1.05)) body.turning = true;
    if (!body.turning) return;
    body.goalYaw = goal;
    if (left < 0.06) body.turning = false;
  }

  function move(body, dt) {
    faceLook(body, dt);
    let wantSpeed = 0;
    let wantYaw = body.goalYaw;
    if (body.follow && !body.path?.length) {
      const target = point(body.follow);
      if (target && Math.hypot(target.x - body.x, target.z - body.z) > WALK.talk + 0.6) {
        const stand = approach(body, target, WALK.talk);
        body.path = stand && route(body, stand);
      }
    }
    if (body.wait > 0) body.wait -= dt;
    else if (body.path?.length) {
      let next = body.path[0];
      while (body.path.length > 1 && Math.hypot(next.x - body.x, next.z - body.z) < 0.35) { body.path.shift(); next = body.path[0]; }
      let left = Math.hypot(next.x - body.x, next.z - body.z);
      const near = left;
      for (let i = 1; i < body.path.length; i += 1) left += Math.hypot(body.path[i].x - body.path[i - 1].x, body.path[i].z - body.path[i - 1].z);
      const straight = Math.atan2(next.x - body.x, next.z - body.z);
      const full = Math.min(body.cruise, Math.sqrt(2 * WALK.brake * Math.max(left - 0.02, 0)));
      const go = left > 0.5 ? steer(body, straight, full) : { yaw: straight, speed: full };
      const off = Math.abs(angleDelta(body.yaw, go.yaw));
      wantYaw = near > 0.06 ? go.yaw : body.yaw;
      wantSpeed = go.speed * clamp(1.25 - off / 1.1, 0, 1); // turn first, then walk
      body.stuck = body.speed < 0.05 && off < 0.5 ? body.stuck + dt : 0;
      const last = body.path.length === 1;
      if (last && (left < 0.035 || (left < 0.12 && body.speed < 0.06))) {
        body.path = null;
        wantSpeed = 0;
        for (const intent of [...body.running.values()]) if (intent.verb === 'go-to') intent.arrived = true;
      } else if (body.stuck > 4) {
        halt(body);
        body.stuck = 0;
        release(body, 'failed', 'blocked', ['go-to', 'follow']);
      }
    }

    // Speed and turning both ease; a body never starts or stops dead.
    const rate = wantSpeed > body.speed ? WALK.accelerate : WALK.brake * 1.6;
    body.speed += clamp(wantSpeed - body.speed, -rate * dt, rate * dt);
    if (wantYaw === null || wantYaw === undefined) body.yawRate += (0 - body.yawRate) * damp(12, dt);
    else {
      const off = angleDelta(body.yaw, wantYaw);
      const want = clamp(off * 5, -WALK.turn, WALK.turn);
      body.yawRate += clamp((want - body.yawRate) * damp(14, dt), -18 * dt, 18 * dt);
    }
    body.yaw = angleDelta(0, body.yaw + body.yawRate * dt);
    body.vx = Math.sin(body.yaw) * body.speed;
    body.vz = Math.cos(body.yaw) * body.speed;
    body.x += body.vx * dt;
    body.z += body.vz * dt;

    for (const intent of [...body.running.values()]) {
      if (intent.verb !== 'go-to' || !intent.arrived) continue;
      const turned = body.goalYaw === null || Math.abs(angleDelta(body.yaw, body.goalYaw)) < 0.06;
      if (turned && body.speed < 0.02) result(body, intent, 'done');
    }
  }

  /** The last word: two bodies never share space, whatever steering did. */
  function separate() {
    const list = [...bodies.values()];
    for (let i = 0; i < list.length; i += 1) for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i];
      const b = list[j];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dz) || 1e-4;
      const over = WALK.radius * 2 - d;
      if (over <= 0) continue;
      const share = a.speed > b.speed ? 1 : a.speed < b.speed ? 0 : 0.5; // whoever is walking gives way
      a.x -= (dx / d) * over * share;
      a.z -= (dz / d) * over * share;
      b.x += (dx / d) * over * (1 - share);
      b.z += (dz / d) * over * (1 - share);
    }
  }

  function step() {
    time += STEP;
    for (const body of bodies.values()) move(body, STEP);
    separate();
    for (const object of objects.values()) object.step?.(STEP);
    for (const body of bodies.values()) {
      if (body.speech && time >= body.speech.until) hush(body, 'completed');
      if (body.gesture && time >= body.gesture.until) {
        const { intent } = body.gesture;
        body.gesture = null;
        result(body, intent, 'done');
      }
    }
  }

  function setState(id, state) {
    const body = bodies.get(id);
    if (!body || body.state === state) return;
    body.state = state;
    emit('state.changed', id, { state });
  }

  /** Tells a mind something it could notice. Speech from a person is always marked as untrusted text. */
  function percept(id, data) {
    const body = bodies.get(id);
    if (!body) return;
    const message = { type: 'act.percept', data: { source: 'engine', ...data } };
    emit('act.percept', id, message.data);
    tell(body, message);
  }

  /** Something happened to a thing, and everybody there notices. */
  function happens(object, name) {
    emit('scene.event', null, { object, name });
    for (const id of bodies.keys()) percept(id, { kind: 'event', object, name });
  }

  const api = {
    happens,
    place, bodies, objects, addBody, intend, offers, percept, setState, step, route, free, gap, emit,
    finish: (body, intent, status = 'done', reason) => result(body, intent, status, reason),
    take: (id) => bodies.get(id).inbox.splice(0),
    get time() { return time; },
  };
  for (const [id, { make, ...plain }] of Object.entries(place.objects || {})) {
    const object = { ...plain, id, slotOf: (body) => slotOf(object, body) };
    objects.set(id, Object.assign(object, make?.(api, object)));
  }
  return api;
}
