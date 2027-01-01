// Where a steered 3D body goes: it stays in the picture, its feet hold the floor, and the camera agrees with three.js.  node --test tools/3d/test/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { createRoamer } from '../../../demo/3d/roam.js';

const BODIES = {
  polybot: { tall: 1.6, half: 0.42, speed: 0.8, fov: 24, yaw: Math.PI / 12, home: { tall: 2.176, y: 0.896 }, talk: { tall: 0.992, y: 1.232 } },
  understudy: { tall: 1.225, half: 0.36, speed: 0.572, fov: 22, yaw: 0.2, home: { tall: 1.72, y: 0.68, lift: 0.16 }, talk: { tall: 1.72, y: 0.68, lift: 0.16 } },
};
const SHAPES = [1, 1.35, 1.7, 2.4]; // the stage on a phone, a desktop, a tablet, and on its side
const DT = 1 / 60;
const LEFT = { x: -1, y: 0 }, RIGHT = { x: 1, y: 0 }, AWAY = { x: 0, y: -1 }, NEAR = { x: 0, y: 1 }, NONE = { x: 0, y: 0 };
const each = (fn) => { for (const [name, body] of Object.entries(BODIES)) for (const shape of SHAPES) fn(body, shape, `${name} at ${shape}`); };
const run = (r, seconds, shape = 1.35, reduced = false, see = () => {}) => { for (let i = 0; i < seconds / DT; i++) { r.step(DT, shape, reduced); see(r); } return r; };
/** The corners of the body in the picture, by three.js. */
function corners(r, body, shape) {
  const camera = new PerspectiveCamera(body.fov, shape, 0.05, 60), { eye, target } = r.camera;
  camera.position.set(...eye);
  camera.lookAt(...target);
  camera.updateMatrixWorld();
  const w = body.half * 0.7; // a square inside its round footprint, whichever way it faces
  return [[-w, -w], [w, -w], [-w, w], [w, w]].flatMap(([x, z]) => [0, body.tall].map((y) => new Vector3(r.x + x, y, r.z + z).project(camera)));
}

test('each way goes that way for the viewer, and it faces where it goes', () => each((body, shape, name) => {
  const go = (way) => { const r = createRoamer(body); run(r, 2, shape); const a = r.shown; r.point(way); run(r, 0.9, shape); return [r.shown.x - a.x, r.shown.feet - a.feet, r]; };
  // From the walking view, so the view itself doesn't move meanwhile.
  const settled = (way) => { const r = createRoamer(body); r.point(way); run(r, 0.05, shape); r.stop(); run(r, 3, shape); const a = r.shown; r.point(way); run(r, 0.5, shape); return [r.shown.x - a.x, r.shown.feet - a.feet]; };
  for (const [way, axis, sign] of [[LEFT, 0, -1], [RIGHT, 0, 1], [AWAY, 1, 1], [NEAR, 1, -1]]) {
    const moved = settled(way);
    assert.ok(moved[axis] * sign > 0.03, `${name} ${JSON.stringify(way)} ${moved}`);
    assert.ok(Math.abs(moved[1 - axis]) < 0.02, `${name} ${JSON.stringify(way)} ${moved}`);
    const r = go(way)[2], along = Math.atan2(way.x, way.y) + body.yaw;
    assert.ok(Math.abs(Math.sin((r.facing - along) / 2)) < 0.05, `${name} faces ${r.facing}, goes ${along}`);
  }
}));

test('it never leaves the picture, whatever the keys do', () => each((body, shape, name) => {
  const r = createRoamer(body);
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 60; i++) {
    const a = random() * 7;
    r.point(i < 8 ? [LEFT, AWAY, RIGHT, NEAR, LEFT, NEAR, RIGHT, AWAY][i] : { x: Math.cos(a), y: Math.sin(a) });
    run(r, i < 8 ? 6 : random() * 2, shape, false, () => { for (const c of corners(r, body, shape)) assert.ok(Math.abs(c.x) < 1 && Math.abs(c.y) < 1, `${name}: ${c.x}, ${c.y}`); });
  }
}));

test('a smaller stage brings it back in', () => {
  const body = BODIES.polybot, r = createRoamer(body);
  r.point(RIGHT);
  run(r, 6, 2.4);
  r.point(NONE);
  run(r, 1, 1);
  for (const c of corners(r, body, 1)) assert.ok(Math.abs(c.x) < 1);
});

