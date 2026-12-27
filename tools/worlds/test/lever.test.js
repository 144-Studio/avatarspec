// The scene with the machine that needs two: talk, turns, mouths, the shared machine, and a world whose minds are gone.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { record } from '../record.mjs';
import { speakers } from '../framing.mjs';
import * as lever from '../scripts/lever.mjs';
import { LEVER_SHOTS, LEVER_UPRIGHT, followTalk } from '../../../demo/worlds/cuts.js';
import { openPerformance } from '../../../demo/worlds/runtime/performance.js';
import { planSpeech } from '../../../demo/worlds/runtime/speech.js';
import { createWorld } from '../../../demo/worlds/runtime/world.js';
import { LEVER } from '../../../demo/worlds/stages/block/place.js';
import { SETS, drawnTrack } from '../../../voice/mouth.js';

const { text } = record(LEVER, lever, 'lever');
const show = openPerformance(text);
const lines = [...show.voice.utterances.values()];
const of = (type, agent) => show.events.filter((e) => e.type === type && (!agent || e.agent === agent));

test('the same script gives the same file, and nothing asked for is refused', () => {
  assert.equal(record(LEVER, lever, 'lever').text, text);
  assert.deepEqual(of('act.result').filter((e) => e.data.status === 'refused'), []);
});

test('whoever talks can be seen: face to us, uncovered, at least 128 screen pixels, and no cut inside a line', () => {
  for (const [size, least] of [[[1280, 720], 128], [[390, 844], 64]]) { // a phone has at least two screen pixels to each of these
    const rows = speakers(show, LEVER_SHOTS, { size, upright: LEVER_UPRIGHT });
    assert.equal(rows.length, 10);
    for (const r of rows) {
      const who = `${r.id} at ${r.at} s, ${size.join(' by ')}`;
      assert.ok(r.away <= Math.PI / 4, `${who}: turned ${Math.round((r.away * 180) / Math.PI)} degrees away`);
      assert.ok(r.hidden <= 0.1, `${who}: ${Math.round(r.hidden * 100)}% hidden`);
      assert.ok(!r.out, `${who}: out of the picture`);
      assert.ok(r.pixels >= least, `${who}: the face is ${Math.round(r.pixels)} px`);
      assert.equal(r.cut, null, `${who}: the camera cuts at ${r.cut} s`);
    }
  }
});

test('they take turns: one voice at a time, and the one cut off stops as the other begins', () => {
  for (let i = 1; i < lines.length; i += 1) assert.ok(lines[i].start >= lines[i - 1].end.at, `${lines[i].agent} talks over ${lines[i - 1].agent}`);
  const cut = lines.filter((u) => u.end.reason === 'interrupted');
  assert.equal(cut.length, 1);
  assert.equal(lines[lines.indexOf(cut[0]) + 1].start, cut[0].end.at);
});

test('lips close for p, b and m, and every mouth is shut in silence', () => {
  let made = 0;
  let all = 0;
  for (const u of lines) {
    const plan = planSpeech(u);
    const open = (t, cut) => { const { weights } = plan.at(t, cut); return Object.entries(weights).reduce((s, [v, w]) => s + (v === 'PP' ? 0 : w), 0); };
    for (const c of u.cues.filter((q) => q.viseme === 'PP' && u.start + q.t < u.end.at)) {
      all += 1;
      let shut = false;
      for (let t = c.t - 80; t <= c.t + 80; t += 10) { const { weights } = plan.at(t / 1000); if ((weights.PP || 0) > 0.8 && open(t / 1000) < 0.12) shut = true; }
      if (shut) made += 1;
    }
    const end = (u.end.at - u.start) / 1000;
    assert.ok(open(end + 0.15, u.end.reason === 'interrupted' ? u.end.heard / 1000 : null) < 0.02, `${u.id} is still open 150 ms after its end`);
  }
  console.log(`  ${made} of ${all} closures seen`);
  assert.ok(all >= 10 && made / all >= 0.85);
});

test('drawn mouths hold each shape for at least 80 ms', () => {
  for (const u of lines) for (const set of Object.keys(SETS)) {
    const track = drawnTrack(u.cues, set);
    for (let i = 1; i < track.length; i += 1) assert.ok(track[i].t - track[i - 1].t >= 79, `${set}: ${track[i].t - track[i - 1].t} ms at ${track[i].t} in ${u.id}`);
  }
});

