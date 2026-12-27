// Performance files: record a world to NDJSON, and play one back. A recording holds what observers see (poses,
// gaze, states, gestures, ACT messages), never renderer data, so any stage can play it. No renderer and no DOM.
//
// The file and its voice frames are the shared draft in voice/performance.js; this adds what a world needs: bodies that
// move, things that turn, and who is flat and who is not.

import { FORMAT, Performance } from '../../../voice/performance.js';
import { angleDelta, clamp } from './math.js';

const COMPASS = ['s', 'se', 'e', 'ne', 'n', 'nw', 'w', 'sw']; // z points toward the viewer, so yaw 0 is south
export const compass = (yaw) => COMPASS[((Math.round(yaw / (Math.PI / 4)) % 8) + 8) % 8];
const round = (v, n = 3) => Number(v.toFixed(n));

/** Samples a world after each step and writes a pose only when it says something new (SCENE.md §3). */
export function createRecorder({ header = {}, interval = 0.1 } = {}) {
  const frames = [];
  const sent = new Map(); // agent -> { t, pose, latest }

  const things = new Map(); // object -> the last state written, as text
  const pose = (body) => {
    const look = body.attend ? `agent:${body.attend}` : body.look;
    return ({
    position: [round(body.x), 0, round(body.z)],
    velocity: [round(body.vx), 0, round(body.vz)],
    facing: compass(body.yaw),
    yaw: round(body.yaw),
    yawRate: round(body.yawRate, 2),
    gaze: look ? { target: typeof look === 'string' ? look : 'point' } : null,
    });
  };
  const push = (t, agent, data) => frames.push({ at: Math.round(t * 1000), type: 'scene.pose', agent, data });

  function sample(world) {
    for (const [id, object] of world.objects) {
      const state = object.state?.();
      if (!state) continue;
      const text = JSON.stringify(state);
      const was = things.get(id);
      if (was?.text === text) { was.until = world.time; continue; }
      if (was && world.time - was.at < interval / 2 - 1e-6) continue;
      if (was && was.until - was.at > interval) frames.push({ at: Math.round(was.until * 1000), type: 'scene.object', data: { object: id, ...JSON.parse(was.text) } }); // it was still until here
      frames.push({ at: Math.round(world.time * 1000), type: 'scene.object', data: { object: id, ...state } });
      things.set(id, { text, at: world.time, until: world.time });
    }
    for (const body of world.bodies.values()) {
      const now = pose(body);
      const was = sent.get(body.id);
      if (!was) { push(world.time, body.id, now); sent.set(body.id, { t: world.time, pose: now, latest: now, latestT: world.time }); continue; }
      const p = was.pose;
      const moved = Math.hypot(now.position[0] - p.position[0], now.position[2] - p.position[2]) > 0.01
        || Math.abs(angleDelta(p.yaw, now.yaw)) > 0.0175;
      const looked = JSON.stringify(now.gaze) !== JSON.stringify(p.gaze);
      const stopped = Math.hypot(p.velocity[0], p.velocity[2]) + Math.abs(p.yawRate) > 0.02 && Math.hypot(body.vx, body.vz) + Math.abs(body.yawRate) < 0.004;
      if (looked || stopped || (moved && world.time - was.t >= interval - 1e-6)) {
        // After a rest, first say where the body still was, so playback does not drift there early.
        if (world.time - was.t > interval * 1.6 && moved) push(was.latestT, body.id, was.latest);
        push(world.time, body.id, now);
        sent.set(body.id, { t: world.time, pose: now, latest: now, latestT: world.time });
      } else { was.latest = now; was.latestT = world.time; }
    }
  }

  return {
    frames, sample,
    event: (frame) => frames.push(frame),
    toString: () => {
      const sorted = frames.map((f, i) => [f, i]).sort((a, b) => a[0].at - b[0].at || a[1] - b[1]).map(([f]) => f);
      return `${[{ type: 'performance', format: FORMAT, recorded: true, ai: true, ...header }, ...sorted].map((f) => JSON.stringify(f)).join('\n')}\n`;
    },
  };
}