test('the feet hold the floor: it moves only the way it faces, as far as its legs say', () => each((body, shape, name) => {
  const r = createRoamer(body);
  let last = [0, 0], sideways = 0, legs = 0, path = 0;
  for (const way of [RIGHT, LEFT, AWAY, NEAR, { x: 0.7, y: 0.7 }, NONE]) {
    r.point(way);
    run(r, 0.8, shape, false, () => {
      const [dx, dz] = [r.x - last[0], r.z - last[1]];
      sideways += Math.abs(dx * Math.cos(r.facing) - dz * Math.sin(r.facing));
      path += Math.hypot(dx, dz);
      legs += r.speed * DT;
      last = [r.x, r.z];
    });
  }
  assert.ok(Math.abs(path - legs) < 1e-6, `${name}: ${path} m, legs ${legs} m`);
  if (shape > 1) assert.ok(sideways / path < 0.06, `${name}: ${sideways} of ${path} m sideways`);
}));

test('it starts and stops smoothly, and stands against the edge', () => {
  const r = createRoamer(BODIES.polybot);
  let last = 0;
  const smooth = () => { assert.ok(Math.abs(r.speed - last) < 0.17, `${last} to ${r.speed}`); last = r.speed; };
  r.point(NEAR);
  run(r, 0.5, 2.4, false, smooth);
  assert.ok(r.moving && r.speed > 0.9);
  r.point(NONE);
  run(r, 1, 2.4, false, smooth);
  assert.ok(!r.moving && r.speed === 0);
  r.point(RIGHT);
  run(r, 9, 2.4);
  assert.ok(!r.moving, 'no walking on the spot');
  assert.ok(Math.abs(r.facing - Math.PI / 2 - BODIES.polybot.yaw) < 0.05, 'it still faces that way');
});

test('a tap sends it to that place on the floor', () => each((body, shape, name) => {
  for (const [x, y] of [[0.3, -0.5], [-0.3, -0.45], [0.1, -0.2], [0, 0.9]]) {
    const r = createRoamer(body);
    r.point(LEFT);
    run(r, 0.3, shape);
    r.point(NONE);
    run(r, 3, shape);
    r.go(x, y);
    run(r, 12, shape);
    assert.ok(!r.moving && r.speed === 0, name);
    if (y < 0) assert.ok(Math.hypot(r.shown.x - x, r.shown.feet - y) < 0.06, `${name}: tapped ${x}, ${y}, stands at ${r.shown.x}, ${r.shown.feet}`);
    for (const c of corners(r, body, shape)) assert.ok(Math.abs(c.x) < 1 && Math.abs(c.y) < 1);
  }
}));

test('it knows a tap on itself', () => {
  const r = createRoamer(BODIES.polybot).step(DT, 1.35);
  assert.ok(r.covers(0, 0) && !r.covers(0.9, 0) && !r.covers(0, -0.95));
});

test('its round goes round and never slides along the edge', () => each((body, shape, name) => {
  const r = createRoamer(body);
  r.stroll();
  let turned = 0, last = null, slow = 0;
  run(r, 2, shape);
  run(r, 30, shape, false, () => { if (last !== null) turned += Math.atan2(Math.sin(r.facing - last), Math.cos(r.facing - last)); last = r.facing; if (!r.moving) slow++; });
  assert.ok(Math.abs(turned) > 4 * Math.PI, `${name} turned ${turned}`);
  assert.equal(slow, 0, name);
  r.point(LEFT);
  assert.ok(!r.strolling);
}));

test('turning by hand stays; after a walk it turns to you when asked', () => {
  const r = createRoamer(BODIES.polybot);
  r.turn(1);
  r.attend();
  run(r, 1);
  assert.equal(r.facing, 1);
  r.turn(r.heading + 0.5, true);
  r.turn(r.heading + 0.5, true);
  run(r, 2);
  assert.ok(Math.abs(r.facing - 2) < 0.01);
  r.point(AWAY);
  run(r, 1);
  r.point(NONE);
  run(r, 1);
  r.attend();
  run(r, 2);
  assert.ok(Math.abs(r.facing) < 0.01);
});

test('reduced motion: steps with pauses, and no walk', () => {
  const r = createRoamer(BODIES.understudy);
  const places = new Set();
  r.point(RIGHT);
  run(r, 1, 2.4, true, () => { assert.ok(!r.moving && r.speed === 0); places.add(r.x.toFixed(4)); });
  assert.equal(places.size, 3, 'at once, then one each 0.35 s');
  r.point(NONE);
  run(r, 1, 2.4, true);
  assert.ok(places.has(r.x.toFixed(4)));
  r.go(-0.3, -0.5);
  run(r, 5, 2.4, true);
  assert.ok(Math.abs(r.shown.x + 0.3) < 0.02);
});

test('before it walks, the view is the one its page had', () => {
  const r = createRoamer(BODIES.polybot).step(DT, 1.35), far = 2.176 / (2 * Math.tan(Math.PI / 15));
  const want = [Math.sin(Math.PI / 12) * far, 0.896, Math.cos(Math.PI / 12) * far];
  r.camera.eye.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-9));
});
