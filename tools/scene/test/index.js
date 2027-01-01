// Tests for the scene demo's pure parts. Run from the repository root:  node --test tools/scene/test/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  parseRecording, lintRecording, frameProblem, bodilessOf, localPackagePath, rosterIds, easeAlong, MAX_DURATION, MAX_ROSTER, interactionsAt, buildTracks, motionAt, facingAt, facingFromVelocity, facingFor,
  compassOf, alongPath, roleClip, locomotionClip, expressionsAt, partOf, rosterOf, describe,
} from '../../../demo/scene/scene-core.js';
import { classifyBody, spriteFrame, normaliseAseprite } from '../../../demo/scene/bodies.js';
import { checkTexturePacker, pngSize } from '../../../demo/sprite/atlas.js';
import './steer.test.js'; // running the folder loads this file alone

const recordingPath = fileURLToPath(new URL('../../../demo/scene/recording.ndjson', import.meta.url));
const rec = parseRecording(readFileSync(recordingPath, 'utf8'));
const cast = bodilessOf(rec);

// A tiny recording builder for hand-made cases.
const BASE = Date.parse('2026-12-23T18:30:00.000Z');
const iso = (t) => new Date(BASE + t * 1000).toISOString();
function make(frames) {
  return parseRecording(frames.map(([t, type, agent, data], i) => JSON.stringify({ type: `org.avatarspec.${type}`, ...(agent ? { agent } : {}), seq: i + 1, time: iso(t), id: `00000000-0000-7000-8000-${String(i + 1).padStart(12, '0')}`, data })).join('\n'));
}
const snap = [0, 'snapshot', null, { agents: [{ agent: 'a', expression: { state: 'idle' } }, { agent: 'b', expression: { state: 'idle' } }] }];

test('the committed recording is what record.mjs writes', () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('../record.mjs', import.meta.url)), '--check'], { stdio: 'pipe' });
});

test('the recording keeps the timing rules', () => {
  assert.deepEqual(rec.dropped, []);
  assert.deepEqual(lintRecording(rec), []);
  assert.ok(rec.duration >= 55 && rec.duration <= 65, `about 60 s, got ${rec.duration}`);
  const roster = rosterOf(rec);
  assert.ok(roster.length >= 4 && roster.length <= 6);
});

test('the recording plays the five handshake cases: five cards without a body, one sprite', () => {
  assert.equal(cast.size, 5);
  assert.ok(!cast.has('juniper'));
  const ixs = interactionsAt(rec, rec.duration + 1, { bodiless: cast });
  const phase = Object.fromEntries([...ixs.values()].map((ix) => [ix.id, ix.phase]));
  assert.deepEqual(phase, { 'greet-1': 'released', 'handoff-1': 'released', 'greet-2': 'timed-out', 'celebrate-1': 'released', 'handoff-2': 'aborted' });
  assert.deepEqual(ixs.get('greet-1').anchored, { scout: 'bodiless', nova: 'bodiless' });
  assert.deepEqual(ixs.get('handoff-1').payload, { workItem: { kind: 'task', ref: 'task-142' } });
  for (const ix of ixs.values()) assert.deepEqual(ix.notes, [], ix.id);
  // Only the sprite ever reports anchored: bodiless participants skip the anchor step (SCENE §6.3).
  assert.deepEqual(rec.frames.filter((f) => f.type.endsWith('.interaction.anchored')).map((f) => f.agent), ['juniper']);
  assert.deepEqual(ixs.get('handoff-1').anchored, { juniper: 'reported', echo: 'bodiless' });
  assert.deepEqual(ixs.get('handoff-2').anchored, { nova: 'bodiless', juniper: null });
});

test('without knowing the participants are bodiless, a started with nobody anchored is refused', () => {
  const ix = interactionsAt(rec, 10).get('greet-1');
  assert.equal(ix.phase, 'refused');
  assert.match(ix.reason, /before both were anchored/);
});

