// How sharp the picture is drawn, for screens and machines of different speeds.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPace } from '../../../demo/worlds/view.js';

/** Runs for some seconds: cost(scale) is how long a frame takes. Returns the scale at the end and the least it was. */
function run(pace, seconds, cost) {
  let least = 1;
  for (let t = 0; t < seconds * 1000;) { const ms = cost(pace.scale); t += ms; pace.tick(ms); least = Math.min(least, pace.scale); }
  return [pace.scale, least];
}

test('a screen that keeps up is always drawn sharp', () => {
  assert.deepEqual(run(createPace(), 20, () => 16.7), [1, 1]);
  assert.deepEqual(run(createPace(), 20, () => 8.3), [1, 1]);
});

test('a screen of 50 or 30 pictures a second is sharp again within seconds, and stays so', () => {
  for (const ms of [20, 33.3]) {
    const pace = createPace();
    assert.equal(run(pace, 6, () => ms)[0], 1, `${ms} ms`);
    assert.deepEqual(run(pace, 60, () => ms), [1, 1], `${ms} ms, after that`);
  }
});

test('a machine that is faster with less to draw gets less', () => {
  const [scale] = run(createPace(), 15, (s) => (s > 0.7 ? 33.3 : 16.7));
  assert.ok(scale < 0.7, `${scale}`);
});

test('a machine that is slow whatever it draws stays at the least, so the page can give up on it', () => {
  assert.equal(run(createPace(), 30, () => 60)[0], 0.5);
});
