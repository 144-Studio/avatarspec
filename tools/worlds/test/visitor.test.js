// The visitor's body and its camera, without a browser: driven against both places and both recordings.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { COURTYARD, LEVER } from '../../../demo/worlds/stages/block/place.js';
import { CORNER } from '../../../demo/worlds/stages/city/place.js';
import { openPerformance } from '../../../demo/worlds/runtime/performance.js';
import { angleDelta, random } from '../../../demo/worlds/runtime/math.js';
import { createWorld } from '../../../demo/worlds/runtime/world.js';
import { CHASE, PACE, createChase, createVisitor, findRoom, nearest, quicken, toward } from '../../../demo/worlds/visitor.js';

const DT = 1 / 60;
const INTO = Math.PI; // the camera looks into the place, away from the audience
const KEYS = { w: { x: 0, y: -1 }, s: { x: 0, y: 1 }, a: { x: -1, y: 0 }, d: { x: 1, y: 0 } };
const REST = { x: 0, y: 0, run: false };
const open = (name) => openPerformance(readFileSync(new URL(`../../../demo/worlds/performances/${name}.ndjson`, import.meta.url), 'utf8'));
const inPlace = (place, at = { x: 0, z: 1.5 }) => { const { gap } = createWorld(place); return { gap, you: createVisitor(place, gap, at) }; };
const run = (you, seconds, way, heading = INTO, others = []) => { for (let t = 0; t < seconds; t += DT) you.update(DT, { run: false, ...way }, heading, others); };

test('up is away from the camera and right is right on the screen, wherever the camera looks', () => {
  for (const [key, x, z] of [['w', 0, -1], ['s', 0, 1], ['a', -1, 0], ['d', 1, 0]]) {
    const to = toward(KEYS[key], INTO);
    assert.ok(Math.abs(to.x - x) < 1e-9 && Math.abs(to.z - z) < 1e-9, `${key} from the audience's side`);
  }
  for (const heading of [0, 0.7, -2.1, Math.PI / 2]) {
    const ahead = { x: Math.sin(heading), z: Math.cos(heading) };
    const up = toward(KEYS.w, heading);
    const right = toward(KEYS.d, heading);
    assert.ok(Math.abs(up.x - ahead.x) < 1e-9 && Math.abs(up.z - ahead.z) < 1e-9);
    assert.ok(Math.abs(right.x * ahead.x + right.z * ahead.z) < 1e-9, 'right is square to ahead');
    assert.ok(ahead.z * right.x - ahead.x * right.z < 0, 'and on the right hand of somebody looking that way'); // y is up, so right of +z is -x
  }
});

test('each key walks the body its own way', () => {
  for (const [key, axis, sign] of [['w', 'z', -1], ['s', 'z', 1], ['a', 'x', -1], ['d', 'x', 1]]) {
    const { you } = inPlace(COURTYARD);
    const from = { x: you.x, z: you.z };
    run(you, 2.5, KEYS[key]); // S turns right round first
    const moved = { x: you.x - from.x, z: you.z - from.z };
    const other = axis === 'x' ? 'z' : 'x';
    assert.ok(moved[axis] * sign > 1, `${key} went ${moved[axis].toFixed(2)} m`);
    assert.ok(Math.abs(moved[other]) < 0.25, `${key} drifted ${moved[other].toFixed(2)} m sideways`);
  }
});

