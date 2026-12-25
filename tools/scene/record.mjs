#!/usr/bin/env node
// Writes demo/scene/recording.ndjson: about 60 s of one producer's stream for six made-up agents sharing a room,
// as STREAM.md frames with SCENE.md pose, path and interaction events. Deterministic: the same script always
// writes the same bytes. Run from the repository root:  node tools/scene/record.mjs [--check]
// --check compares with the committed file instead of writing it.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { alongPath, pathLength, compassOf, dist, parseRecording, lintRecording } from '../../demo/scene/scene-core.js';

const OUT = fileURLToPath(new URL('../../demo/scene/recording.ndjson', import.meta.url));
const BASE = Date.parse('2026-12-23T18:30:00.000Z');
const PRODUCER = 'https://office.example/api/avatars';
const SCHEMA = 'https://avatarspec.org/schema/0.1';
const SPACE = 'studio-1';
const POSE_HZ = 10; // streamed walks; SCENE §3 allows up to 20-30
const POSE_TTL = 2;

const iso = (t) => new Date(BASE + Math.round(t * 1000)).toISOString();
const r2 = (n) => Math.round(n * 100) / 100;
const v3 = (p) => p.map(r2);

// The cast. Seeds are names the generator packages ship samples for; the Disc is the L0 instance package; Juniper
// is the one embodied body, the L2 Toon adventurer sprite (2 directions, mirrored).
const CAST = [
  { agent: 'scout', pkg: 'moods-states', level: 'L1', home: [2.5, 0, 1.5], facing: 's', state: 'working' },
  { agent: 'nova', pkg: 'lorelei-states', level: 'L1', home: [9.5, 0, 1.5], facing: 's', state: 'idle' },
  { agent: 'echo', pkg: 'open-peeps-states', level: 'L1', home: [2.5, 0, 5.5], facing: 's', state: 'thinking' },
  { agent: 'juniper', pkg: 'toon-adventurer', level: 'L2', home: [9.5, 0, 5.5], facing: 'w', state: 'working' },
  { agent: 'quill', pkg: 'lorelei-states', level: 'L1', home: [5.5, 0, 3.5], facing: 's', state: 'idle' },
  { agent: 'disc', pkg: 'minimal-l0', level: 'L0', home: [11.5, 0, 3.5], facing: 'w', state: 'idle' },
];
const PACKAGE_ID = {
  'moods-states': 'urn:avatarspec:generator:dicebear-moods-states',
  'lorelei-states': 'urn:avatarspec:generator:dicebear-lorelei-states',
  'open-peeps-states': 'urn:avatarspec:generator:dicebear-open-peeps-states',
  'minimal-l0': 'urn:avatarspec:example:minimal-l0',
  'toon-adventurer': 'urn:avatarspec:example:toon-adventurer',
};

const pending = []; // { t, order, type, agent?, data, ttl? }
let order = 0;
const emit = (t, type, agent, data, extra = {}) => pending.push({ t: r2(t) === t ? t : Math.round(t * 1000) / 1000, order: order++, type: `org.avatarspec.${type}`, agent, data, ...extra });

// Where each body is and faces, as the host knows it, so poses carry whole structs.
const body = new Map(CAST.map((c) => [c.agent, { position: c.home.slice(), facing: c.facing, gaze: null, conversation: null }]));

function pose(t, agent, { velocity = [0, 0, 0], facing, gaze, pathState = 'arrived', conversation } = {}) {
  const b = body.get(agent);
  if (facing) b.facing = facing;
  if (gaze !== undefined) b.gaze = gaze;
  if (conversation !== undefined) b.conversation = conversation;
  const moving = Math.hypot(velocity[0], velocity[2]) > 0;
  emit(t, 'scene.pose', agent, {
    space: SPACE,
    position: v3(b.position),
    velocity: v3(velocity),
    heading: moving ? compassOf(velocity[0], velocity[2]) : b.facing,
    facing: b.facing,
    gaze: b.gaze,
    posture: 'standing',
    path: { state: pathState },
    conversation: b.conversation,
  }, { ttl: POSE_TTL });
}

