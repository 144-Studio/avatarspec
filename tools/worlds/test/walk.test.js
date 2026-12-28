// The walking checks, without a browser: replay the recorded file at 60 frames a second and measure it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { record } from '../record.mjs';
import * as walk from '../scripts/courtyard-walk.mjs';
import { COURTYARD } from '../../../demo/worlds/stages/block/place.js';
import { openPerformance } from '../../../demo/worlds/runtime/performance.js';
import { createGait, GAIT } from '../../../demo/worlds/runtime/gait.js';
import { hipHeight, twoBone } from '../../../demo/worlds/runtime/ik.js';
import { angleDelta } from '../../../demo/worlds/runtime/math.js';
import { createWorld, WALK } from '../../../demo/worlds/runtime/world.js';

const { text } = record(COURTYARD, walk, 'courtyard-walk');
const show = openPerformance(text);
const DT = 1 / 60;
const ANKLE = 0.075;
const HIP = 0.52;

test('the same script gives the same file', () => {
  assert.equal(record(COURTYARD, walk, 'courtyard-walk').text, text);
});

test('every scripted walk is accepted and ends', () => {
  const asked = show.events.filter((e) => e.type === 'act.intent');
  const answers = show.events.filter((e) => e.type === 'act.result');
  const bad = answers.filter((e) => ['refused', 'failed', 'cancelled'].includes(e.data.status));
  assert.deepEqual(bad, []);
  for (const i of asked) assert.ok(answers.some((r) => r.agent === i.agent && r.data.id === i.data.id && r.data.status === 'done'), `${i.agent} ${i.data.verb} ${JSON.stringify(i.data.target)} at ${i.at} ms never ended`);
});

test('nobody passes through anybody or anything', () => {
  let closest = Infinity;
  let wall = Infinity;
  const world = createWorld(COURTYARD);
  for (let t = 0; t <= show.duration; t += DT) {
    const at = show.agents.map((a) => ({ a, ...show.poseAt(a, t) }));
    for (let i = 0; i < at.length; i += 1) {
      wall = Math.min(wall, world.gap(at[i].x, at[i].z));
      for (let j = i + 1; j < at.length; j += 1) closest = Math.min(closest, Math.hypot(at[i].x - at[j].x, at[i].z - at[j].z));
    }
  }
  console.log(`  closest two bodies: ${closest.toFixed(3)} m; closest to a wall: ${wall.toFixed(3)} m`);
  assert.ok(closest > WALK.radius * 2 - 0.02);
  assert.ok(wall > 0.26);
});

test('planted feet do not slide, with the leg solved', () => {
  let worst = 0;
  let stretched = 0;
  let steps = 0;
  for (const agent of show.agents) {
    const gait = createGait();
    const held = { left: null, right: null };
    for (let t = 0; t <= show.duration; t += DT) {
      const root = show.poseAt(agent, t);
      const feet = gait.update(root, DT);
      steps += gait.landings.length;
      const ankles = { left: gait.ankle('left', ANKLE), right: gait.ankle('right', ANKLE) };
      const hips = {};
      for (const [side, s] of [['left', 1], ['right', -1]]) hips[side] = { x: root.x + Math.cos(root.yaw) * GAIT.hipWidth * s, z: root.z - Math.sin(root.yaw) * GAIT.hipWidth * s };
      const y = hipHeight(HIP, hips, ankles, GAIT.legLength * 0.999);
      for (const side of ['left', 'right']) {
        const f = feet[side];
        const solved = twoBone({ ...hips[side], y }, ankles[side], GAIT.legLength / 2, GAIT.legLength / 2, { x: Math.sin(root.yaw), y: 0, z: Math.cos(root.yaw) });
        const miss = Math.hypot(solved.end.x - ankles[side].x, solved.end.y - ankles[side].y, solved.end.z - ankles[side].z);
        stretched = Math.max(stretched, miss);
        if (!f.planted) { held[side] = null; continue; }
        // The drawn toe: the solved ankle, less the roll. It should stay where the foot landed.
        const toe = { x: f.x + (solved.end.x - ankles[side].x), z: f.z + (solved.end.z - ankles[side].z) };
        if (!held[side]) held[side] = toe;
        worst = Math.max(worst, Math.hypot(toe.x - held[side].x, toe.z - held[side].z));
      }
    }
  }
  console.log(`  worst slide: ${(worst * 100).toFixed(2)} cm; worst reach error: ${(stretched * 100).toFixed(2)} cm; ${steps} steps`);
  assert.ok(steps > 200);
  assert.ok(worst < 0.02);
});