test('handshake phases change on the clock', () => {
  const r = make([
    snap,
    [1, 'interaction.proposed', 'a', { id: 'x', verb: 'greet', from: 'a', to: 'b', deadline: iso(3) }],
    [1.5, 'interaction.accepted', 'b', { id: 'x', readyAt: iso(3) }],
    [2, 'interaction.anchored', 'a', { id: 'x' }],
    [2.5, 'interaction.anchored', 'b', { id: 'x' }],
    [3, 'interaction.started', 'a', { id: 'x', t0: iso(3.5), duration: 1, roles: {} }],
    [4.5, 'interaction.ended', 'a', { id: 'x' }],
  ]);
  const at = (t) => interactionsAt(r, t).get('x')?.phase;
  assert.equal(at(0.5), undefined);
  assert.equal(at(1.2), 'proposed');
  assert.equal(at(1.7), 'accepted');
  assert.equal(at(2.7), 'anchored');
  assert.equal(at(3.2), 'scheduled');
  assert.equal(at(3.9), 'playing');
  assert.equal(at(4.6), 'released');
});

test('silence past the deadline is a decline, and a late accept is ignored', () => {
  const r = make([
    snap,
    [1, 'interaction.proposed', 'a', { id: 'x', verb: 'greet', from: 'a', to: 'b', deadline: iso(2) }],
    [2.5, 'interaction.accepted', 'b', { id: 'x', readyAt: iso(3) }],
  ]);
  const ix = interactionsAt(r, 3).get('x');
  assert.equal(ix.phase, 'timed-out');
  assert.equal(ix.acceptedAt, null);
});

test('a deadline more than 3 s out is clamped, and t0 under 300 ms ahead is moved', () => {
  const r = make([
    snap,
    [1, 'interaction.proposed', 'a', { id: 'x', verb: 'greet', from: 'a', to: 'b', deadline: iso(9) }],
    [1.2, 'interaction.accepted', 'b', { id: 'x' }],
    [1.4, 'interaction.started', 'a', { id: 'x', t0: iso(1.5), duration: 1 }],
  ]);
  const ix = interactionsAt(r, 1.45, { bodiless: new Set(['a', 'b']) }).get('x');
  assert.equal(ix.deadline, 4);
  assert.ok(Math.abs(ix.t0 - 1.7) < 1e-9);
  assert.equal(ix.notes.length, 2);
});

test('a body not anchored 5 s after acceptance runs where it stands', () => {
  const r = make([
    snap,
    [1, 'interaction.proposed', 'a', { id: 'x', verb: 'greet', from: 'a', to: 'b', deadline: iso(2) }],
    [1.5, 'interaction.accepted', 'b', { id: 'x' }],
    [2, 'interaction.anchored', 'a', { id: 'x' }],
  ]);
  assert.equal(interactionsAt(r, 6.4).get('x').phase, 'accepted');
  const ix = interactionsAt(r, 6.5).get('x');
  assert.equal(ix.anchored.b, 'where-it-stands');
  assert.equal(ix.phase, 'anchored');
});

test('an abort ends the interaction from either side', () => {
  const r = make([
    snap,
    [1, 'interaction.proposed', 'a', { id: 'x', verb: 'handoff', from: 'a', to: 'b', deadline: iso(2) }],
    [1.5, 'interaction.accepted', 'b', { id: 'x' }],
    [2, 'interaction.aborted', 'b', { id: 'x', reason: 'state' }],
    [2.5, 'interaction.anchored', 'a', { id: 'x' }],
  ]);
  const ixs = interactionsAt(r, 3);
  assert.equal(ixs.get('x').phase, 'aborted');
  assert.equal(partOf(ixs, 'a'), null);
  const live = interactionsAt(r, 1.7);
  assert.deepEqual({ role: partOf(live, 'b').role, partner: partOf(live, 'b').partner }, { role: 'receiver', partner: 'a' });
});

test('positions follow a path at its speed, ~100 ms behind', () => {
  assert.deepEqual(alongPath([[0, 0, 0], [2, 0, 0]], 1, 1).position, [1, 0, 0]);
  assert.equal(alongPath([[0, 0, 0], [2, 0, 0]], 1, 5).arrived, true);
  const r = make([snap, [1, 'scene.path', 'a', { waypoints: [[0, 0, 0], [4, 0, 0]], speed: 2 }]]);
  const tr = buildTracks(r).agents.get('a');
  assert.ok(Math.abs(motionAt(tr, 2.1).position[0] - 2) < 1e-9);
});

