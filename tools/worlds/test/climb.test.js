// Climbing out of the picture: shoes over the rail and not through it, feet that stay where they land, and a frame that
// comes to rest. And faces that go with their words.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LANDS, climbing, rocking } from '../../../demo/worlds/stages/block/climb.js';
import { LEVER } from '../../../demo/worlds/stages/block/place.js';
import { planSpeech } from '../../../demo/worlds/runtime/speech.js';

const { picture, objects } = LEVER;
const rail = picture.up - picture.size / 2; // its top

test('each shoe goes over the bottom rail, then stays where it lands', () => {
  for (const side of ['left', 'right']) {
    let crossed = false;
    for (let k = 0; k <= 1; k += 0.002) {
      const f = climbing(k).feet[side];
      if (Math.abs(f.z) < 0.14) { crossed = true; assert.ok(f.y > rail + 0.04, `${side} at ${k.toFixed(3)}: ${f.y.toFixed(2)} m, the rail is ${rail.toFixed(2)} m`); }
      if (k > LANDS[side]) assert.ok(f.y === 0 && f.z === climbing(1).feet[side].z);
    }
    assert.ok(crossed);
  }
});

test('it begins behind the paper, ends where the world says the body stands, and never jumps', () => {
  assert.ok(climbing(0).z < -0.6 && climbing(0).flat === 1 && climbing(0).loose === 0);
  assert.ok(Math.abs(picture.z + climbing(1).z - objects.picture.slots[0].z) < 0.001);
  assert.ok(climbing(1).bow === 0 && climbing(1).hold === 0 && climbing(1).spread === 0);
  const steady = (parts, most) => { for (let k = 0; k < 1; k += 0.002) for (const part of parts) assert.ok(Math.abs(climbing(k + 0.002)[part] - climbing(k)[part]) < most, `${part} jumps at ${k}`); };
  steady(['y', 'z', 'bow', 'hold', 'spread', 'settle'], 0.05);
  steady(['flat', 'loose'], 0.08); // a fade may be quicker than a movement: a tenth of a second
  for (let k = 0; k < 1; k += 0.002) if (climbing(k).flat < 0.97) assert.ok(climbing(k).settle === 1, 'the drawing fades only once it lies on the head, or there are two pairs of eyes');
});

test('the frame rocks a little and stops', () => {
  let most = 0;
  for (let t = 0; t < 3; t += 0.01) most = Math.max(most, Math.abs(rocking(t, 2600)));
  assert.ok(most > 0.01 && most < 0.06, String(most));
  assert.ok(Math.abs(rocking(4.5, 2600)) < 0.001);
});

test('a face goes with its words, and stops when they are cut off', () => {
  const say = (text, cut = null) => { const words = text.split(' ').map((word, i) => ({ word, t: i * 300, d: 260 })); return planSpeech({ id: 'u', cues: [], words }).at((words.length * 300) / 2000, cut).feel; };
  assert.ok(say("It just doesn't like me.").sad > 0.9);
  assert.ok(say("It just doesn't like me.", 0.5).sad < 0.1);
  assert.ok(say("It won't turn!").sad > 0.9 && say("It won't turn!").glad === 0);
  assert.ok(say('Ha! Feet!').glad > 0.9);
  assert.ok(say("So, who's next?").glad > 0.9);
  assert.deepEqual(say('There is a handle here.'), { glad: 0, sad: 0 });
});
