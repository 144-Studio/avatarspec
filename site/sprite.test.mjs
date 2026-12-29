import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frameIndex } from '../demo/sprite/atlas.js';

test('a press just after a picture began shows the first frame', () => {
  for (const loops of [true, false]) for (const ms of [-0.1, -16, -200]) assert.equal(frameIndex(ms, 10, 4, loops), 0);
});

test('a clip that loops starts again; any other stays on its last frame', () => {
  assert.deepEqual([0, 99, 100, 399, 400, 950].map((ms) => frameIndex(ms, 10, 4, true)), [0, 0, 1, 3, 0, 1]);
  assert.deepEqual([0, 99, 100, 399, 400, 950].map((ms) => frameIndex(ms, 10, 4, false)), [0, 0, 1, 3, 3, 3]);
});