test('poses interpolate, extrapolate at most 250 ms, then freeze', () => {
  const r = make([
    snap,
    [1, 'scene.pose', 'a', { position: [0, 0, 0], velocity: [1, 0, 0] }],
    [2, 'scene.pose', 'a', { position: [1, 0, 0], velocity: [1, 0, 0] }],
  ]);
  const tr = buildTracks(r).agents.get('a');
  assert.ok(Math.abs(motionAt(tr, 1.6).position[0] - 0.5) < 1e-9);
  assert.ok(Math.abs(motionAt(tr, 2.2).position[0] - 1.1) < 1e-9);
  assert.ok(Math.abs(motionAt(tr, 5).position[0] - 1.25) < 1e-9);
  assert.equal(motionAt(tr, 5).frozen, true);
});

test('a body at rest holds through a long gap between poses instead of creeping', () => {
  const r = make([
    snap,
    [0, 'scene.pose', 'a', { position: [0, 0, 0], velocity: [0, 0, 0], facing: 'w' }],
    [20, 'scene.pose', 'a', { position: [0, 0, 0], velocity: [1, 0, 0], facing: 'e' }],
  ]);
  const tr = buildTracks(r).agents.get('a');
  const m = motionAt(tr, 10);
  assert.equal(m.moving, false);
  assert.equal(facingAt(tr, 10), 'w');
});

test('facing snaps to sectors with hysteresis and holds at rest', () => {
  assert.equal(compassOf(1, 0), 'e');
  assert.equal(compassOf(0, 1), 's');
  assert.equal(compassOf(-1, -1), 'nw');
  // 25° below east: past the 22.5° sector edge, but within the slack, so east holds.
  const v = [Math.cos(25 * Math.PI / 180), Math.sin(25 * Math.PI / 180)];
  assert.equal(facingFromVelocity(v[0], v[1], 'e'), 'e');
  assert.equal(facingFromVelocity(v[0], v[1], null), 'se');
  assert.equal(facingFromVelocity(0, 0, 'w'), 'w');
  assert.equal(facingFromVelocity(1, 1, 'e', { directions: 4 }), 'e');
});

test('a 4-direction package takes the diagonal neighbour that comes first in its order', () => {
  assert.equal(facingFor('ne', { directions: 4, order: ['s', 'w', 'e', 'n'] }), 'e');
  assert.equal(facingFor('ne', { directions: 4, order: ['n', 'e', 's', 'w'] }), 'n');
  assert.equal(facingFor('s', { directions: 4 }), 's');
  assert.equal(facingFor('sw', { directions: 2 }), 'w');
});

test('the facing track holds the last facing after a walk', () => {
  const { agents } = buildTracks(rec);
  assert.equal(facingAt(agents.get('juniper'), 16), 'w');
  assert.equal(facingAt(agents.get('echo'), 20), 'e');
  assert.equal(facingAt(agents.get('quill'), 37), 'e');
  assert.equal(facingAt(agents.get('scout'), 56), 's');
});

test('role clips fall back to the greet pair, then to the semantic event', () => {
  const clips = { 'interact.greet.initiator': ['wave'], 'interact.greet.responder': ['wave'], 'locomotion.walk': ['walk'] };
  assert.equal(roleClip(clips, 'greet', 'initiator'), 'interact.greet.initiator');
  assert.equal(roleClip(clips, 'handoff', 'giver'), 'interact.greet.initiator');
  assert.equal(roleClip(clips, 'handoff', 'receiver'), 'interact.greet.responder');
  assert.equal(roleClip({ 'interact.handoff.giver': ['give'] }, 'handoff', 'giver'), 'interact.handoff.giver');
  assert.equal(roleClip({}, 'greet', 'initiator'), null);
  assert.equal(locomotionClip(3, clips), 'locomotion.walk');
  assert.equal(locomotionClip(3, { 'locomotion.run': ['run'] }), 'locomotion.run');
  assert.equal(locomotionClip(0, clips), 'locomotion.idle');
});

test('expressions follow state.changed by seq', () => {
  assert.equal(expressionsAt(rec, 1).get('scout').expression.state, 'working');
  assert.equal(expressionsAt(rec, 41).get('quill').expression.state, 'needs-you');
  assert.equal(expressionsAt(rec, 34).get('disc').expression.state, 'offline');
});

test('every frame has a plain-text description', () => {
  for (const f of rec.frames) assert.ok(describe(f).length > 0 && !/[<>]/.test(describe(f)), f.type);
});

