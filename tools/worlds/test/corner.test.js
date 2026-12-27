// The street corner: one file for two worlds, four people, and a line that moves on a cue.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { record } from '../record.mjs';
import { speakers } from '../framing.mjs';
import * as corner from '../scripts/corner.mjs';
import { CORNER_SHOTS, CORNER_UPRIGHT } from '../../../demo/worlds/cuts.js';
import { createCamera } from '../../../demo/worlds/shots.js';
import { PerspectiveCamera, Vector3 } from '../../../demo/worlds/vendor/three.core.js';
import { openPerformance } from '../../../demo/worlds/runtime/performance.js';
import { CORNER } from '../../../demo/worlds/stages/city/place.js';

const { text } = record(CORNER, corner, 'corner');
const show = openPerformance(text);
const lines = [...show.voice.utterances.values()];

/** Where a point is in the picture at `t`: across and up, from -1 to 1. */
function place(shots, aspect, t, point) {
  const camera = new PerspectiveCamera(26, aspect, 0.1, 100);
  createCamera(shots, show.duration, shots)(camera, t);
  const { x, y } = new Vector3(...point).project(camera);
  return [x, y];
}

test('the same script gives the same file, nothing is refused, and every line is said to its end', () => {
  assert.equal(record(CORNER, corner, 'corner').text, text);
  assert.deepEqual(show.events.filter((e) => e.type === 'act.result' && e.data.status === 'refused'), []);
  assert.equal(lines.length, Object.keys(corner.VOICES).length);
  for (const u of lines) assert.equal(u.end?.reason, 'completed', u.text);
  for (let i = 1; i < lines.length; i += 1) assert.ok(lines[i].start >= lines[i - 1].end.at, `${lines[i].agent} talks over ${lines[i - 1].agent}`);
});

test('the file says nothing about which world it is for', () => {
  assert.ok(!/\b(blocks?|city|realistic|vrm|glb)\b/i.test(text));
});

test('whoever talks can be seen: face to us, uncovered, big enough, and no cut inside a line', () => {
  for (const [size, least] of [[[1280, 720], 128], [[390, 844], 64]]) {
    for (const r of speakers(show, CORNER_SHOTS, { size, upright: CORNER_UPRIGHT })) {
      const who = `${r.id} at ${r.at} s, ${size.join(' by ')}`;
      assert.ok(r.away <= Math.PI / 4, `${who}: turned ${Math.round((r.away * 180) / Math.PI)} degrees away`);
      assert.ok(r.hidden <= 0.1, `${who}: ${Math.round(r.hidden * 100)}% hidden`);
      assert.ok(!r.out, `${who}: out of the picture`);
      assert.ok(r.pixels >= least, `${who}: the face is ${Math.round(r.pixels)} px`);
      assert.equal(r.cut, null, `${who}: the camera cuts at ${r.cut} s`);
    }
  }
});

test('the line rests on one person from head to feet, both hands up, one on each side of it', () => {
  const [oh] = lines.filter((u) => /i was shorter/i.test(u.text));
  const [from, to] = [oh.start / 1000, oh.end.at / 1000];
  const hands = show.events.filter((e) => e.type === 'scene.gesture' && e.agent === oh.agent).at(-1);
  assert.equal(hands.data.name, 'shrug');
  assert.ok(hands.at < oh.start && hands.at + hands.data.ms - 500 > oh.start + oh.words.at(-1).t - 50, 'the hands stay up while the line rests');
  for (const [shots, aspect, floor] of [[CORNER_SHOTS, 16 / 9, 0.095], [CORNER_UPRIGHT, 390 / 844, 0.17]]) {
    const shot = shots.findLast((s) => s.at <= from);
    assert.ok(shot.whole && shot.who.join() === oh.agent && to - from < 3, 'a wide picture is for a short line');
    for (const t of [from, (from + to) / 2, to]) {
      const { x, z } = show.poseAt(oh.agent, t);
      const [head, feet] = [1.75, 0].map((y) => place(shots, aspect, t, [x, y, z]));
      assert.ok(head[1] < 0.98 && feet[1] > -1 + floor * 2, `head at ${head[1].toFixed(2)}, feet at ${feet[1].toFixed(2)}: the words cover the feet`);
      assert.ok(Math.abs(feet[0]) < 0.2, 'in the middle');
      if (shot.aside) assert.ok(feet[0] - 0.1 > 0.42 * 2 - 1, 'the words end at 42% of the width, left of both feet');
      else assert.ok(floor > 0.16, 'words in the middle need this much floor');
    }
  }
});

test('the cues for the line are there, once each, and in the right order', () => {
  const [out, back] = [/pull it/i, /^and squarer\.$/i].map((words) => lines.filter((u) => words.test(u.text)));
  assert.equal(out.length, 1);
  assert.equal(back.length, 1);
  const [oh] = lines.filter((u) => /i was shorter/i.test(u.text));
  const last = oh.words.at(-1).t;
  const [first] = oh.words;
  const stops = first.t + first.d * 0.4; // corner.js: the line takes 1.5 s and stops here, inside a word
  assert.ok(oh.start + stops - 1500 > out[0].end.at + 100, 'the line waits until it has been asked for');
  assert.ok(oh.cues.some((c) => /^(aa|oh|E|ih|ou)$/.test(c.viseme) && c.weight > 0.6 && stops > c.t + 40 && stops < c.t + c.d - 40), 'the mouth is wide open when the line stops');
  assert.ok(last - oh.words.at(-2).t > 700 && oh.end.at - oh.start - last > 400, 'there is time to rest inside the sentence, and a word left for the other side');
  assert.ok(back[0].start > oh.end.at, 'the sentence is finished before anybody asks for the line back');
});