test('one person cannot turn the machine, two can, and only then does the picture wake up', () => {
  const failed = of('act.result').filter((e) => e.data.reason === 'needs-two');
  assert.ok(failed.length >= 1 && failed.every((e) => e.agent === 'nova'));
  const wound = of('scene.event').find((e) => e.data.name === 'wound');
  assert.equal(show.thingAt('machine', failed[0].at / 1000).wound, 0);
  assert.equal(show.thingAt('machine', wound.at / 1000 + 0.2).wound, 1);
  for (const agent of ['nova', 'moss']) assert.ok(of('scene.hold', agent).some((e) => e.data.on && e.at < wound.at));
  assert.ok(of('scene.form', 'scout')[0].at > wound.at);
  const world = createWorld(LEVER);
  world.addBody('scout', { ...LEVER.objects.picture.slots[0], form: 'picture' });
  world.intend('scout', { id: 'a', verb: 'use', target: 'obj:picture' });
  world.intend('scout', { id: 'b', verb: 'go-to', target: 'spot:middle' });
  assert.deepEqual(world.take('scout').map((m) => m.data.reason), ['not-yet', 'only-a-picture']);
});

test('it stands up in the middle of a sentence, and never stops talking', () => {
  const [stand] = of('scene.form', 'scout');
  const u = lines.find((l) => l.agent === 'scout');
  assert.ok(stand.at > u.start + 1000 && stand.at + stand.data.ms < u.end.at, 'the line runs from before it to after it');
  assert.equal(u.end.reason, 'completed');
});

test('pull the plug on every mind and the bodies carry on: walks end, turns stop, lines finish', () => {
  for (const unplug of [2, 8, 21, 27, 30]) {
    const { text: left, world } = record(LEVER, lever, 'unplugged', undefined, { unplug });
    const rest = openPerformance(left);
    assert.ok(!rest.events.some((e) => e.type === 'act.intent' && e.at / 1000 > unplug + 0.02), 'nobody decides anything any more');
    assert.equal(rest.header.cast.find((c) => c.agent === 'scout').form, 'picture', 'the file says who starts flat, even if they never get out');
    for (const body of world.bodies.values()) {
      assert.equal(body.speech, null, `${body.id} never finished its line (unplugged at ${unplug} s)`);
      assert.equal(body.path, null, `${body.id} never got there`);
      assert.equal(body.using, null, `${body.id} still holds the handle`);
      assert.ok(body.speed < 0.01 && body.running.size === 0);
      assert.ok(['body', 'picture'].includes(body.form), `${body.id} is stuck half out`);
    }
  }
});

test('a mind can only say words, and only when nobody else is, unless it means to cut in', () => {
  const events = [];
  const world = createWorld(LEVER, { onEvent: (e) => events.push(e) });
  world.addBody('a', { x: 0, z: 0 });
  world.addBody('b', { x: 1, z: 0 });
  world.intend('a', { id: '1', verb: 'say', args: { text: 'Hello there, how are you today?' } });
  world.intend('b', { id: '2', verb: 'say', args: { text: 'Me too' } });
  world.intend('b', { id: '3', verb: 'say', args: { text: '' } });
  world.intend('b', { id: '4', verb: 'say', args: { text: 'x'.repeat(401) } });
  world.intend('b', { id: '5', verb: 'say', args: { text: 'Wait!', interrupt: true } });
  const answers = events.filter((e) => e.type === 'act.result').map((e) => [e.data.id, e.data.status, e.data.reason]);
  assert.deepEqual(answers, [['1', 'running', undefined], ['2', 'refused', 'someone-is-talking'], ['3', 'refused', 'nothing-to-say'], ['4', 'refused', 'nothing-to-say'], ['1', 'cancelled', 'interrupted'], ['5', 'running', undefined]]);
  assert.equal(events.filter((e) => e.type === 'voice.end').length, 1);
});

test('cameras nobody planned still show whoever is talking', () => {
  for (const upright of [false, true]) {
    const shots = followTalk(show, { upright });
    for (const u of show.voice.utterances.values()) {
      const shot = shots.filter((c) => c.at <= u.start / 1000).at(-1);
      assert.ok(shot.who.includes(u.agent), `${u.agent} is out of the picture at ${u.start} ms`);
    }
  }
});