test('the body loader treats L0/L1 packages as cards and L2 atlases as sprites', () => {
  assert.equal(classifyBody({ levels: ['L0', 'L1'], assets: {} }).kind, 'card');
  assert.equal(classifyBody({ levels: ['L0', 'L2'], body: { atlas: { image: 'a.webp', data: 'a.json', format: 'aseprite' }, clips: {} } }).kind, 'sprite');
  assert.equal(classifyBody({ levels: ['L0', 'L2'], body: { atlas: { image: 'a.webp', data: 'a.json', format: 'unknown' } } }).kind, 'card');
});

test('sprite frames come from the clip, the facing row and the clock', () => {
  // Aseprite JSON (array form): one tag per clip, frames laid out direction by direction in `order`.
  const atlas = {
    frames: Array.from({ length: 8 }, (_, i) => ({ filename: `f${i}`, frame: { x: i * 16, y: 0, w: 16, h: 16 }, duration: 125 })),
    meta: { frameTags: [{ name: 'idle', from: 0, to: 3, direction: 'forward' }, { name: 'walk', from: 4, to: 7, direction: 'forward' }] },
  };
  const body = { directions: 4, order: ['s', 'w', 'e', 'n'], clips: { 'locomotion.idle': ['idle'], 'locomotion.walk': ['walk'] }, fps: 8 };
  const model = normaliseAseprite(atlas);
  assert.equal(spriteFrame(model, body, 'locomotion.walk', 's', 0).frame.x, 64);
  assert.equal(spriteFrame(model, body, 'locomotion.walk', 'n', 0).frame.x, 112);
  assert.equal(spriteFrame(model, body, 'locomotion.idle', 'w', 0).frame.x, 16);
  assert.equal(spriteFrame(model, body, 'interact.greet.initiator', 's', 0), null);
});

test('a sheet that names its directions: the manifest lists the plain name, and a plain drawing is never cut up', () => {
  const runs = ['walk-s', 'walk-w', 'walk-e', 'walk-n', 'think'];
  const atlas = (names) => ({ frames: Array.from({ length: names.length * 4 }, (_, i) => ({ frame: { x: i }, duration: null })), anims: new Map(names.map((n, k) => [n, [0, 1, 2, 3].map((i) => k * 4 + i)])) });
  const body = { directions: 4, order: ['s', 'w', 'e', 'n'], clips: { 'locomotion.walk': ['walk'], thinking: ['think'] }, fps: 4 };
  const at = (b, names, clip, facing, t = 0) => { const f = spriteFrame(atlas(names), b, clip, facing, t); return f && [f.frame.x, f.flip]; };
  for (const [k, dir] of body.order.entries()) {
    assert.deepEqual(at(body, runs, 'locomotion.walk', dir), [k * 4, false], dir);
    assert.deepEqual([0, 0.25, 0.5, 0.75].map((t) => at(body, runs, 'thinking', dir, t)[0]), [16, 17, 18, 19], `${dir}: all four frames`);
  }
  const mirrored = { ...body, order: ['s', 'e', 'n'], mirror: 'horizontal' }, three = ['walk-s', 'walk-e', 'walk-n', 'think'];
  assert.deepEqual(at(mirrored, three, 'locomotion.walk', 'w'), [4, true], 'the right side, flipped');
  assert.deepEqual(at(mirrored, three, 'thinking', 'w'), [12, false], 'a plain drawing is not flipped');
  const sides = { ...body, directions: 2, order: ['e', 'w'] }, two = ['walk-e', 'walk-w'];
  assert.deepEqual([at(sides, two, 'locomotion.walk', 'e'), at(sides, two, 'locomotion.walk', 'w')], [[0, false], [4, false]], 'left and right drawn apart');
  assert.deepEqual(at({ ...body, directions: 2, order: ['e'] }, ['walk-e'], 'locomotion.walk', 'w'), [0, false], 'no mirror and no left: the first direction');
  assert.equal(at({ ...body, mirror: 'none' }, ['walk-s'], 'locomotion.walk', 'n'), null, 'a direction nobody drew');
});

// --- Strictness and untrusted input

const accept = [
  snap,
  [1, 'interaction.proposed', 'a', { id: 'x', verb: 'greet', from: 'a', to: 'b', deadline: iso(2) }],
  [1.5, 'interaction.accepted', 'b', { id: 'x' }],
  [2, 'interaction.anchored', 'a', { id: 'x' }],
  [2.1, 'interaction.anchored', 'b', { id: 'x' }],
];