/** Reads a performance file and answers "where is everybody at time t?" and "what happened since?". */
export function openPerformance(text) {
  const voice = Performance.parse(text);
  const { header } = voice;
  const tracks = new Map();
  const things = new Map();
  const events = [];
  for (const frame of voice.frames) {
    const list = frame.type === 'scene.pose' ? [tracks, frame.agent] : frame.type === 'scene.object' ? [things, frame.data.object] : null;
    if (!list) { events.push(frame); continue; }
    if (!list[0].has(list[1])) list[0].set(list[1], []);
    list[0].get(list[1]).push({ t: frame.at / 1000, ...frame.data });
  }
  const duration = voice.duration / 1000;

  /** The last frame of a type at or before t, for one agent. */
  const last = (type, agent, t) => { let found = null; for (const e of events) { if (e.at / 1000 > t) break; if (e.type === type && e.agent === agent) found = e; } return found; };

  /** A thing's numbers at t, evenly between what was written down. */
  function thingAt(id, t) {
    const track = things.get(id);
    if (!track) return null;
    let i = track.length - 1;
    while (i > 0 && track[i].t > t) i -= 1;
    const a = track[i];
    const b = track[i + 1] || a;
    const k = b === a ? 0 : clamp((t - a.t) / (b.t - a.t), 0, 1);
    return Object.fromEntries(Object.entries(a).map(([key, v]) => [key, typeof v === 'number' && typeof b[key] === 'number' ? v + (b[key] - v) * k : v]));
  }

  /** Smooth position from the recorded velocities (a cubic between neighbouring poses). */
  function poseAt(agent, t, out = {}) {
    const track = tracks.get(agent);
    let lo = 0;
    let hi = track.length - 1;
    if (t >= track[hi].t) lo = hi;
    else while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (track[mid].t <= t) lo = mid; else hi = mid; }
    const a = track[lo];
    const b = track[Math.min(lo + 1, track.length - 1)];
    const span = b.t - a.t;
    out.gaze = a.gaze;
    if (span <= 0) {
      Object.assign(out, { x: a.position[0], z: a.position[2], yaw: a.yaw, vx: 0, vz: 0, yawRate: 0 });
      return out;
    }
    const u = clamp((t - a.t) / span, 0, 1);
    const u2 = u * u;
    const u3 = u2 * u;
    const flow = Math.min(1, 0.3 / span); // a long gap means the body rested: a leftover speed must not carry it away
    const curve = (p0, v0, p1, v1) => (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * span * v0 * flow + (3 * u2 - 2 * u3) * p1 + (u3 - u2) * span * v1 * flow;
    const slope = (p0, v0, p1, v1) => ((6 * u2 - 6 * u) * p0 + (6 * u - 6 * u2) * p1) / span + ((3 * u2 - 4 * u + 1) * v0 + (3 * u2 - 2 * u) * v1) * flow;
    const turn = a.yaw + angleDelta(a.yaw, b.yaw);
    out.x = curve(a.position[0], a.velocity[0], b.position[0], b.velocity[0]);
    out.z = curve(a.position[2], a.velocity[2], b.position[2], b.velocity[2]);
    out.vx = slope(a.position[0], a.velocity[0], b.position[0], b.velocity[0]);
    out.vz = slope(a.position[2], a.velocity[2], b.position[2], b.velocity[2]);
    out.yaw = curve(a.yaw, a.yawRate, turn, b.yawRate);
    out.yawRate = slope(a.yaw, a.yawRate, turn, b.yawRate);
    return out;
  }

  /** Events in (from, to], in order. */
  const between = (from, to) => events.filter((e) => e.at / 1000 > from && e.at / 1000 <= to);

  return { header, voice, agents: [...tracks.keys()], duration, poseAt, thingAt, last, between, events, tracks, things };
}