/** A predictable walk: one `path`, then one arrival pose. The consumer moves the body itself (SCENE §4). */
function walkByPath(t, agent, waypoints, speed, { facing, gaze, conversation } = {}) {
  const b = body.get(agent);
  // The pose before the path carries the conversation and gaze members; the path at the same instant supersedes its motion.
  if (conversation !== undefined || gaze !== undefined) pose(t, agent, { pathState: 'moving', conversation, gaze });
  emit(t, 'scene.path', agent, { space: SPACE, waypoints: waypoints.map(v3), speed, arriveBy: iso(t + pathLength(waypoints) / speed) });
  const arrive = t + pathLength(waypoints) / speed;
  b.position = waypoints[waypoints.length - 1].slice();
  return { arrive, done: (opts = {}) => pose(arrive, agent, { facing, ...opts }) };
}

/** A reported walk: poses at POSE_HZ while moving, thresholded at 1 cm, then an arrival pose. */
function walkByPoses(t, agent, waypoints, speed, { facing, conversation } = {}) {
  const b = body.get(agent);
  const length = pathLength(waypoints);
  const dur = length / speed;
  let last = null;
  let lastS = 0;
  for (let i = 0; i * (1 / POSE_HZ) < dur; i++) {
    const s = i / POSE_HZ;
    const p = alongPath(waypoints, speed, s);
    if (last && dist(last, p.position) < 0.01) continue;
    b.position = p.position;
    b.facing = compassOf(p.velocity[0], p.velocity[2]);
    pose(t + s, agent, { velocity: p.velocity, pathState: 'moving', conversation: i === 0 ? conversation : undefined });
    last = p.position;
    lastS = s;
  }
  b.position = waypoints[waypoints.length - 1].slice();
  // The arrival pose keeps the rate limit: no sooner than one 20 Hz interval after the last moving pose.
  const arrive = t + Math.max(dur, lastS + 0.05);
  return { arrive, done: (opts = {}) => pose(arrive, agent, { facing, ...opts }) };
}

const state = (t, agent, s, extra = {}) => emit(t, 'state.changed', agent, { state: s, since: iso(t), ...(s === 'idle' ? {} : { ttl: s === 'needs-you' ? 86400 : 120 }), source: 'runtime', mood: null, event: null, ...extra });
const event = (t, agent, name, target) => emit(t, 'event', agent, { event: name, ...(target ? { target } : {}), since: iso(t) });
const ix = {
  proposed: (t, id, verb, from, to, { deadline = 2.5, payload, anchor = 'adjacent' } = {}) => emit(t, 'interaction.proposed', from, { id, verb, from, to, anchor: { mode: anchor }, deadline: iso(t + deadline), ...(payload ? { payload } : {}) }),
  accepted: (t, id, to, readyAt) => emit(t, 'interaction.accepted', to, { id, readyAt: iso(readyAt) }),
  declined: (t, id, to, reason) => emit(t, 'interaction.declined', to, { id, reason }),
  anchored: (t, id, agent) => emit(t, 'interaction.anchored', agent, { id }),
  started: (t, id, from, verb, lead, duration) => {
    const roles = { greet: ['initiator', 'responder'], handoff: ['giver', 'receiver'], 'celebrate-with': ['initiator', 'responder'] }[verb];
    emit(t, 'interaction.started', from, { id, t0: iso(t + lead), roles: { [roles[0]]: `interact.${verb}.${roles[0]}`, [roles[1]]: `interact.${verb}.${roles[1]}` }, duration });
    return t + lead + duration;
  },
  ended: (t, id, from) => emit(t, 'interaction.ended', from, { id }),
  aborted: (t, id, agent, reason) => emit(t, 'interaction.aborted', agent, { id, reason }),
};

// ---------------------------------------------------------------------------------------------------------
// The script (seconds from the snapshot)

emit(0, 'snapshot', undefined, {
  seq: 1, schema: SCHEMA,
  agents: CAST.map((c) => ({
    agent: c.agent, name: c.agent,
    expression: { state: c.state, since: iso(-20), ...(c.state === 'idle' ? {} : { ttl: 120 }), source: 'runtime', mood: null, event: null },
    package: { id: PACKAGE_ID[c.pkg], url: `https://avatarspec.org/packages/${c.pkg}/avatar.json`, level: c.level },
  })),
  vocabulary: { states: {}, moods: {}, events: {} },
});
for (const c of CAST) pose(0.05, c.agent, { facing: c.facing });