test('started is refused from the responder, before anchoring, and a second time', () => {
  const fromB = make([...accept, [2.5, 'interaction.started', 'b', { id: 'x', t0: iso(3), duration: 1 }]]);
  assert.equal(interactionsAt(fromB, 4).get('x').phase, 'refused');
  const early = make([...accept.slice(0, 3), [1.8, 'interaction.started', 'a', { id: 'x', t0: iso(2.5), duration: 1 }]]);
  assert.equal(interactionsAt(early, 4).get('x').phase, 'refused');
  const twice = make([...accept,
    [2.5, 'interaction.started', 'a', { id: 'x', t0: iso(3), duration: 1 }],
    [3.2, 'interaction.started', 'a', { id: 'x', t0: iso(3.6), duration: 1 }]]);
  assert.equal(interactionsAt(twice, 5).get('x').phase, 'refused');
  // A started after release is ignored: the interaction never plays again.
  const replay = make([...accept,
    [2.5, 'interaction.started', 'a', { id: 'x', t0: iso(3), duration: 1 }],
    [4.5, 'interaction.started', 'a', { id: 'x', t0: iso(5), duration: 1 }]]);
  assert.equal(interactionsAt(replay, 5.5).get('x').phase, 'released');
});

test('nothing moves an interaction on after a refusal', () => {
  const r = make([
    snap,
    [1, 'interaction.proposed', 'a', { id: 'x', verb: 'greet', from: 'a', to: 'b', deadline: iso(2) }],
    [1.2, 'interaction.accepted', 'a', { id: 'x' }], // from the initiator, not the target
    [1.5, 'interaction.accepted', 'b', { id: 'x' }],
    [2, 'interaction.anchored', 'a', { id: 'x' }],
  ]);
  const ix = interactionsAt(r, 3).get('x');
  assert.equal(ix.phase, 'refused');
  assert.equal(ix.acceptedAt, null);
  const again = make([...accept, [2.2, 'interaction.proposed', 'a', { id: 'x', verb: 'greet', from: 'a', to: 'b', deadline: iso(3) }]]);
  assert.equal(interactionsAt(again, 3).get('x').phase, 'refused');
});

test('package URLs map only onto the site’s own sample packages', () => {
  assert.equal(localPackagePath('https://avatarspec.org/packages/moods-states/avatar.json'), '../../packages/moods-states/avatar.json');
  for (const bad of ['https://evil.example/packages/x/avatar.json', 'https://avatarspec.org/packages/../x/avatar.json',
    'https://avatarspec.org/packages/x/other.json', 'https://avatarspec.org/examples/x/avatar.json', '../../packages/x/avatar.json',
    'https://avatarspec.org/packages/x/avatar.json?a', 'https://avatarspec.org/packages/X/avatar.json', 42]) {
    assert.equal(localPackagePath(bad), null, String(bad));
  }
});

test('a wrong-typed field drops the frame instead of reaching the player', () => {
  const ok = { type: 'org.avatarspec.scene.pose', agent: 'a', seq: 1, time: iso(0), id: 'i', data: { position: [0, 0, 0] } };
  assert.equal(frameProblem(ok), null);
  assert.match(frameProblem({ ...ok, data: { position: 'here' } }), /scene.pose/);
  assert.match(frameProblem({ ...ok, data: { position: [0, 0, 0], gaze: { target: 7 } } }), /scene.pose/);
  assert.match(frameProblem({ ...ok, data: { position: [0, 0, 1e9] } }), /scene.pose/);
  assert.match(frameProblem({ ...ok, type: 'org.avatarspec.interaction.started', data: { id: 'x', t0: 'soon', duration: 1 } }), /interaction.started/);
  assert.equal(frameProblem({ ...ok, type: 'org.avatarspec.something.new', data: {} }), null);
  const bad = parseRecording([JSON.stringify({ ...ok, seq: 1 }), JSON.stringify({ ...ok, seq: 2, data: { position: 'x' } }), 'not json'].join('\n'));
  assert.equal(bad.frames.length, 1);
  assert.equal(bad.dropped.length, 2);
  assert.ok(lintRecording(bad).length > 0);
});

