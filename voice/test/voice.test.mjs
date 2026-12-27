import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cueAt, drawnTrack, SETS, viseme, VISEMES, VRM5 } from '../mouth.js';
import { readdirSync, readFileSync } from 'node:fs';
import { FORMAT, Performance } from '../performance.js';
import { blinksAt, drawing } from '../face.js';
import { cuesFrom } from '../headtts.js';
import { Listener } from '../listener.js';
import { captionPages, cuesFromSound, cutShort } from '../live.js';
import { MODEL } from '../listener-model.js';
import { quiet, silentHint, sounding } from '../sound.js';

const header = { type: 'performance', format: FORMAT, recording: true };
const start = (at, utterance, extra = {}) => ({ at, type: 'voice.start', agent: 'scout', data: { utterance, ...extra } });
const cues = (at, utterance, list) => ({ at, type: 'voice.cues', agent: 'scout', data: { utterance, cues: list } });
const end = (at, utterance, reason, heard) => ({ at, type: 'voice.end', agent: 'scout', data: { utterance, reason, heard } });
const build = (...frames) => { const p = new Performance(header); frames.forEach((f) => p.add(f)); return p; };

test('every set answers for all 15 visemes, and shuts for sil and PP', () => {
  for (const [name, map] of Object.entries(SETS)) for (const v of VISEMES) assert.ok(map[v], `${name} ${v}`);
  for (const v of VISEMES) assert.ok(VRM5[v], v);
  assert.equal(SETS['shapes-6'].PP, 'closed');
  assert.deepEqual(['viseme_I', 'O', 'U', 'nonsense'].map(viseme), ['ih', 'oh', 'ou', 'sil']);
});

test('a cue lasts for d, or until the next one', () => {
  const list = [{ t: 0, d: 50, viseme: 'aa' }, { t: 100, viseme: 'oh' }, { t: 200, viseme: 'sil' }];
  assert.equal(cueAt(list, 20).viseme, 'aa');
  assert.equal(cueAt(list, 70), null);
  assert.equal(cueAt(list, 199).viseme, 'oh');
  assert.equal(cueAt(list, -1), null);
});

test('drawn mouths hold for 80 ms and never lose a lip closure', () => {
  let seed = 3;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let run = 0; run < 200; run++) {
    const list = [];
    for (let t = 0; t < 3000; t += 20 + Math.floor(rnd() * 120)) list.push({ t, viseme: VISEMES[Math.floor(rnd() * 15)] });
    const drawn = drawnTrack(list, 'shapes-6', { end: 3200 });
    for (let i = 0; i < drawn.length - 1; i++) {
      assert.ok(drawn[i + 1].t - drawn[i].t >= 80, `held ${drawn[i + 1].t - drawn[i].t}`);
      assert.notEqual(drawn[i].shape, drawn[i + 1].shape);
    }
    assert.equal(drawn.at(-1).shape, 'closed');
    for (const c of list.filter((x, i) => x.viseme === 'PP' && (list[i + 1]?.t ?? 0) - x.t >= 60)) {
      assert.ok(drawn.some((d, i) => d.shape === 'closed' && d.t <= c.t + 80 && (drawn[i + 1]?.t ?? Infinity) > c.t - 80), `closure at ${c.t}`);
    }
  }
});

test('quick words between shut lips still open the mouth, and a short pause does not hold it shut', () => {
  // "bubbles and people", as the gallery's voice says it: every sound but one is shorter than the hold.
  let t = 0;
  const line = [['PP', 98], ['aa', 40], ['PP', 111], ['E', 51], ['RR', 58], ['SS', 39], ['E', 32], ['nn', 25], ['DD', 13], ['PP', 105], ['ih', 74], ['PP', 111], ['E', 78], ['RR', 155]].map(([viseme, d]) => { const c = { t, d, viseme, weight: 1 }; t += d; return c; });
  for (const set of Object.keys(SETS)) {
    const drawn = drawnTrack(line, set, { end: t }), shut = [SETS[set].sil, SETS[set].PP];
    const gaps = drawn.map((d, i) => (shut.includes(d.shape) ? (drawn[i + 1]?.t ?? t) - d.t : 0));
    assert.ok(Math.max(...gaps) <= 200, `${set}: shut for ${Math.max(...gaps)} ms`);
    assert.equal(gaps.filter((g) => g > 0).length, 4, `${set}: four closures`);
  }
  const pause = drawnTrack([{ t: 0, d: 200, viseme: 'aa' }, { t: 200, d: 40, viseme: 'sil', weight: 0 }, { t: 240, d: 200, viseme: 'aa' }], 'shapes-6', { end: 440 });
  assert.deepEqual(pause.map((d) => d.shape), ['wide', 'closed']);
  const f = drawnTrack([{ t: 0, d: 200, viseme: 'E' }, { t: 200, d: 50, viseme: 'FF' }, { t: 250, d: 200, viseme: 'oh' }], 'shapes-6', { end: 450 });
  assert.deepEqual(f.map((d) => d.shape), ['open', 'teeth', 'round', 'closed'], 'a short f is seen');
});