// Five bodies are cards (L1 or L0 packages, no body block); Juniper is an L2 sprite. Under SCENE §6.3 a participant
// without a body skips the anchor step and plays its semantic greet at t0. So a card-to-card interaction is
// proposed, accepted, started, ended; one with Juniper adds Juniper's walk to its anchor and its own anchored report.

// 1. Greet. Scout mentions Nova; two cards, so the greet at t0 is the whole interaction.
state(3, 'scout', 'idle');
event(4, 'scout', 'greet', 'nova');
ix.proposed(4, 'greet-1', 'greet', 'scout', 'nova');
ix.accepted(4.4, 'greet-1', 'nova', 4.4);
{
  const end = ix.started(4.6, 'greet-1', 'scout', 'greet', 0.4, 1.5);
  state(5, 'scout', 'speaking');
  state(5, 'nova', 'listening');
  ix.ended(end, 'greet-1', 'scout');
}
state(9, 'scout', 'idle');
state(9, 'nova', 'working');

// 2. Handoff from the sprite to a card. Echo walks to the window corner (ordinary movement); then Juniper hands
//    Echo a task: Echo, bodiless, counts as anchored where it stands; Juniper walks to the adjacent cell, facing
//    Echo, with poses at 10 Hz, and reports anchored. At t0 Juniper plays its role clip (the greet pair it falls
//    back to) and Echo plays the semantic greet.
state(14.6, 'scout', 'working');
{
  const b = walkByPath(15, 'echo', [[2.5, 0, 5.5], [2.5, 0, 6.5], [5.5, 0, 6.5]], 1.0, { facing: 'e' });
  b.done();
}
state(18, 'echo', 'idle');
ix.proposed(20, 'handoff-1', 'handoff', 'juniper', 'echo', { payload: { workItem: { kind: 'task', ref: 'task-142' } } });
ix.accepted(20.8, 'handoff-1', 'echo', 24.8);
state(20.8, 'echo', 'listening');
{
  const a = walkByPoses(21, 'juniper', [[9.5, 0, 5.5], [9.5, 0, 6.5], [6.5, 0, 6.5]], 1.1, { facing: 'w' });
  a.done({ gaze: { target: 'agent:echo' } });
  ix.anchored(a.arrive + 0.05, 'handoff-1', 'juniper');
  const end = ix.started(a.arrive + 0.15, 'handoff-1', 'juniper', 'handoff', 0.4, 2.0);
  ix.ended(end, 'handoff-1', 'juniper');
  state(end + 0.5, 'juniper', 'idle', { mood: 'glad', ttl: 600 });
  state(end + 0.5, 'echo', 'working');
  pose(end + 0.6, 'juniper', { gaze: null });
}
emit(29.5, 'heartbeat', undefined, { agents: CAST.map((c) => c.agent) });
{
  // Juniper goes home on a diagonal first, which exercises facing hysteresis at the sector edge.
  const a = walkByPath(30, 'juniper', [[6.5, 0, 6.5], [7.5, 0, 5.5], [9.5, 0, 5.5]], 1.2, { facing: 'w' });
  const b = walkByPath(30.5, 'echo', [[5.5, 0, 6.5], [2.5, 0, 6.5], [2.5, 0, 5.5]], 1.0, { facing: 's' });
  a.done(); b.done();
}

// 3. A proposal nobody answers. The Disc goes offline; Quill's greet times out at its deadline.
state(33, 'disc', 'offline');
pose(35.8, 'quill', { facing: 'e', gaze: { target: 'agent:disc' } });
ix.proposed(36, 'greet-2', 'greet', 'quill', 'disc', { deadline: 2.5 });
pose(39, 'quill', { facing: 's', gaze: null });
state(40, 'quill', 'needs-you', { attention: 'approval' });

