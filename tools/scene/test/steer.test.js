// The shared steering of the demos (demo/steer.js) and the visitor's own body in the shared space (demo/scene/walker.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { direction, thumb } from '../../../demo/steer.js';
import { createWalker, WALK, RUN } from '../../../demo/scene/walker.js';

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const room = { x: 6, z: 3.5, cols: 12, rows: 7 };
const run = (w, seconds, others = []) => { for (let i = 0; i < Math.round(seconds * 60); i++) w.step(1 / 60, others); };

test('WASD and the arrow keys point the same way, and both at once are no faster', () => {
  assert.deepEqual(direction(new Set(['KeyD'])), { x: 1, y: 0 });
  assert.deepEqual(direction(new Set(['ArrowUp'])), { x: 0, y: -1 });
  assert.deepEqual(direction(new Set(['KeyW', 'ArrowUp'])), { x: 0, y: -1 });
  const d = direction(new Set(['KeyS', 'KeyD']));
  near(Math.hypot(d.x, d.y), 1);
});

test('opposite keys cancel, other keys do nothing, and one axis ignores the other', () => {
  assert.deepEqual(direction(new Set(['KeyA', 'ArrowRight'])), { x: 0, y: 0 });
  assert.deepEqual(direction(new Set(['KeyQ'])), { x: 0, y: 0 });
  assert.deepEqual(direction(new Set(['KeyW', 'KeyD']), 'x'), { x: 1, y: 0 });
});

test('a resting thumb stands still, a little push walks, and a full one runs', () => {
  assert.deepEqual(thumb(3, 0, 50), { x: 0, y: 0, run: false });
  const walk = thumb(25, 0, 50);
  near(walk.x, 0.5);
  assert.equal(walk.run, false);
  const far = thumb(0, -500, 50);
  near(far.y, -1);
  assert.equal(far.run, true);
});

test('the visitor walks, runs with Shift, and stops when the keys come up', () => {
  const w = createWalker(room);
  w.point({ x: 1, y: 0, run: false });
  run(w, 1);
  near(w.speed, WALK, 0.01);
  assert.equal(w.facing, 'e');
  w.point({ x: -1, y: 0, run: true });
  run(w, 1);
  near(w.speed, RUN, 0.01);
  assert.equal(w.facing, 'w');
  w.point({ x: 0, y: 0, run: false });
  run(w, 1);
  assert.equal(w.moving, false);
});

test('walls hold the visitor, and its legs stop there', () => {
  const w = createWalker(room);
  w.point({ x: 1, y: 1, run: true });
  run(w, 6);
  near(w.position[0], 11.5);
  near(w.position[2], 6.5);
  assert.equal(w.moving, false);
});

test('a body drawn from the side keeps its side on the way up', () => {
  const w = createWalker(room);
  w.point({ x: -1, y: 0, run: false });
  run(w, 0.5);
  w.point({ x: 0, y: -1, run: false });
  run(w, 0.5);
  assert.equal(w.facing, 'n');
  assert.equal(w.side, 'w');
});

test('the visitor goes where it is sent, and stops beside somebody who stands there', () => {
  const w = createWalker(room);
  w.go(2, 2);
  run(w, 6);
  near(w.position[0], 2, 0.1);
  near(w.position[2], 2, 0.1);
  const other = [6, 0, 2];
  w.go(6, 2);
  run(w, 8, [other]);
  const gap = Math.hypot(w.position[0] - 6, w.position[2] - 2);
  assert.ok(gap > 0.89 && gap < 1, `stopped ${gap} m away`);
  assert.equal(w.step(1 / 60, [other]), false, 'it has stopped trying');
});

test('somebody who walks into the visitor moves it aside, in a corner too', () => {
  for (const [x, z] of [[6, 3.5], [0.5, 0.5], [11.5, 6.5], [0.5, 3.5]]) {
    const w = createWalker({ ...room, x, z });
    for (const at of [[x, 0, z], [x + 0.3, 0, z], [x, 0, z - 0.3]]) {
      w.step(1 / 60, [at]);
      const gap = Math.hypot(w.position[0] - at[0], w.position[2] - at[2]);
      assert.ok(gap > 0.89, `${gap} m from somebody at ${at}`);
      assert.ok(w.position[0] >= 0.5 && w.position[0] <= 11.5 && w.position[2] >= 0.5 && w.position[2] <= 6.5);
    }
  }
});
