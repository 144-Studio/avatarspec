// Whoever a shot is about can be seen: in the picture, not behind anybody, face toward the camera.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { record } from '../record.mjs';
import { measure } from '../framing.mjs';
import * as walk from '../scripts/courtyard-walk.mjs';
import { SHOTS } from '../../../demo/worlds/cuts.js';
import { openPerformance } from '../../../demo/worlds/runtime/performance.js';
import { createWorld } from '../../../demo/worlds/runtime/world.js';
import { COURTYARD } from '../../../demo/worlds/stages/block/place.js';

const degrees = (r) => Math.round((r * 180) / Math.PI);

test('the people a shot is about show their faces, and nobody hides them', () => {
  const rows = measure(openPerformance(record(COURTYARD, walk, 'courtyard-walk').text), SHOTS);
  const worst = Math.max(...rows.map((r) => r.away));
  console.log(`  ${SHOTS.length} shots; the face turned furthest away: ${degrees(worst)} degrees`);
  for (const r of rows) {
    const who = `${r.id} at ${r.at} s`;
    assert.ok(degrees(r.away) <= 60, `${who} is turned ${degrees(r.away)} degrees away`);
    assert.ok(r.hidden <= 0.1, `${who} is hidden ${Math.round(r.hidden * 100)}% of the time`);
    assert.equal(r.lens, 0, `somebody walks through the camera during the shot at ${r.at} s`);
    assert.ok(r.out <= 0.1, `${who} is out of the picture ${Math.round(r.out * 100)}% of the time`);
  }
});

test('captions change on the cuts, or inside a shot, never just after one', () => {
  for (const [t] of walk.NOTES) for (const { at } of SHOTS) if (at) assert.ok(t <= at - 0.5 || t === at || t >= at + 0.8, `the caption at ${t} s trails the cut at ${at} s`);
});

test('with an audience, somebody who walks over stands beside you and open to it', () => {
  for (const [x, z] of [[0, 3], [0, -2], [3, 0.5]]) {
    const world = createWorld(COURTYARD);
    world.addBody('host', { x: 0, z: 0.5 });
    const guest = world.addBody('guest', { x, z });
    world.intend('guest', { verb: 'go-to', target: 'agent:host' });
    for (let i = 0; i < 900; i += 1) world.step();
    assert.ok(Math.abs(guest.z - 0.5) < 0.7, `from ${x}, ${z}: stands ${(guest.z - 0.5).toFixed(2)} m in front or behind`);
    assert.ok(Math.abs(guest.yaw) < 1.3, `from ${x}, ${z}: turned ${guest.yaw.toFixed(2)} from the audience`);
  }
});