test('recordings are bounded: duration, time order and size', () => {
  const f = (seq, t) => JSON.stringify({ type: 'org.avatarspec.heartbeat', seq, time: iso(t), id: `i${seq}`, data: {} });
  assert.throws(() => parseRecording([f(1, 0), f(2, MAX_DURATION + 1)].join('\n')), /longer than/);
  assert.throws(() => parseRecording([f(1, 5), f(2, 1)].join('\n')), /backwards/);
  assert.throws(() => parseRecording('x'.repeat(2 * 1024 * 1024 + 1)), /over 2 MB/);
});

test('the snapshot and state.changed frames match the published stream schemas', async (t) => {
  let Ajv2020;
  let addFormats;
  try {
    Ajv2020 = (await import('ajv/dist/2020.js')).default;
    addFormats = (await import('ajv-formats')).default;
  } catch {
    t.skip('ajv is not installed (npm ci)');
    return;
  }
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  const dir = new URL('../../../schema/0.1/', import.meta.url);
  for (const name of ['expression.json', 'avatar.json']) {
    try { ajv.addSchema(JSON.parse(readFileSync(new URL(name, dir), 'utf8'))); } catch { /* optional refs */ }
  }
  const checks = { 'org.avatarspec.snapshot': 'snapshot.json', 'org.avatarspec.state.changed': 'state-changed.json' };
  for (const [type, file] of Object.entries(checks)) {
    const validate = ajv.compile(JSON.parse(readFileSync(new URL(file, dir), 'utf8')));
    for (const f of rec.frames.filter((x) => x.type === type)) {
      const { ms, t: _t, ...frame } = f;
      assert.ok(validate(frame), `seq ${f.seq}: ${ajv.errorsText(validate.errors)}`);
    }
  }
});

// A TexturePacker atlas shaped like the L2 sprite package: one east row, mirrored for west, named animations.
const tpFrame = (name, x) => ({ filename: name, frame: { x, y: 0, w: 16, h: 32 }, rotated: false, trimmed: false, spriteSourceSize: { x: 0, y: 0, w: 16, h: 32 }, sourceSize: { w: 16, h: 32 } });
const tp = () => ({
  frames: ['idle0', 'idle1', 'walk0', 'walk1', 'greet0', 'greet1'].map((n, i) => tpFrame(n, i * 16)),
  animations: { idle: ['idle0', 'idle1'], walk: ['walk0', 'walk1'], greet: ['greet0', 'greet1'] },
  meta: { app: 'test', image: 'sheet.png', size: { w: 96, h: 32 }, scale: '1' },
});
const bitmap = { width: 96, height: 32 };

test('a TexturePacker atlas passes the L2 sprite demo\'s hand check, and malformed ones are refused', () => {
  const model = checkTexturePacker(tp(), bitmap, 'body/sheet.png');
  assert.deepEqual(model.anims.get('walk'), [2, 3]);
  const bad = [
    (a) => { a.extra = 1; },
    (a) => { a.meta.image = 'other.png'; },
    (a) => { a.meta.size.w = 97; },
    (a) => { a.frames[0].rotated = true; },
    (a) => { a.frames[0].frame.x = 90; },
    (a) => { a.frames[1].filename = 'idle0'; },
    (a) => { a.animations.walk = ['nope']; },
    (a) => { a.frames[0].frame.w = 300; },
  ];
  for (const mutate of bad) {
    const a = tp();
    mutate(a);
    assert.throws(() => checkTexturePacker(a, bitmap, 'body/sheet.png'), /atlas refused/);
  }
});

test('a 2-direction mirrored sprite faces west by flipping its east row, and its greet holds the last frame', () => {
  const model = checkTexturePacker(tp(), bitmap, 'body/sheet.png');
  const body = { directions: 2, order: ['e'], mirror: 'horizontal', fps: 8,
    clips: { 'locomotion.idle': ['idle'], 'locomotion.walk': ['walk'], 'interact.greet.initiator': ['greet'], 'interact.greet.responder': ['greet'] } };
  const east = spriteFrame(model, body, 'locomotion.walk', 'e', 0.13);
  assert.deepEqual([east.frame.x, east.flip], [48, false]);
  const west = spriteFrame(model, body, 'locomotion.walk', 'sw', 0);
  assert.deepEqual([west.frame.x, west.flip], [32, true]);
  assert.equal(spriteFrame(model, body, 'locomotion.idle', 's', 0).flip, false);
  assert.equal(spriteFrame(model, body, 'interact.greet.initiator', 'e', 5, { loop: false }).frame.x, 80);
  // A handoff giver has no clip of its own: it falls back to the greet pair (SCENE §5, §6.3).
  assert.equal(roleClip(body.clips, 'handoff', 'giver'), 'interact.greet.initiator');
});