test('it speeds up, turns and stops smoothly, and Shift runs', () => {
  const { you } = inPlace(COURTYARD, { x: -6, z: 1.5 });
  let before = { speed: 0, yaw: you.yaw };
  let top = 0;
  const watch = (seconds, way) => {
    for (let t = 0; t < seconds; t += DT) {
      you.update(DT, way, INTO, []);
      const speed = Math.hypot(you.vx, you.vz);
      assert.ok(speed - before.speed <= PACE.accelerate * DT + 1e-6, 'never quicker than it may speed up');
      assert.ok(before.speed - speed <= PACE.brake * DT + 1e-6, 'never stops dead');
      assert.ok(Math.abs(angleDelta(before.yaw, you.yaw)) <= PACE.turn * DT + 1e-6, 'never turns on the spot in one frame');
      if (speed > 0.3) assert.ok(Math.abs(angleDelta(you.yaw, Math.atan2(you.vx, you.vz))) < 1e-6, 'it goes the way it faces, so the feet do not slide sideways');
      before = { speed, yaw: you.yaw };
      top = Math.max(top, speed);
    }
  };
  watch(2, { ...KEYS.d, run: false });
  assert.ok(Math.abs(top - PACE.walk) < 0.01, `walks at ${top.toFixed(2)} m/s`);
  watch(2, { ...KEYS.d, run: true });
  assert.ok(Math.abs(top - PACE.run) < 0.01, `runs at ${top.toFixed(2)} m/s`);
  const at = you.x;
  watch(1, REST);
  assert.equal(Math.hypot(you.vx, you.vz), 0, 'stands once the keys are let go');
  assert.ok(you.x - at < 0.45, `and needs ${(you.x - at).toFixed(2)} m to stop from a run`);
  watch(2.5, { ...KEYS.a, run: false }); // right round
  assert.ok(you.x < at, 'turned round and went back');
  const half = inPlace(COURTYARD).you;
  run(half, 2, { x: 0.5, y: 0 });
  assert.ok(Math.abs(Math.hypot(half.vx, half.vz) - PACE.walk / 2) < 0.01, 'a stick pushed halfway walks at half the speed');
});

test('it never leaves the place or enters anything solid, whatever is pressed', () => {
  for (const place of [COURTYARD, LEVER, CORNER]) {
    const { gap, you } = inPlace(place, findRoom(place, createWorld(place).gap, [], [{ x: 0, z: 1.5 }]));
    const rand = random(7);
    let way = REST;
    let heading = INTO;
    let least = Infinity;
    for (let i = 0; i < 60 * 240; i += 1) {
      if (i % 45 === 0) { const a = rand() * Math.PI * 2; way = { x: Math.sin(a), y: Math.cos(a), run: rand() < 0.5 }; heading = INTO + (rand() - 0.5) * 1.8; }
      you.update(DT, way, heading, []);
      least = Math.min(least, gap(you.x, you.z));
      assert.ok(you.x >= place.bounds.x0 && you.x <= place.bounds.x1 && you.z >= place.bounds.z0 && you.z <= place.bounds.z1, `${place.id}: out of the place at ${you.x.toFixed(2)}, ${you.z.toFixed(2)}`);
    }
    assert.ok(least >= PACE.radius - 1e-3, `${place.id}: ${least.toFixed(3)} m from something solid`);
  }
});

test('pushed against a wall it stands, and slides along it when pushed at a slant', () => {
  const { you } = inPlace(COURTYARD, { x: 0, z: 3 });
  run(you, 4, KEYS.s);
  assert.equal(you.z, COURTYARD.bounds.z1);
  assert.ok(Math.hypot(you.vx, you.vz) < 0.01, `no speed for the legs to walk on: ${Math.hypot(you.vx, you.vz).toFixed(3)} m/s`);
  const x = you.x;
  run(you, 2, { x: Math.SQRT1_2, y: Math.SQRT1_2 });
  assert.ok(you.x - x > 0.5 && you.z === COURTYARD.bounds.z1, 'along the edge');
  const tree = inPlace(COURTYARD, { x: -3.4, z: 0 }).you; // at the round planter, a little off its middle
  run(tree, 6, KEYS.w);
  assert.ok(tree.z < -2.6, `round the planter, to z ${tree.z.toFixed(2)}`);
});