test('only voice.end stops the mouth: the user speaking does not', () => {
  const p = build(start(0, 'u1'), cues(0, 'u1', [{ t: 0, viseme: 'aa' }]), { at: 500, type: 'voice.input', agent: 'scout', data: { speaking: true } });
  assert.deepEqual([p.at('scout', 600).viseme, p.at('scout', 600).userSpeaking], ['aa', true]);
  p.add(end(700, 'u1', 'interrupted', 690));
  assert.equal(p.at('scout', 699).viseme, 'aa');
  assert.equal(p.at('scout', 700).viseme, 'sil');
  assert.equal(p.at('scout', 700).ended.heard, 690);
});

test('cues after the end are dropped, and an utterance id is never reused', () => {
  const p = build(start(0, 'u1'), end(300, 'u1', 'interrupted'));
  assert.equal(p.add(cues(310, 'u1', [{ t: 320, viseme: 'aa' }])), false);
  assert.equal(p.frames.length, 2);
  assert.equal(p.at('scout', 400).ended.heard, 300);
  assert.throws(() => p.add(start(500, 'u1')), /already used/);
});

test('a stall stops the mouth clock until the sound moves again', () => {
  const clock = (at, position, playing) => ({ at, type: 'voice.clock', agent: 'scout', data: { utterance: 'u1', position, playing } });
  const p = build(start(1000, 'u1'), clock(1200, 200, false), clock(1700, 200, true));
  assert.deepEqual([1100, 1500, 1800].map((t) => p.at('scout', t).position), [100, 200, 300]);
});

test('captions are cut where the listener stopped hearing', () => {
  const words = ['one', 'two', 'three'].map((word, i) => ({ t: i * 300, d: 250, word }));
  const p = build(start(0, 'u1'), cues(0, 'u1', words), end(500, 'u1', 'interrupted', 480));
  assert.equal(p.caption('scout', 350).now, 1);
  assert.deepEqual(p.caption('scout', 600).words.map((w) => w.word), ['one', 'two']);
});

test('a saved file replays exactly', () => {
  const p = build(start(0, 'u1'), cues(0, 'u1', [{ t: 0, viseme: 'E' }, { t: 90, viseme: 'PP' }, { t: 160, viseme: 'oh', weight: 0.6 }]), end(400, 'u1', 'completed', 400));
  const q = Performance.parse(p.toString());
  for (let t = 0; t < 500; t += 7) {
    const [a, b] = [p, q].map((x) => { const { utterance, ...rest } = x.at('scout', t); return { ...rest, id: utterance.id }; });
    assert.deepEqual(a, b);
  }
  assert.equal(p.toString(), q.toString());
});

test('bad files are refused, unknown frames are kept', () => {
  assert.throws(() => Performance.parse(''), /empty/);
  assert.throws(() => Performance.parse('{"type":"performance","format":"other"}'), /not a performance/);
  assert.throws(() => build(start(100, 'u1'), end(50, 'u1', 'completed')), /time order/);
  assert.throws(() => build(start(0, 'u1'), cues(0, 'u1', [{ t: -5, viseme: 'aa' }])), /cue/);
  assert.equal(build({ at: 0, type: 'act.intent', agent: 'scout', data: {} }).frames.length, 1);
});

