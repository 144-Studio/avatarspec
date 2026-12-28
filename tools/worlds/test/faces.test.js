// The faces on the block heads are the talking gallery's own, and have a picture for every mouth their set asks for.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SETS } from '../../../voice/mouth.js';
import { faces } from '../faces.mjs';

test('the faces match the gallery and have every mouth they need', () => {
  const all = faces();
  assert.ok(all.length > 0);
  for (const [name, wanted, held] of all) {
    assert.ok(wanted === held, `${name} is out of date: run node tools/worlds/faces.mjs`);
    const { set, mouths } = JSON.parse(held);
    for (const shape of Object.values(SETS[set])) assert.ok(mouths[shape]?.length, `${name} has no ${shape}`);
  }
});