test('it never passes through anybody in either recording, and nobody pushes it into a wall', () => {
  for (const [name, place] of [['lever', LEVER], ['corner', CORNER], ['courtyard-walk', COURTYARD]]) {
    const show = open(name);
    const { gap } = createWorld(place);
    const cast = show.header.cast || {};
    const others = (t) => show.agents.filter((a) => cast[a]?.form !== 'picture' || show.last('scene.form', a, t)).map((a) => { const p = show.poseAt(a, t); return { id: a, x: p.x, z: p.z }; });
    const you = createVisitor(place, gap, findRoom(place, gap, others(0), [{ x: 0.2, z: 2 }]));
    const rand = random(3);
    let way = REST;
    let closest = Infinity;
    let wall = Infinity;
    let touched = 0;
    for (let i = 0; i < 60 * 300; i += 1) {
      const t = (i * DT) % show.duration;
      const now = others(t);
      // Mostly straight at whoever is nearest, and sometimes anywhere.
      if (i % 40 === 0) {
        const aim = nearest(you, now, 99);
        const a = rand() < 0.75 && aim ? Math.atan2(aim.x - you.x, aim.z - you.z) : rand() * Math.PI * 2;
        way = { x: Math.sin(a), y: Math.cos(a), run: rand() < 0.5 }; // from a camera looking along INTO, this points along yaw a
      }
      you.update(DT, way, INTO, now);
      if (i && !t) continue; // the recording starts again, and people are somewhere else at once: one step to get out of their way
      for (const o of now) {
        const far = Math.hypot(o.x - you.x, o.z - you.z);
        closest = Math.min(closest, far);
        if (far < PACE.near + 0.02) touched += 1;
      }
      wall = Math.min(wall, gap(you.x, you.z));
      assert.ok(you.x >= place.bounds.x0 && you.x <= place.bounds.x1 && you.z >= place.bounds.z0 && you.z <= place.bounds.z1, `${name}: out of the place`);
    }
    assert.ok(touched > 100, `${name}: it did walk into people (${touched} frames)`);
    assert.ok(closest >= PACE.near - 1e-3, `${name}: ${closest.toFixed(3)} m from somebody`);
    assert.ok(wall >= PACE.radius - 1e-3, `${name}: ${wall.toFixed(3)} m from something solid`);
  }
});

test('somebody who walks into it moves it aside, and it steps rather than slides', () => {
  const { you } = inPlace(COURTYARD, { x: 0, z: 0 });
  let moved = 0;
  for (let i = 0; i < 180; i += 1) {
    const other = { x: -2 + i * DT * 0.95, z: 0.05 }; // walking east, straight through where it stands
    const was = { x: you.x, z: you.z };
    you.update(DT, REST, INTO, [other]);
    assert.ok(Math.hypot(other.x - you.x, other.z - you.z) >= PACE.near - 1e-6);
    const real = Math.hypot(you.x - was.x, you.z - was.z) / DT;
    assert.ok(Math.abs(Math.hypot(you.vx, you.vz) - real) < 1e-6, 'the speed it reports is the speed it has');
    moved += real * DT;
  }
  assert.ok(moved > 0.3, 'it gave way');
});

test('it comes in where there is room', () => {
  const { gap } = createWorld(LEVER);
  const wishes = [{ x: 0.2, z: 2.7 }, { x: -1.6, z: 2.7 }];
  assert.equal(findRoom(LEVER, gap, [], wishes), wishes[0]);
  assert.equal(findRoom(LEVER, gap, [{ x: 0.5, z: 2.5 }], wishes), wishes[1], 'somebody stands on the first');
  const found = findRoom(LEVER, gap, [], [{ x: -3.7, z: -2.3 }]); // inside the planter
  assert.ok(gap(found.x, found.z) >= PACE.radius && Math.hypot(found.x + 3.7, found.z + 2.3) < 1.8, 'the nearest free place');
  assert.equal(nearest({ x: 0, z: 0 }, [{ id: 'a', x: 2, z: 0 }, { id: 'b', x: 0, z: 1 }, { id: 'c', x: 9, z: 9 }]).id, 'b');
  assert.equal(nearest({ x: 0, z: 0 }, [{ id: 'c', x: 9, z: 9 }]), null);
});

test('the camera stays behind, comes round slowly, and never leaves the audience\'s side', () => {
  const { you } = inPlace(COURTYARD, { x: 0, z: 2 });
  const chase = createChase(you);
  let shot = chase.update(DT);
  assert.ok(Math.abs(shot.position[0]) < 1e-6 && Math.abs(shot.position[2] - (2 + CHASE.back)) < 1e-6, 'behind, on the audience\'s side');
  let turned = 0;
  for (let i = 0; i < 60 * 12; i += 1) {
    const key = i < 180 ? KEYS.w : i < 420 ? KEYS.d : KEYS.s;
    const was = shot;
    you.update(DT, { ...key, run: false }, chase.heading, []);
    shot = chase.update(DT);
    const step = Math.abs(angleDelta(was.heading, shot.heading));
    turned = Math.max(turned, Math.abs(angleDelta(INTO, shot.heading)));
    assert.ok(step <= CHASE.drift * DT + 1e-9, 'no swoop');
    assert.ok(Math.hypot(shot.position[0] - was.position[0], shot.position[2] - was.position[2]) < (PACE.run + CHASE.back * CHASE.drift) * DT + 1e-6, 'no jump');
    assert.ok(Math.hypot(shot.target[0] - you.x, shot.target[2] - you.z) < 0.5, 'the body stays in the picture');
    if (i === 179) assert.ok(turned < 1e-6, 'walking straight in does not turn it');
    // Whatever it has turned to, the key still means the same thing on the screen.
    if (i > 240 && i < 420) assert.ok(you.vx * -Math.cos(shot.heading) + you.vz * Math.sin(shot.heading) > 0.5, 'D goes right on the screen');
  }
  assert.ok(turned > 0.3 && turned <= CHASE.most + 1e-9, `turned ${turned.toFixed(2)} rad at most`);
  assert.equal(chase.update(DT, { aspect: 0.5 }).fov, CHASE.lens[1], 'a wider lens for a tall picture');
});