test('HeadTTS timings: a p or b shuts before its sound, and words keep their punctuation', () => {
  const samples = new Float32Array(24000).map((_, i) => (i < 12000 ? 0.5 : 0.05) * Math.sin(i / 10));
  const { cues, text } = cuesFrom({ visemes: ['aa', 'PP', 'O'], vtimes: [0, 400, 500], vdurations: [400, 100, 400], phonemes: ['a', 'b', 'o'], words: ['Ab', ', ', 'oh '], wtimes: [0, 480, 500], wdurations: [480, 20, 400] }, samples, 24000);
  assert.deepEqual(cues.filter((c) => c.viseme).map((c) => [c.t, c.viseme]), [[0, 'aa'], [340, 'PP'], [460, 'oh']]);
  assert.ok(cues[0].weight > cues[2].weight, 'louder opens wider');
  assert.equal(text, 'Ab, oh');
});

test('HeadTTS timings: a gliding vowel starts open, and a pause is not the last sound held', () => {
  const samples = new Float32Array(24000).map((_, i) => (i < 12000 ? 0.5 * Math.sin(i / 10) : 0)); // half a second of voice, then silence
  const { cues } = cuesFrom({ visemes: ['U', 'I', 'nn'], vtimes: [0, 60, 360], vdurations: [60, 300, 640], phonemes: ['w', 'I', 'n'] }, samples, 24000);
  assert.deepEqual(cues.map((c) => [c.t, c.d, c.viseme]), [[0, 60, 'ou'], [60, 200, 'aa'], [260, 100, 'ih'], [360, 140, 'nn']]);
  const nova = cuesFrom({ visemes: ['E'], vtimes: [450], vdurations: [550], phonemes: ['ə'] }, samples, 24000).cues;
  assert.equal(nova[0].d, 130, 'a vowel that fades at once is still seen');
  assert.deepEqual(drawnTrack(cues, 'shapes-6', { end: 1000 }).map((d) => d.shape).filter((s) => s !== 'pucker'), ['wide', 'open', 'closed']);
  const my = cuesFrom({ visemes: ['I', 'PP'], vtimes: [0, 130], vdurations: [130, 80], phonemes: ['I', 'm'] }, samples, 24000).cues;
  assert.deepEqual(my.map((c) => [c.t, c.d, c.viseme]), [[0, 70, 'aa'], [70, 100, 'PP']], 'a quick one is only its first shape, and the lips still shut in time');
});

test('blinks come at uneven gaps of 2 to 6 seconds', () => {
  for (const seed of ['nova', 'pip', 'scout']) {
    const at = [];
    for (let t = 0, was = false; t < 120000; t += 10) { const now = blinksAt(seed, t); if (now && !was) at.push(t); was = now; }
    const gaps = at.slice(1).map((t, i) => t - at[i]);
    assert.ok(gaps.every((g) => g >= 1990 && g <= 6010), gaps.join());
    assert.ok(new Set(gaps).size > gaps.length / 2);
  }
});

