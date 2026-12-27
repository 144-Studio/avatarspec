// What a link may ask of the page: plain numbers inside a range, and nothing else.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asked } from '../../../demo/worlds/runtime/math.js';

test('a number from the address stays in its range, and anything else is ignored', () => {
  assert.equal(asked('1', 0.5, 2), 1);
  assert.equal(asked('1.5', 0.5, 2), 1.5);
  assert.equal(asked('0', 0.5, 2), 0.5);
  assert.equal(asked('100000', 0.5, 2), 2);
  assert.equal(asked('9'.repeat(400), 0.5, 2), 2);
  for (const odd of [null, undefined, '', ' ', '-1', '1e9', 'Infinity', 'NaN', '0x10', '1,5', '1 ', 'big']) assert.equal(asked(odd, 0.5, 2), null, String(odd));
});