test('short legs keep up with somebody who turns right round while setting off', () => {
  const world = createWorld(COURTYARD);
  for (const leg of [0.21, 0.3, 0.46]) for (const [i, yaw] of [0, 1, 2, 2.6, 3.1, -2.6, -1.5].entries()) {
    const body = world.addBody(`b${leg}-${i}`, { x: -6 + i * 1.6, z: 2, yaw, speed: 0.85 });
    const settings = { legLength: leg, hipWidth: 0.1, swing: 0.17 + leg * 0.26, support: 0.06, restError: 0.03 + leg * 0.04, footLift: leg * 0.17 };
    const gait = createGait(settings);
    world.intend(body.id, { verb: 'go-to', target: { x: body.x, z: -1 } });
    let far = 0;
    for (let n = 0; n < 150; n += 1) {
      world.step();
      const feet = gait.update(body, DT);
      for (const [side, s] of [['left', 1], ['right', -1]]) if (feet[side].planted) far = Math.max(far, Math.hypot(feet[side].x - body.x - Math.cos(body.yaw) * 0.1 * s, feet[side].z - body.z + Math.sin(body.yaw) * 0.1 * s));
    }
    assert.ok(far < leg * 1.12, `legs of ${leg} m, facing ${yaw}: a planted foot is ${far.toFixed(2)} m from its hip`);
    world.bodies.delete(body.id);
  }
});

test('people who talk stand at talking distance and face each other', () => {
  const pairs = [['nova', 'echo', 2], ['juniper', 'quill', 13], ['nova', 'moss', 28], ['scout', 'juniper', 32], ['echo', 'quill', 36]];
  for (const [a, b, t] of pairs) {
    const p = show.poseAt(a, t);
    const q = show.poseAt(b, t);
    const d = Math.hypot(p.x - q.x, p.z - q.z);
    const offA = Math.abs(angleDelta(p.yaw, Math.atan2(q.x - p.x, q.z - p.z)));
    const offB = Math.abs(angleDelta(q.yaw, Math.atan2(p.x - q.x, p.z - q.z)));
    console.log(`  ${a}, ${b} at ${t} s: ${d.toFixed(2)} m apart, off by ${offA.toFixed(2)} and ${offB.toFixed(2)} rad`);
    assert.ok(d > 0.9 && d < 1.7, `${a} and ${b} are ${d.toFixed(2)} m apart`);
    // They stand open to the audience, so the eyes and head do the rest: no further round than a neck is comfortable.
    assert.ok(offA < 1.05 && offB < 1.05, `${a} and ${b} do not face each other`);
  }
});

test('playback matches what the world did, rests included', () => {
  const worst = { d: 0, yaw: 0 };
  record(COURTYARD, walk, 'courtyard-walk', (world) => {
    for (const body of world.bodies.values()) {
      const p = show.poseAt(body.id, world.time);
      worst.d = Math.max(worst.d, Math.hypot(p.x - body.x, p.z - body.z));
      worst.yaw = Math.max(worst.yaw, Math.abs(angleDelta(p.yaw, body.yaw)));
    }
  });
  console.log(`  playback is off by at most ${(worst.d * 100).toFixed(1)} cm and ${worst.yaw.toFixed(3)} rad`);
  assert.ok(worst.d < 0.02 && worst.yaw < 0.05);
});

test('nothing starts or stops dead', () => {
  let jump = 0;
  for (const agent of show.agents) {
    let was = null;
    for (let t = 0; t <= show.duration; t += DT) {
      const p = show.poseAt(agent, t);
      if (was) jump = Math.max(jump, Math.hypot(p.vx - was.vx, p.vz - was.vz) / DT);
      was = { vx: p.vx, vz: p.vz };
    }
  }
  console.log(`  hardest acceleration: ${jump.toFixed(1)} m/s2`);
  assert.ok(jump < 9);
});

test('the recording loops: everyone ends where they began', () => {
  for (const agent of show.agents) {
    const a = show.poseAt(agent, 0);
    const b = show.poseAt(agent, show.duration);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.08, `${agent} ends ${Math.hypot(a.x - b.x, a.z - b.z).toFixed(2)} m away`);
    assert.ok(Math.abs(angleDelta(a.yaw, b.yaw)) < 0.1, `${agent} ends turned away`);
  }
});

test('the world refuses what cannot be done, and a body lives on without a mind', () => {
  const events = [];
  const world = createWorld(COURTYARD, { onEvent: (e) => events.push(e) });
  world.addBody('a', { x: 0, z: 0 });
  world.intend('a', { id: '1', verb: 'go-to', target: { x: -3.7, z: -2.3 } });
  world.intend('a', { id: '2', verb: 'fly' });
  world.intend('a', { id: '3', verb: 'go-to', target: 'agent:nobody' });
  const results = events.filter((e) => e.type === 'act.result').map((e) => [e.data.id, e.data.status, e.data.reason]);
  assert.deepEqual(results, [['1', 'refused', 'no-way-there'], ['2', 'refused', 'unknown-verb'], ['3', 'refused', 'no-such-target']]);
  world.intend('a', { id: '4', verb: 'go-to', target: { x: 2, z: 1 } });
  for (let i = 0; i < 600; i += 1) world.step();
  assert.ok(events.some((e) => e.type === 'act.result' && e.data.id === '4' && e.data.status === 'done'));
});