test('every face file has a drawing for every shape of its set, loud or quiet, and nothing that runs or loads', () => {
  const dir = new URL('../../demo/voice/faces/', import.meta.url);
  for (const name of readdirSync(dir).filter((f) => f !== 'index.json')) {
    const text = readFileSync(new URL(name, dir), 'utf8'), face = JSON.parse(text);
    for (const v of VISEMES) for (const weight of [0.2, 0.6, 1]) {
      const [shape, step] = drawing(face, SETS[face.set][v], weight).split('.');
      assert.ok([face.mouths[shape]].flat()[step ?? 0], `${name} ${v} ${weight}`);
    }
    assert.ok(!/<script|<foreignObject|\son\w+=|(?:href|src)=\\?["'](?!#|data:image)|url\(\\?["']?(?!#)|@import/i.test(text), name);
    assert.ok(face.licence, `${name} names its licence`);
  }
});

test('the listener shuts within a tenth of a second when a voice stops, whatever it heard', () => {
  const rate = 48000, l = new Listener(rate, MODEL), frames = [];
  const hum = new Float32Array(rate).map((_, i) => [140, 700, 1200, 2500].reduce((s, f) => s + 0.08 * Math.sin((2 * Math.PI * f * i) / rate), 0));
  l.push(hum, (f) => frames.push(f));
  l.push(new Float32Array(rate), (f) => frames.push(f));
  assert.ok(frames.some((f) => f.t > 200 && f.t < 900 && f.v !== 'sil' && f.v !== 'PP'), 'a vowel opens it');
  assert.ok(frames.filter((f) => f.t > 1100).every((f) => f.v === 'sil' || f.v === 'PP'));
});

test('captions break where a sentence does, never leave one or two words alone, and never move an earlier break', () => {
  const split = (text, room) => captionPages(text.split(' ').map((word) => ({ word })), room).map((p) => p.map(([w]) => w.word).join(' '));
  assert.deepEqual(split('I have five bodies: a poster, a bear, a handful of pixels, and a toy. Every mouth follows one voice.', 74),
    ['I have five bodies: a poster, a bear, a handful of pixels, and a toy.', 'Every mouth follows one voice.']);
  assert.deepEqual(split('See? All five of us stopped. Play it again, and cut in when you like.', 40), ['See? All five of us stopped.', 'Play it again, and cut in when you like.']);
  const words = 'one two three four five six seven eight nine ten, eleven twelve thirteen fourteen fifteen sixteen'.split(' ');
  for (let room = 24; room < 60; room++) {
    const all = split(words.join(' '), room);
    assert.equal(all.join(' '), words.join(' '));
    assert.ok(all.every((p) => p.length <= room && (room < 40 || p.split(' ').length > 2)), `${room}: ${all.join(' / ')}`);
    for (let n = 1; n < words.length; n++) split(words.slice(0, n).join(' '), room).slice(0, -1).forEach((p, i) => assert.equal(p, all[i]));
  }
});

test('a long file in tiny messages, in any order, reads quickly and comes out sorted', () => {
  const n = 40_000, lines = [header, start(0, 'u')];
  for (let i = 0; i < n; i++) lines.push(cues(1, 'u', [{ t: (i * 7919) % n, viseme: 'aa' }]));
  const began = performance.now(), p = Performance.parse(lines.map((l) => JSON.stringify(l)).join('\n'));
  const list = p.utterances.get('u').cues;
  assert.ok(performance.now() - began < 3000, `${Math.round(performance.now() - began)} ms`);
  assert.equal(list.length, n);
  assert.ok(list.every((c, i) => c.t === i));
});

test('cues that arrive late still land in time order, and equal times keep the order they came in', () => {
  const p = build(start(0, 'u'), cues(0, 'u', [{ t: 100, viseme: 'aa' }, { t: 300, viseme: 'oh' }]));
  assert.deepEqual(p.utterances.get('u').cues.map((c) => c.t), [100, 300]);
  p.add(cues(1, 'u', [{ t: 200, viseme: 'E' }, { t: 100, viseme: 'ih' }]));
  assert.deepEqual(p.utterances.get('u').cues.map((c) => c.viseme), ['aa', 'ih', 'E', 'oh']);
});

test('a stalled sound, and a cue of weight 0, show a shut mouth to 3D and drawn faces alike', () => {
  const p = build(start(0, 'u'), cues(0, 'u', [{ t: 0, viseme: 'aa' }, { t: 500, viseme: 'oh', weight: 0 }]));
  p.add({ at: 200, type: 'voice.clock', agent: 'scout', data: { utterance: 'u', position: 200, playing: false } });
  p.add({ at: 400, type: 'voice.clock', agent: 'scout', data: { utterance: 'u', position: 200, playing: true } });
  assert.deepEqual([100, 300, 450, 750].map((t) => p.at('scout', t).viseme), ['aa', 'sil', 'aa', 'sil']);
  assert.deepEqual([100, 300].map((t) => p.at('scout', t).playing), [true, false]);
  assert.equal(drawnTrack(p.utterances.get('u').cues, 'shapes-6').at(-1).shape, 'closed');
});

test('a type reads the same with its long name, and an unknown reason closes as error', () => {
  const p = build({ ...start(0, 'u'), type: 'org.avatarspec.voice.start' }, end(100, 'u', 'bored'));
  assert.equal(p.frames[0].type, 'voice.start');
  assert.equal(p.at('scout', 100).ended.reason, 'error');
});

test('shapes worked out from a whole sound open for a hum, and end shut', async () => {
  const rate = 24000, hum = new Float32Array(rate * 2).map((_, i) => (i < rate ? [140, 700, 1200, 2500].reduce((s, f) => s + 0.08 * Math.sin((2 * Math.PI * f * i) / rate), 0) : 0));
  const list = await cuesFromSound(hum, rate, MODEL);
  assert.ok(list.some((c) => c.t < 1000 && c.viseme !== 'sil' && c.viseme !== 'PP'));
  assert.ok(list.every((c, i) => VISEMES.includes(c.viseme) && (!i || c.t >= list[i - 1].t)));
  assert.deepEqual(list.at(-1), { t: 2000, viseme: 'sil', weight: 0 });
});

test('a frame keeps its own time, whatever its data says', () => {
  const state = (at, name, more) => ({ at, type: 'state.changed', agent: 'scout', data: { state: name, ...more } });
  const p = build(state(0, 'thinking'), state(5000, 'speaking', { at: 10 }), { at: 6000, type: 'voice.input', agent: 'scout', data: { speaking: true, at: 10 } });
  assert.deepEqual([100, 4999, 5000].map((t) => p.at('scout', t).state), ['thinking', 'thinking', 'speaking']);
  assert.deepEqual([5999, 6000].map((t) => p.at('scout', t).userSpeaking), [false, true]);
});

test('a line as long as the limits allow does not hold up a frame', () => {
  const V = ['aa', 'PP', 'oh', 'sil'], long = Array.from({ length: 100_000 }, (_, i) => ({ t: i, viseme: V[i % 4], weight: 1 }));
  const began = performance.now();
  drawnTrack(long, 'shapes-6');
  assert.ok(performance.now() - began < 500); // it took seconds when it grew with the square of the length
});

test('a caption that was cut off ends where the sound did', () => {
  const line = [{ t: 0, d: 200, word: 'with' }, { t: 200, d: 200, word: 'five,' }, { t: 400, d: 600, word: 'bodies:' }];
  const cut = (words, heard) => cutShort(words, heard).map((w) => w.word).join(' ');
  assert.deepEqual([410, 700, 1000, 5000].map((t) => cut(line, t)), ['with five—', 'with five, bod—', 'with five, bodies—', 'with five, bodies—']);
  assert.equal(cut([{ t: 0, word: 'No word times here.' }], 10), 'No word times here—');
  assert.equal(cut([], 10), '');
  const long = `${'.'.repeat(80_000)}x`, began = performance.now();
  assert.equal(cut([{ t: 0, word: long }], 10), `${long}—`);
  assert.ok(performance.now() - began < 500); // it took seconds when it grew with the square of the length
});

test('the page says it plays media only while something plays', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const was = Object.getOwnPropertyDescriptor(globalThis, 'navigator'), on = (navigator) => Object.defineProperty(globalThis, 'navigator', { configurable: true, value: navigator });
  t.after(() => { delete globalThis.ongesturestart; Object.defineProperty(globalThis, 'navigator', was); });
  const audioSession = { type: 'auto' }, a = {}, b = {};
  on({ audioSession, maxTouchPoints: 5 });
  sounding(a); sounding(b);
  assert.equal(audioSession.type, 'playback');
  quiet(a); t.mock.timers.tick(2000);
  assert.equal(audioSession.type, 'playback', 'another one still plays');
  quiet(b); sounding(b); t.mock.timers.tick(2000);
  assert.equal(audioSession.type, 'playback', 'it answered straight away');
  quiet(b); t.mock.timers.tick(2000);
  assert.equal(audioSession.type, 'auto');
  sounding(a); quiet(a); quiet(a, true);
  assert.equal(audioSession.type, 'auto', 'at once, for a microphone');
  audioSession.type = 'playback';
  sounding(a); quiet(a); t.mock.timers.tick(2000);
  assert.equal(audioSession.type, 'playback', 'the page set it before we did');
  audioSession.type = 'play-and-record';
  sounding(a); quiet(a); t.mock.timers.tick(2000);
  assert.equal(audioSession.type, 'play-and-record', 'the page chose it');
  globalThis.ongesturestart = null;
  assert.equal(silentHint(), '');
  on({ maxTouchPoints: 5 });
  assert.match(silentHint(), /silent switch/);
  sounding(a); quiet(a); t.mock.timers.tick(2000); // nothing to set, and nothing breaks
  on({ maxTouchPoints: 0 });
  assert.equal(silentHint(), '', 'a desktop has no such switch');
});