test('with reduced motion the camera stands still, and cuts when the body walks off', () => {
  const { you } = inPlace(COURTYARD, { x: 0, z: 2 });
  const chase = createChase(you);
  const first = chase.update(DT, { calm: true });
  let cuts = 0;
  let was = first;
  for (let i = 0; i < 60 * 6; i += 1) {
    you.update(DT, { ...KEYS.d, run: false }, chase.heading, []);
    const shot = chase.update(DT, { calm: true });
    const moved = Math.hypot(shot.position[0] - was.position[0], shot.position[2] - was.position[2]);
    if (moved > 0) { cuts += 1; assert.ok(moved > CHASE.still[0] - 0.1, 'a cut, not a move'); }
    assert.equal(shot.heading, INTO, 'it never turns');
    was = shot;
  }
  assert.ok(cuts >= 2 && cuts <= 3, `${cuts} cuts in 6 seconds of walking`);
  assert.ok(Math.abs(you.x - was.target[0]) <= CHASE.still[0] + 0.05, 'the body is still in the picture');
});

test('with reduced motion the body never leaves the picture, however narrow it is', () => {
  for (const aspect of [0.55, 0.7, 0.9, 1, 4 / 3, 16 / 9]) for (const first of [KEYS.w, KEYS.s, null]) for (const side of [KEYS.a, KEYS.d]) {
    const you = createVisitor({ bounds: { x0: -50, x1: 50, z0: -50, z1: 50 } }, () => 50, { x: 0, z: 0 });
    const chase = createChase(you);
    let most = 0;
    let cuts = 0;
    let was = chase.update(DT, { calm: true, aspect });
    for (let i = 0; i < 60 * 8; i += 1) {
      you.update(DT, { ...(first && i < 80 ? first : side), run: i > 300 }, chase.heading, []);
      const shot = chase.update(DT, { calm: true, aspect });
      if (shot.position[0] !== was.position[0] || shot.position[2] !== was.position[2]) cuts += 1;
      was = shot;
      // The body's sides as the camera sees them: 1 is the edge of the picture.
      const look = [0, 1, 2].map((k) => shot.target[k] - shot.position[k]);
      const far = Math.hypot(...look);
      const ahead = ((you.x - shot.position[0]) * look[0] + (0.9 - shot.position[1]) * look[1] + (you.z - shot.position[2]) * look[2]) / far;
      const across = Math.abs(you.x - shot.position[0]) + 0.3;
      most = Math.max(most, across / (ahead * Math.tan((shot.fov * Math.PI) / 360) * aspect));
    }
    assert.ok(most < 1, `aspect ${aspect.toFixed(2)}: ${most.toFixed(2)} of the way to the edge`);
    assert.ok(cuts >= 2 && cuts < 20, `aspect ${aspect.toFixed(2)}: ${cuts} cuts`);
  }
});

test('a faster body takes quicker steps, and a stroll keeps the planner\'s own time', () => {
  const gait = { settings: { swing: 0.27, support: 0.07 } };
  quicken(gait, 0.4);
  assert.deepEqual(gait.settings, { swing: 0.27, support: 0.07 });
  quicken(gait, PACE.beat * 2);
  assert.ok(Math.abs(gait.settings.swing - 0.135) < 1e-9 && Math.abs(gait.settings.support - 0.035) < 1e-9);
  quicken(gait, 0);
  assert.deepEqual(gait.settings, { swing: 0.27, support: 0.07 }, 'and back');
  quicken(undefined, 1); // a body without a planner
});