// 4. Celebrate together: a shared completion, then the interaction; both play the greet at t0.
event(42, 'scout', 'celebrate');
event(42, 'echo', 'celebrate');
ix.proposed(42, 'celebrate-1', 'celebrate-with', 'scout', 'echo', { deadline: 2 });
ix.accepted(42.5, 'celebrate-1', 'echo', 42.5);
{
  const end = ix.started(42.7, 'celebrate-1', 'scout', 'celebrate-with', 0.4, 1.6);
  ix.ended(end, 'celebrate-1', 'scout');
}
{
  const a = walkByPath(46, 'scout', [[2.5, 0, 1.5], [4.5, 0, 1.5], [4.5, 0, 3.5]], 1.0, { facing: 's' });
  a.done();
  const b = walkByPath(51, 'scout', [[4.5, 0, 3.5], [4.5, 0, 1.5], [2.5, 0, 1.5]], 1.0, { facing: 's' });
  b.done();
}

// 5. An abort mid-walk. Nova offers Juniper a task; Juniper sets off toward Nova (Nova, bodiless, is anchored
//    where it stands), hits an error on the way, and its host aborts. Juniper walks back.
ix.proposed(52, 'handoff-2', 'handoff', 'nova', 'juniper', { deadline: 2, payload: { workItem: { kind: 'task', ref: 'task-157' } } });
ix.accepted(52.6, 'handoff-2', 'juniper', 55.6);
{
  const a = walkByPath(52.7, 'juniper', [[9.5, 0, 5.5], [9.5, 0, 2.5]], 1.0, { facing: 'n' });
  state(54, 'juniper', 'error', { cause: 'failed' });
  ix.aborted(54.1, 'handoff-2', 'juniper', 'state');
  // The host stops Juniper where it is (1.5 m along) and sends it home.
  body.get('juniper').position = [9.5, 0, 4.0];
  pose(54.2, 'juniper', { facing: 'n' });
  const b = walkByPath(55.5, 'juniper', [[9.5, 0, 4.0], [9.5, 0, 5.5]], 1.0, { facing: 'w' });
  b.done();
  void a;
}
state(58, 'quill', 'idle');
state(59, 'juniper', 'idle');
emit(60, 'heartbeat', undefined, { agents: CAST.map((c) => c.agent) });

// ---------------------------------------------------------------------------------------------------------
// Serialise: order by time (ties keep script order), number the frames, give each a UUIDv7.

pending.sort((a, b) => a.t - b.t || a.order - b.order);
const uuid7 = (ms, seq) => {
  const h = ms.toString(16).padStart(12, '0');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-7${(seq & 0xfff).toString(16).padStart(3, '0')}-8000-${seq.toString(16).padStart(12, '0')}`;
};
const lines = pending.map((p, i) => {
  const seq = i + 1;
  const ms = BASE + Math.round(p.t * 1000);
  const frame = { type: p.type };
  if (p.agent) frame.agent = p.agent;
  Object.assign(frame, { seq, time: new Date(ms).toISOString(), id: uuid7(ms, seq), producer: PRODUCER, schema: SCHEMA });
  if (p.ttl) frame.ttl = p.ttl;
  frame.data = p.type.endsWith('.snapshot') ? { ...p.data, seq } : p.data;
  return JSON.stringify(frame);
});
const text = `${lines.join('\n')}\n`;

const rec = parseRecording(text);
const problems = [...rec.dropped, ...lintRecording(rec)];
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}

if (process.argv.includes('--check')) {
  const committed = readFileSync(OUT, 'utf8');
  if (committed !== text) { console.error('recording.ndjson differs from what record.mjs writes; run it again'); process.exit(1); }
  console.log(`recording.ndjson is up to date (${lines.length} frames, ${rec.duration.toFixed(1)} s)`);
} else {
  writeFileSync(OUT, text);
  const counts = {};
  for (const f of rec.frames) counts[f.type.slice(15)] = (counts[f.type.slice(15)] ?? 0) + 1;
  console.log(`wrote ${lines.length} frames, ${rec.duration.toFixed(1)} s, ${text.length} bytes`);
  console.log(Object.entries(counts).map(([k, v]) => `  ${k}: ${v}`).join('\n'));
}