test('a sprite body over the L2 demo\'s limits is a card; PNG sizes are read before decoding', () => {
  const body = (extra) => ({ levels: ['L0', 'L2'], body: { directions: 2, atlas: { image: 'a.png', data: 'a.json', format: 'texturepacker' }, clips: { 'locomotion.idle': ['i'] }, ...extra } });
  assert.equal(classifyBody(body({})).kind, 'sprite');
  assert.equal(classifyBody(body({ runThreshold: 11 })).kind, 'card');
  assert.equal(classifyBody(body({ clips: Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`c${i}`, ['i']])) })).kind, 'card');
  assert.equal(classifyBody(body({ directions: 3 })).kind, 'card');
  const png = new Uint8Array(24);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(png.buffer).setUint32(16, 4096);
  new DataView(png.buffer).setUint32(20, 32);
  assert.deepEqual(pngSize(png), { w: 4096, h: 32 });
  assert.equal(pngSize(new Uint8Array(24)), null);
  const a = tp();
  a.meta.version = 'x'.repeat(41);
  assert.throws(() => checkTexturePacker(a, bitmap, 'body/sheet.png'), /meta.version/);
});

test('frames for agents not on the roster fail the lint and get no track', () => {
  const r = make([
    snap,
    [1, 'scene.pose', 'a', { position: [0, 0, 0] }],
    [2, 'scene.pose', 'stranger', { position: [1, 0, 0] }],
    [3, 'interaction.proposed', 'a', { id: 'x', verb: 'greet', from: 'a', to: 'ghost', deadline: iso(4) }],
  ]);
  const problems = lintRecording(r);
  assert.ok(problems.some((p) => /seq 3: scene.pose for an agent not on the roster/.test(p)));
  assert.ok(problems.some((p) => /seq 4: proposal names an agent not on the roster/.test(p)));
  const { agents } = buildTracks(r);
  assert.deepEqual([...agents.keys()], ['a']);
  const added = make([snap, [1, 'agent.added', 'c', {}], [2, 'scene.pose', 'c', { position: [0, 0, 0] }]]);
  assert.ok(!lintRecording(added).some((p) => /not on the roster/.test(p)));
  assert.ok(buildTracks(added).agents.has('c'));
});

test('the roster is capped at 64, agent.added included', () => {
  const frames = [snap];
  for (let i = 0; i < 100; i++) frames.push([1 + i * 0.01, 'agent.added', `x${i}`, {}]);
  const r = make(frames);
  assert.ok(lintRecording(r).some((p) => /takes the roster past 64/.test(p)));
  assert.equal(rosterIds(r).size, MAX_ROSTER);
  assert.ok(buildTracks(r).agents.size <= MAX_ROSTER);
  assert.match(frameProblem({ type: 'org.avatarspec.agent.added', agent: 'z', seq: 1, time: iso(0), id: 'i', data: { package: 'x' } }), /agent.added/);
});

test('walks ease in and out over their first and last 0.15 m and still arrive on time', () => {
  assert.deepEqual(easeAlong(0, 3), { d: 0, rate: 0 });
  assert.equal(easeAlong(3, 3).d, 3);
  const early = easeAlong(0.05, 3);
  assert.ok(early.d < 0.05 && early.rate < 1);
  const mid = easeAlong(1.5, 3);
  assert.ok(Math.abs(mid.d - 1.5) < 1e-9 && mid.rate > 1);
  let prev = 0;
  for (let s = 0; s <= 3; s += 0.01) { const { d } = easeAlong(s, 3); assert.ok(d >= prev - 1e-12); prev = d; }
  assert.ok(Math.abs(easeAlong(0.15, 3).d - easeAlong(0.1499999, 3).d) < 1e-5);
  const short = easeAlong(0.1, 0.2);
  assert.ok(Math.abs(short.d - 0.1) < 1e-9);
  const r = make([snap, [1, 'scene.path', 'a', { waypoints: [[0, 0, 0], [3, 0, 0]], speed: 1 }]]);
  const tr = buildTracks(r).agents.get('a');
  assert.equal(motionAt(tr, 4.2).arrived, true);
  assert.equal(motionAt(tr, 4.05).arrived, false);
});
