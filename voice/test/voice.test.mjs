import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cueAt, drawnTrack, setFor, SETS, viseme, VISEMES, VRM5 } from '../mouth.js';
import { readdirSync, readFileSync } from 'node:fs';
import { FORMAT, Performance } from '../performance.js';
import { blinksAt, drawing, Face, pictureSize, shapeOf, Tracks } from '../face.js';
import { aim, DEPTH, GAZE, glanceAt, Look, place, TURN } from '../turn.js';
import { cuesFrom } from '../headtts.js';
import { Listener } from '../listener.js';
import { captionPages, cuesFromSound, cutShort } from '../live.js';
import { MODEL } from '../listener-model.js';
import { listening, outputDelay, quiet, silentHint, sounding } from '../sound.js';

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

test('a face whose set is not known still plays, with the best set it has the pictures for', () => {
  const six = ['closed', 'teeth', 'open', 'wide', 'round', 'pucker'], has = (list) => (s) => list.includes(s);
  assert.equal(setFor('shapes-6', has([])), 'shapes-6');
  assert.equal(setFor('made-up', has([...six, 'tongue'])), 'shapes-6');
  assert.equal(setFor('made-up', has(['closed', 'open', 'wide'])), 'open-close');
  assert.equal(setFor('made-up', has(['open'])), null);
  for (const name of ['constructor', '__proto__', 'toString']) assert.equal(setFor(name, has(six)), 'shapes-6', name);

  // The player itself, with just enough of a page to stand in.
  const element = () => ({ style: {}, append() {}, decode: async () => {} }), before = globalThis.document;
  globalThis.document = { createElement: element };
  try {
    const data = (names, more) => ({ format: 'avatarspec-face/0.1-draft', set: 'made-up', agent: 'a', pre: '<svg>', post: '</svg>', rest: '<svg></svg>', lid: 'opacity:0', mouths: Object.fromEntries(names.map((s) => [s, '<g data-lid/>'])), ...more });
    const p = new Performance({ type: 'performance', format: FORMAT });
    p.add({ at: 0, type: 'voice.start', agent: 'a', data: { utterance: 'u', text: 'Far.' } });
    p.add({ at: 0, type: 'voice.cues', agent: 'a', data: { utterance: 'u', cues: [{ t: 0, d: 200, viseme: 'FF', weight: 1 }, { t: 200, d: 800, viseme: 'aa', weight: 1 }, { t: 1000, d: 200, viseme: 'PP', weight: 1 }, { t: 1200, d: 4000, viseme: 'aa', weight: 1 }] } });
    const shown = (names, more) => { const f = new Face(data(names, more)), tracks = new Tracks(p), all = new Set(); for (let t = 0; t < 6000; t += 20) all.add(f.draw(p.at('a', t), tracks, t).replace(' blink', '')); return [...all].sort(); };
    assert.deepEqual(shown([...six, 'tongue']), ['closed', 'teeth', 'wide']);
    assert.deepEqual(shown(['closed', 'open', 'smile']), ['closed', 'open']);
    assert.deepEqual(shown(['open', 'smile']), ['idle']);
    assert.deepEqual(shown([]), ['idle']);
    assert.equal(shapeOf(data(six), 'aa'), 'wide');
    assert.equal(shapeOf(data([]), 'aa'), null);
    assert.throws(() => pictureSize(data(six, { set: 6 })), /not a face file/);
  } finally { globalThis.document = before; }
});

test('shapes-7 is shapes-6 with its own f and v, and a short one is still seen', () => {
  for (const v of VISEMES) assert.equal(SETS['shapes-7'][v], v === 'FF' ? 'bite' : SETS['shapes-6'][v], v);
  const drawn = drawnTrack([{ t: 0, d: 200, viseme: 'E' }, { t: 200, d: 50, viseme: 'FF' }, { t: 250, d: 150, viseme: 'SS' }, { t: 400, d: 200, viseme: 'oh' }], 'shapes-7', { end: 600 });
  assert.deepEqual(drawn.map((d) => d.shape), ['open', 'bite', 'teeth', 'round', 'closed']);
});

test('a face file without a mouth its set needs is refused, not drawn with a hole', () => {
  const mouths = Object.fromEntries(['closed', 'teeth', 'open', 'wide', 'round', 'pucker'].map((s) => [s, '<g/>']));
  const face = { format: 'avatarspec-face/0.1-draft', set: 'shapes-6', pre: '<svg>', post: '</svg>', rest: '<svg></svg>', mouths };
  assert.ok(pictureSize(face) > 0);
  assert.throws(() => pictureSize({ ...face, set: 'shapes-7' }), /missing a mouth/);
  assert.ok(pictureSize({ ...face, set: 'shapes-7', mouths: { ...mouths, bite: '<g/>' } }) > 0);
});

test('a mouth may be a list of one, two or three drawings, and only drawings the face has are shown', () => {
  const six = ['closed', 'teeth', 'open', 'wide', 'round', 'pucker'], before = globalThis.document;
  const face = (counts) => ({ format: 'avatarspec-face/0.1-draft', set: 'shapes-6', agent: 'a', pre: '<svg>', post: '</svg>', rest: '<svg></svg>', lid: 'opacity:0', mouths: Object.fromEntries(six.map((s, i) => [s, counts[i] ? Array(counts[i]).fill('<g data-lid/>') : '<g data-lid/>'])) });
  const at = (count) => [0.2, 0.6, 1].map((w) => drawing(face(Array(6).fill(count)), 'open', w));
  assert.deepEqual([0, 1, 2, 3, 4].map(at), [['open', 'open', 'open'], ['open', 'open', 'open'], ['open.0', 'open.1', 'open.1'], ['open.0', 'open.1', 'open.2'], ['open.0', 'open.1', 'open.2']]);
  assert.equal(drawing(face([0, 0, 3, 0, 0, 2]), 'wide', 0.2), 'open.0', 'a quiet wide mouth is the smallest open one');
  assert.equal(drawing(face([0, 0, 3, 1, 0, 2]), 'round', 0.2), 'pucker.0');
  const line = VISEMES.flatMap((viseme, i) => [0.2, 0.6, 1].map((weight, j) => ({ t: (i * 3 + j) * 200, d: 200, viseme, weight })));
  const p = new Performance({ type: 'performance', format: FORMAT });
  p.add({ at: 0, type: 'voice.start', agent: 'a', data: { utterance: 'u' } });
  p.add({ at: 0, type: 'voice.cues', agent: 'a', data: { utterance: 'u', cues: line } });
  p.add({ at: 8900, type: 'voice.end', agent: 'a', data: { utterance: 'u', reason: 'interrupted', heard: 8900 } });
  globalThis.document = { createElement: () => ({ style: {}, append() {}, decode: async () => {} }) };
  try {
    for (const counts of [...[0, 1, 2, 3, 4].map((n) => Array(6).fill(n)), [1, 2, 3, 0, 1, 2], [2, 0, 1, 2, 3, 0]]) {
      const f = new Face(face(counts)), tracks = new Tracks(p);
      for (let t = 0; t < 10_000; t += 10) { const id = f.draw(p.at('a', t), tracks, t); assert.ok(f.images.has(id), `${counts}: ${id} at ${t}`); }
    }
  } finally { globalThis.document = before; }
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

test('a mouth with one open shape is drawn small now and then in a long phrase, and never shuts', () => {
  const said = ['aa', 'nn', 'aa', 'DD', 'ih', 'kk', 'E', 'SS', 'aa', 'nn', 'oh', 'RR'], cues = [...said.map((v, i) => ({ t: i * 100, viseme: v, weight: 0.9 })), { t: 1200, d: 100, viseme: 'PP' }];
  const track = drawnTrack(cues, 'open-close'), small = track.filter((x) => x.shape === 'open' && x.weight < 0.4);
  assert.deepEqual(small.map((x) => x.t), [500], 'at the first quiet consonant after 350 ms');
  assert.ok(track.every((x) => x.shape === 'open' || x.t >= 1200), 'it stays open until the lips close');
  assert.ok(track.every((x, i) => !track[i + 1] || track[i + 1].t - x.t >= 88), 'every picture is held');
  const joined = drawnTrack([{ t: 0, d: 150, viseme: 'aa', weight: 0.2 }, { t: 180, d: 200, viseme: 'aa', weight: 0.9 }], 'open-close');
  assert.equal(joined[0].weight, 0.9, 'a quiet start does not keep a loud word small');
  assert.deepEqual(drawnTrack(cues.map((c) => ({ ...c, viseme: c.viseme === 'PP' ? 'PP' : 'aa' })), 'open-close').length, 2, 'one long vowel stays as it is');
});

test('a shape does not stay long while short sounds go by, and one long sound stays as it is', () => {
  const line = (loud) => [{ t: 0, d: 100, viseme: 'oh', weight: 0.5 }, ...['nn', 'DD', 'kk', 'SS', 'ih', 'TH', 'nn', 'DD', 'kk'].map((v, i) => ({ t: 100 + i * 60, d: 60, viseme: v, weight: v === loud ? 0.9 : 0.5 })), { t: 640, d: 100, viseme: 'PP' }];
  const track = drawnTrack(line('TH'), 'shapes-6'), next = (x, i) => track[i + 1]?.t ?? x.t + 88;
  assert.deepEqual(track.map((x) => [x.t, x.shape]), [[0, 'round'], [400, 'teeth'], [488, 'round'], [640, 'closed']], 'the strongest sound it covers is drawn, on time');
  assert.ok(track.every((x, i) => next(x, i) - x.t >= 88 && next(x, i) - x.t < 500), 'every picture is held, and none too long');
  assert.equal(drawnTrack(line('ih'), 'shapes-6')[1].shape, 'open', 'another sound, another shape');
  for (const set of ['shapes-6', 'shapes-7', 'blockbuddies-7']) assert.equal(drawnTrack([{ t: 0, d: 900, viseme: 'oh' }, { t: 900, d: 100, viseme: 'PP' }], set).filter((x) => x.t < 900).length, 1, 'a yawn is one long mouth');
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
  const endless = cuesFrom({ visemes: ['aa'], vtimes: [0], vdurations: [Infinity], phonemes: ['a'] }, samples, 24000).cues;
  assert.equal(endless[0].d, 500, 'a sound said to last for ever ends with the voice');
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

const FACE = { at: [50, 50], width: 60 }, part = (kind, x = 50, y = 50, more) => ({ kind, box: [x - 5, y - 5, 10, 10], ...more });

test('a straight sweep above the middle arches, and one below it cups', () => {
  for (const kind of ['eye', 'pupil', 'brow', 'nose', 'mouth']) for (const half of [-1, 1]) {
    const path = [-1, -0.5, 0, 0.5, 1].map((x) => { const a = aim(x, half * 0.5); return place(part(kind), FACE, a, a); });
    assert.ok(path.every((p, i) => !i || p.x > path[i - 1].x), `${kind} goes across`);
    assert.ok(path[2].y * half > path[1].y * half && path[1].y * half > path[0].y * half && path[0].y * half > 0, `${kind} bows away from the middle`);
    assert.ok(Math.abs(path[0].y - path[4].y) < 1e-9, 'the same on both sides');
  }
  assert.equal(aim(1, 0)[1], 0);
});

test('each part goes its own share: the nose most, then mouth, brows and eye sockets, and nothing else moves', () => {
  const a = aim(1, 0), far = (kind) => place(part(kind), FACE, a, a).x;
  assert.ok(far('nose') > far('mouth') && far('mouth') > far('brow') && far('brow') > far('white') && far('white') > 0);
  assert.ok(far('eye') > far('nose'), 'the pupils add their own look');
  assert.deepEqual(place(part('back'), FACE, a, a), { x: 0, y: 0, wide: 1 });
  assert.ok(place(part('eye', 65), FACE, a, a).wide < 1 && place(part('eye', 35), FACE, a, a).wide === 1, 'the far eye narrows');
  assert.ok(Math.abs(far('eye') - (TURN * DEPTH.eye + GAZE) * a[0] * FACE.width) < 1e-9);
  const half = { ...FACE, gaze: 0.5 };
  assert.ok(Math.abs(place(part('eye'), half, a, a).x - (TURN * DEPTH.eye + GAZE / 2) * a[0] * FACE.width) < 1e-9, 'a face can ask for less of that');
  assert.equal(place(part('mouth'), half, a, a).x, far('mouth'));
});

test('a pupil stays in its white, and pixel art moves whole pixels', () => {
  const room = [1, 0.5, 0.4, 0.8];
  for (let i = 0; i < 64; i++) {
    const a = aim(Math.cos(i / 10), Math.sin(i / 10)), p = place(part('pupil', 50, 50, { room }), FACE, a, a), w = place(part('white'), FACE, a, a), x = p.x - w.x, y = p.y - w.y;
    assert.ok(x >= -1.001 && x <= 0.501 && y >= -0.401 && y <= 0.801, `${x} ${y}`);
    for (const kind of ['eye', 'mouth', 'nose']) { const g = place(part(kind), { ...FACE, grid: 6.25 }, a, a); assert.ok([g.x, g.y].every((v) => v % 6.25 === 0) && (kind === 'eye' || !(g.x || g.y))); }
  }
  const tight = { ...FACE, reach: [1, 0.25, 1, 1] }, l = aim(-1, 0), r = aim(1, 0);
  assert.ok(Math.abs(place(part('nose'), tight, r, r).x * 4 + place(part('nose'), tight, l, l).x) < 1e-9);
});

test('the eyes go first and the head follows, neither overshoots, and the frame rate changes nothing', () => {
  const run = (hz) => { const look = new Look(), out = []; look.at(0, null); for (let i = 1; i <= hz; i++) out.push(look.at((i * 1000) / hz, [1, -0.5])); return out; };
  const a = run(60), b = run(120), to = aim(1, -0.5), when = (key) => a.findIndex((l) => l[key][0] > to[0] * 0.5);
  assert.ok(when('eyes') + 4 < when('head'));
  for (const key of ['eyes', 'head']) {
    assert.ok(a.every((l) => l[key][0] <= to[0] + 1e-3), key);
    assert.ok(Math.abs(a.at(-1)[key][0] - to[0]) < 0.01, `${key} arrives`);
    assert.ok(Math.abs(a[20][key][0] - b[41][key][0]) < 0.03, key);
  }
  const small = new Look();
  small.at(0, null);
  for (let t = 16; t < 300; t += 16) assert.deepEqual(small.at(t, [0.2, 0]).head, [0, 0], 'a small look is for the eyes alone');
});

test('left alone a face looks around the same way every time, off the middle line, and back at you', () => {
  const at = (seed) => Array.from({ length: 6000 }, (_, i) => glanceAt(seed, i * 10)), nova = at('nova');
  assert.deepEqual(nova, at('nova'));
  assert.notDeepEqual(nova, at('pip'));
  assert.ok(nova.some((p) => !p) && nova.every((p) => !p || (Math.abs(p[1]) >= 0.4 && Math.hypot(...p) < 1.3)));
  assert.deepEqual(glanceAt('nova', 600_000 * 7 + 5000), glanceAt('nova', 5000));
});

test('no eye jumps in any face, whatever room it has, and every eye still travels on an arc', () => {
  const dir = new URL('../../demo/voice/faces/', import.meta.url), loop = [];
  // Round the face both ways, so that the look crosses its middle up, down and across.
  for (const s of [1, -1]) {
    for (let i = 0; i <= 90; i++) loop.push([s * (-0.95 + (1.9 * i) / 90), -0.75 * s]);
    for (let i = 0; i <= 30; i++) loop.push([0.95 * s, s * (-0.75 + (1.5 * i) / 30)]);
  }
  const look = new Look(), seen = [...loop, ...loop, ...loop.toReversed()].map((g, i) => look.at((i * 1000) / 60, g)).slice(60);
  let checked = 0;
  for (const name of readdirSync(dir).filter((f) => f !== 'index.json')) {
    const { face, parts } = JSON.parse(readFileSync(new URL(name, dir), 'utf8')).turn;
    if (face.grid) continue; // whole pixels are meant to jump
    for (const p of parts.filter((q) => q.kind === 'pupil' || q.kind === 'eye')) {
      const biggest = (q) => { const at = seen.map((l) => place(q, face, l.eyes, l.head)); return Math.max(...at.slice(1).map((a, i) => Math.hypot(a.x - at[i].x, a.y - at[i].y))); };
      const { room, ...free } = p;
      assert.ok(biggest(p) <= biggest(free) * 1.2, `${name} ${JSON.stringify(p.box)} jumps ${biggest(p)}, against ${biggest(free)} with all the room it wants`);
      for (const half of [-1, 1]) {
        const [side, middle, far] = [-1, 0, 1].map((x) => { const a = aim(x, half * 0.6); return place(p, face, a, a).y * half; });
        assert.ok(middle > side && middle > far, `${name} ${JSON.stringify(p.box)} bows away from the middle`);
      }
      checked++;
    }
  }
  assert.ok(checked > 60);
});

test('every face is cut into parts that fit together, and a broken cut is refused', () => {
  const dir = new URL('../../demo/voice/faces/', import.meta.url);
  for (const name of readdirSync(dir).filter((f) => f !== 'index.json')) {
    const face = JSON.parse(readFileSync(new URL(name, dir), 'utf8')), { turn } = face;
    assert.ok(pictureSize(face) > 0 && turn.face.width > 0, name);
    const kinds = new Set(turn.looks.idle.map((p) => turn.parts[p].kind));
    assert.ok(kinds.has('pupil') || kinds.has('eye'), `${name} has eyes`);
    const broken = (change) => { const copy = structuredClone(face); change(copy.turn); assert.throws(() => pictureSize(copy), /parts are wrong|too many/, `${name} ${change}`); };
    broken((t) => { t.parts[0].box[2] = 1e9; });
    broken((t) => { t.parts[1].box = [0, 0, 10]; });
    broken((t) => { t.looks.idle = [999]; });
    broken((t) => { delete t.looks.listening; });
    broken((t) => { t.view[3] = 1e6 * t.view[2]; });
    broken((t) => { t.own = { ...t.own, id: '"><script>' }; });
    broken((t) => { t.own = { ...t.own, class: ['long'] }; });
    broken((t) => { t.parts[0].kind = { toString: 1 }; });
    broken((t) => { delete t.parts[0].kind; });
    broken((t) => { t.face.reach = 'far'; });
    broken((t) => { t.face.gaze = 'far'; });
    broken((t) => { t.parts[0].home = 'far'; });
    broken((t) => { t.parts = Array(1000).fill(t.parts[0]); });
    const long = structuredClone(face);
    long.turn.own = { ...turn.own, class: 'a'.repeat(1000) };
    assert.ok(pictureSize(long) - pictureSize(face) >= 1000 * turn.parts.length, `${name}: what every part repeats counts for every part`);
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
  assert.equal(audioSession.type, 'auto', 'at once');
  sounding(a); listening(b);
  assert.equal(audioSession.type, 'auto', 'a player that listens comes before one that plays');
  sounding(a); quiet(a); sounding(a); t.mock.timers.tick(2000);
  assert.equal(audioSession.type, 'auto', 'and before one that starts while it listens');
  quiet(b); t.mock.timers.tick(2000);
  assert.equal(audioSession.type, 'playback', 'it has stopped listening, and the other still plays');
  listening(a);
  assert.equal(audioSession.type, 'auto', 'the one that played now listens');
  quiet(a); t.mock.timers.tick(2000);
  assert.equal(audioSession.type, 'auto');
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

test("the speakers' delay is asked for, but not in Firefox on Linux before 164, where that can freeze the page", (t) => {
  const was = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  t.after(() => Object.defineProperty(globalThis, 'navigator', was));
  const on = (userAgent) => Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent } });
  let asked = 0;
  const context = { get outputLatency() { asked++; return 0.25; }, get baseLatency() { asked++; return 0.01; } };
  const systems = ['X11; Linux x86_64', 'X11; Ubuntu; Linux aarch64', 'Wayland; Linux x86_64'];
  for (const system of systems) for (const version of ['99.0', '150.0', '163.0.1']) {
    on(`Mozilla/5.0 (${system}; rv:${version}) Gecko/20100101 Firefox/${version}`);
    assert.equal(outputDelay(context), 0.04);
  }
  assert.equal(asked, 0);
  for (const system of systems) for (const version of ['164.0', '200.0', '1000.0']) {
    on(`Mozilla/5.0 (${system}; rv:${version}) Gecko/20100101 Firefox/${version}`);
    assert.equal(outputDelay(context), 0.25, `${version} has Mozilla's fix`);
  }
  for (const other of ['(Macintosh; Intel Mac OS X 10.15; rv:150.0) Gecko/20100101 Firefox/150.0', '(Windows NT 10.0; Win64; x64; rv:150.0) Gecko/20100101 Firefox/150.0', '(Android 16; Mobile; rv:150.0) Gecko/150.0 Firefox/150.0', '(X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36']) {
    on(`Mozilla/5.0 ${other}`);
    assert.equal(outputDelay(context), 0.25);
  }
  assert.equal(outputDelay({ baseLatency: 0.01 }), 0.01, 'a browser that only knows its own share');
  assert.equal(outputDelay({}), 0);
});

test('a page that already runs an older copy of the player can still play and listen', async (t) => {
  const key = Symbol.for('avatarspec.sound'), page = globalThis[key], was = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  t.after(() => { globalThis[key] = page; Object.defineProperty(globalThis, 'navigator', was); });
  const audioSession = { type: 'auto' }, older = {}, a = {};
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { audioSession } });
  globalThis[key] = { players: new Set([older]), ours: false }; // what the older copy keeps
  const copy = await import('../sound.js?second-copy');
  copy.sounding(a);
  assert.equal(audioSession.type, 'playback');
  copy.listening(a);
  assert.equal(audioSession.type, 'auto');
  copy.quiet(a, true);
  assert.equal(audioSession.type, 'playback', 'the older copy still plays');
});

/** A stand-in for the browser, to run <as-talk> here. `asked` holds what each new AudioContext waits for, so a test answers for the browser. */
async function browser(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const real = Object.getOwnPropertyDescriptor(globalThis, 'navigator'), added = [], audioSession = { type: 'auto' }, asked = [], tracks = [], taken = new WeakSet();
  const put = (o) => { for (const [k, v] of Object.entries(o)) { if (!(k in globalThis)) added.push(k); globalThis[k] = v; } };
  const closeAll = () => { for (const track of tracks) track.stop(); };
  t.after(() => { closeAll(); for (const k of added) delete globalThis[k]; Object.defineProperty(globalThis, 'navigator', real); });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { audioSession } });
  class El { constructor() { this.textContent = ''; } append() {} replaceChildren() {} setAttribute() {} getAttribute() { return null; } hasAttribute() { return false; } addEventListener() {} dispatchEvent() {} attachShadow() { return new El(); } }
  class Node {
    gain = { value: 1, setValueAtTime() {}, linearRampToValueAtTime(to) { this.value = to; } };
    connect(to) { if (this.foreign) throw new Error('another context'); return to; }
    disconnect() {}
    getFloatTimeDomainData() {}
  }
  class Track { readyState = 'live'; constructor() { tracks.push(this); } stop() { this.readyState = 'ended'; } }
  put({
    HTMLElement: El, HTMLMediaElement: class {}, MediaStream: class { tracks = [new Track()]; getAudioTracks() { return this.tracks; } }, customElements: { define() {} }, CSSStyleSheet: class { replaceSync() {} },
    document: { createElement: () => new El(), baseURI: 'https://example.org/' }, matchMedia: () => ({ matches: false }),
    AudioContext: class { closed = false; currentTime = 0; sampleRate = 48000; destination = new Node(); resume() { return new Promise((yes, no) => { asked.push({ yes, no }); }); } async close() { this.closed = true; } },
    AnalyserNode: Node, DelayNode: Node, GainNode: Node, MediaStreamAudioSourceNode: Node,
    MediaElementAudioSourceNode: class extends Node { constructor(context, { mediaElement }) { super(); this.context = context; if (taken.has(mediaElement)) throw new DOMException('already connected', 'InvalidStateError'); taken.add(mediaElement); } }, // as browsers do
  });
  const { AsTalk } = await import('../as-talk.js'), other = {};
  const player = async () => { audioSession.type = 'auto'; asked.length = 0; const p = new AsTalk(); await p.load(JSON.stringify({ type: 'performance', format: FORMAT })); return p; };
  const typeWith = () => { sounding(other); const { type } = audioSession; quiet(other, true); return type; }; // what the page says once another player plays
  /** listen(), with the browser's sound running at once. */
  const hear = (p, agent, voice) => { const heard = p.listen(agent, voice); asked.at(-1).yes(); return heard; };
  return { audioSession, asked, player, typeWith, hear, Node, closeAll };
}

test('a player that listens stays one while its own sound fails to start, or is stopped', async (t) => {
  const { audioSession, asked, player, typeWith } = await browser(t);

  let p = await player(), pressed = p.play();
  const microphone = new MediaStream(), opening = p.listen('a', microphone).catch(() => {}), { context } = p;
  asked[0].no(); await pressed;
  assert.equal(typeWith(), 'auto', 'the microphone is still opening');
  assert.equal(context.closed, false, 'and keeps the sound it waits for');
  p.stop();
  assert.equal(typeWith(), 'auto', 'stopped, but the microphone still opens');
  asked[1].no(); await opening;
  assert.equal(typeWith(), 'auto', 'it was not heard, but the page still has it open');
  microphone.tracks[0].stop();
  assert.equal(typeWith(), 'playback', 'the page closed it');

  p = await player(); pressed = p.play();
  listening(p); p.hearing = { stop() {} };
  asked[0].no(); await pressed;
  assert.equal(typeWith(), 'auto', 'the microphone is open');
  p.stop();

  p = await player(); pressed = p.play();
  p.listen('a', new HTMLMediaElement()).catch(() => {});
  asked[0].no(); await pressed;
  assert.equal(audioSession.type, 'playback', 'an <audio> voice counts as playing');
  asked[1].no();
});

test('a player hears one live voice at a time: the next one ends it', async (t) => {
  const { player, hear } = await browser(t);
  for (const next of ['a', 'b']) { // the same agent, and another
    const p = await player(), first = await hear(p, 'a', new MediaStream()), was = p.hearing;
    p.context.currentTime = 1;
    const second = await hear(p, next, new MediaStream());
    assert.equal(was.gain.gain.value, 0, 'its sound stops');
    assert.equal(p.live.utterances.get(first.utterance).end?.reason, 'completed');
    assert.equal(p.live.at('a', p.time).talking, next === 'a', 'and its mouth shuts');
    assert.equal(p.live.utterances.get(second.utterance).end, null);
    first.end();
    assert.ok(p.hearing && p.playing, 'ending the first again leaves the second alone');
    p.context.currentTime = 2;
    second.end();
    assert.equal(p.hearing, null);
    assert.ok(p.time >= p.live.last, 'the clock stays where the voice ended');
    p.context.currentTime = 3;
    const third = await hear(p, 'a', new MediaStream());
    third.end();
    const saved = Performance.parse(await p.save());
    assert.deepEqual([...saved.utterances.keys()], [first, second, third].map((x) => x.utterance));
    assert.deepEqual(saved.frames.filter((f) => f.type === 'voice.end').map((f) => f.data.reason), ['completed', 'completed', 'completed']);
  }
});

test('a live voice ends the file that plays: its sound stops and its speakers are cut off', async (t) => {
  const { asked, player, hear, Node } = await browser(t);
  const file = [
    { type: 'performance', format: FORMAT, durationMs: 9000 },
    { at: 0, type: 'voice.start', agent: 'a', data: { utterance: 'u1', text: 'One.' } },
    { at: 0, type: 'voice.start', agent: 'b', data: { utterance: 'u2', text: 'Two.' } },
    { at: 5000, type: 'voice.start', agent: 'b', data: { utterance: 'u3', text: 'Three.' } },
  ].map((x) => JSON.stringify(x)).join('\n');
  for (const paused of [false, true]) {
    const p = await player(); await p.load(file);
    const pressed = p.play(); asked.at(-1).yes(); await pressed;
    const { out } = p, stops = [];
    p.sources.push({ stop: (at) => stops.push(at) });
    for (const f of p.script.frames.slice(0, 2)) p.live.add(f); // as drawing does
    p.context.currentTime = 1.06;
    await assert.rejects(hear(p, 'a', Object.assign(new Node(), { foreign: true })), /another context/);
    assert.ok(p.playing && p.out === out && out.gain.value === 1, 'one that fails leaves the file playing');
    if (paused) p.pause();
    const live = await hear(p, 'a', new MediaStream());
    assert.equal(out.gain.value, 0, 'the sound stops');
    assert.ok(stops.length === 1 && stops[0] - p.context.currentTime <= 0.15, 'within 150 ms');
    for (const id of ['u1', 'u2']) {
      const { end } = p.live.utterances.get(id);
      assert.equal(end?.reason, 'interrupted');
      assert.ok(Math.abs(end.heard - 1000) < 100, `${end.heard} ms heard`);
    }
    assert.equal(p.live.at('b', p.time).talking, false);
    assert.equal(p.live.utterances.get(live.utterance).end, null);
    live.end();
    assert.deepEqual([...Performance.parse(await p.save()).utterances.keys()], ['u1', 'u2', live.utterance], 'the rest of the file never happened');
  }

  const p = await player(); await p.load(file);
  const pressed = p.play(), press = asked.at(-1), live = await hear(p, 'a', new MediaStream());
  live.end(); press.yes(); await pressed;
  assert.equal(p.playing, false, 'a play() that was still getting ready does not start afterwards');
});

test('a live voice cannot be paused, and its mouth keeps moving', async (t) => {
  const { player, hear } = await browser(t), p = await player();
  assert.equal(p.buttons.play.disabled, false, 'the file can be played');
  const voice = await hear(p, 'a', new MediaStream()), { live } = p;
  assert.equal(p.buttons.play.disabled, true);
  p.context.currentTime = 1;
  p.pause(); p.seek(0);
  assert.ok(p.playing && p.hearing && p.live === live, 'nothing changes');
  assert.equal(p.live.utterances.get(voice.utterance).end, null);
  voice.end();
  assert.equal(p.buttons.play.disabled, false);
  assert.ok(!p.playing && !p.hearing);
});

/** Answers for the network: `give(name, body)` ends the wait for that file, and no body means it failed. */
function network(t) {
  const real = globalThis.fetch, waiting = new Map();
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = (url) => new Promise((yes) => { waiting.set(new URL(url).pathname.slice(1), yes); });
  return (name, body) => waiting.get(name)(new Response(body ?? '', { status: body === undefined ? 404 : 200 }));
}
const settled = () => new Promise((r) => { setImmediate(r); });
const talkFile = (id, cast) => [{ type: 'performance', format: FORMAT, durationMs: 1000, cast }, { at: 0, type: 'voice.start', agent: 'a', data: { utterance: id, text: 'One.' } }].map((x) => JSON.stringify(x)).join('\n');

test('a file whose face does not load cannot be played, and the next one can', async (t) => {
  const { asked, player } = await browser(t), give = network(t), p = await player();
  const loading = p.load(talkFile('u1', { a: { face: 'a.json' } }), 'https://example.org/');
  assert.equal(p.buttons.play.disabled, true, 'its face is still on the way');
  await p.play();
  give('a.json');
  await assert.rejects(loading, /a\.json: HTTP 404/);
  await p.play();
  assert.ok(!p.playing && !asked.length, 'no sound was asked for');
  assert.equal(p.buttons.play.disabled, true);
  await p.load(talkFile('u2', { a: {} }));
  assert.equal(p.buttons.play.disabled, false);
  const pressed = p.play(); asked.at(-1).yes(); await pressed;
  assert.equal(p.playing, true);
  p.stop();
});

test('when the sound does not start, the file runs without it, and the next press tries the sound again', async (t) => {
  const { audioSession, asked, player, hear } = await browser(t), note = /^Playing without sound\. .*press Pause, then Resume\.$/;
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  /** Presses Play in a browser that never answers. */
  const silentPlay = async (p, wait) => { const pressed = p.play(); t.mock.timers.tick(wait); await pressed; };

  const p = await player();
  await p.load(talkFile('u1', { a: {} }));
  const early = p.play();
  t.mock.timers.tick(2999); await settled();
  assert.equal(p.playing, false, 'the sound has 3 seconds');
  t.mock.timers.tick(1); await early;
  assert.ok(p.playing && p.time === 0);
  assert.match(p.note.textContent, note);
  t.mock.timers.tick(2000);
  assert.equal(audioSession.type, 'auto', 'the page does not say that it plays sound');
  now += 400;
  assert.equal(p.time, 400, "on the page's own clock");
  p.pause(); now += 5000;
  assert.equal(p.time, 400);

  const { context } = p;
  await silentPlay(p, 1000); // a second try is shorter
  assert.ok(context.closed && p.context !== context, 'and begins afresh');
  now += 100;
  assert.equal(p.time, 500, 'it goes on where it was');
  p.pause();

  const heard = p.play(); asked.at(-1).yes(); await heard;
  assert.ok(p.playing && !p.silent);
  assert.equal(p.note.textContent, '', 'with sound, the note goes');
  p.stop();

  const q = await player();
  await q.load(talkFile('u1', { a: {} }));
  await silentPlay(q, 3000);
  now += 300;
  const voice = await hear(q, 'a', new MediaStream());
  assert.ok(q.time >= 300 && !q.silent, 'a live voice takes over, on the clock of its sound');
  voice.end();
});

test('sound that starts late comes in where the talk is, or with the next press', async (t) => {
  const { asked, player } = await browser(t);
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  for (const paused of [false, true]) {
    const p = await player();
    await p.load(talkFile('u1', { a: {} }));
    const pressed = p.play(); t.mock.timers.tick(3000); await pressed;
    const { context } = p;
    now += 400;
    if (paused) p.pause();
    const words = new Set(), { play } = p.buttons;
    let word = play.textContent;
    Object.defineProperty(play, 'textContent', { configurable: true, get: () => word, set: (v) => { word = v; words.add(v); } });
    context.state = 'running'; asked.at(-1).yes(); await settled();
    if (!paused) assert.deepEqual([...words], ['Pause'], 'the button says nothing else on the way');
    if (paused) {
      assert.equal(p.playing, false, 'a pause stays a pause');
      p.play();
    }
    asked.at(-1).yes(); await settled();
    assert.ok(p.playing && !p.silent && p.context === context && !context.closed, 'the sound that came late is used');
    assert.ok(Math.abs(p.time - 400) < 100, 'from where it was');
    assert.equal(p.note.textContent, '');
    p.stop();
  }
});

test('while the sound is on its way the button says "Loading", and more presses change nothing', async (t) => {
  const { audioSession, player } = await browser(t), p = await player(), { play } = p.buttons, says = {};
  play.setAttribute = (name, value) => { says[name] = value; };
  await p.load(talkFile('u1', { a: {} }));
  const pressed = p.play();
  t.mock.timers.tick(499);
  assert.equal(play.textContent, 'Play', 'a quick start shows nothing');
  t.mock.timers.tick(1);
  assert.deepEqual([play.textContent, says['aria-disabled'], play.disabled], ['Loading', 'true', false], 'the keyboard stays on the button');
  for (let i = 0; i < 2; i++) { t.mock.timers.tick(1200); play.onclick(); }
  assert.equal(audioSession.type, 'playback', 'the page still says that it is about to play');
  assert.equal(p.playing, false);
  t.mock.timers.tick(100); await pressed;
  assert.ok(p.playing && p.silent, '3 seconds after the first press');
  assert.deepEqual([play.textContent, says['aria-disabled']], ['Pause', 'false']);

  p.stop();
  const dropped = p.play();
  t.mock.timers.tick(600);
  assert.equal(play.textContent, 'Loading');
  p.stop();
  assert.deepEqual([play.textContent, says['aria-disabled']], ['Play', 'false'], 'stop() ends the wait');
  const next = p.play();
  t.mock.timers.tick(3000); await dropped; await next;
  assert.ok(p.playing, 'and the next press begins afresh');
  p.stop();
});

test('nothing begins by itself when the page has not been touched', async (t) => {
  const { audioSession, player } = await browser(t), p = await player();
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { audioSession, userActivation: { hasBeenActive: false } } });
  const pressed = p.play();
  t.mock.timers.tick(3000); await pressed;
  assert.equal(p.playing, false);
  assert.match(p.note.textContent, /Press Play to try again/);
  assert.equal(p.buttons.play.textContent, 'Play', 'the button is ready again');
});

test('of two files the later one is shown, whichever arrives first', async (t) => {
  const { player } = await browser(t), give = network(t), shown = (p) => [...p.script.utterances.keys()].join();
  let p = await player();
  p.attributeChangedCallback('src', null, 'one.ndjson'); const first = p.ready;
  p.attributeChangedCallback('src', 'one.ndjson', 'two.ndjson');
  give('two.ndjson', talkFile('u2')); await p.ready;
  give('one.ndjson', talkFile('u1')); await first;
  assert.equal(shown(p), 'u2', 'the first file arrived last');

  p = await player();
  const slow = p.load(talkFile('u1', { a: { face: 'a.json' } }), 'https://example.org/');
  await p.load(talkFile('u2'));
  give('a.json', '{}'); await slow;
  assert.equal(shown(p), 'u2', 'the face of the first arrived last');
  assert.equal(p.faces.size, 0);

  p = await player();
  p.attributeChangedCallback('src', null, 'one.ndjson'); const failing = p.ready;
  await p.load(talkFile('u2'));
  give('one.ndjson'); await assert.rejects(failing); await settled();
  assert.equal(p.note.textContent, '', 'and a late failure is not shown beside it');
  assert.equal(shown(p), 'u2');
});

test('a live voice that fails changes nothing for the one before', async (t) => {
  const { audioSession, player, hear, typeWith, Node, closeAll } = await browser(t);
  const foreign = Object.assign(new Node(), { foreign: true }); // a Web Audio node of another context
  let p = await player(), first = await hear(p, 'a', new MediaStream());
  const was = p.hearing;
  await assert.rejects(hear(p, 'b', foreign), /another context/);
  assert.ok(p.hearing === was && p.playing && was.gain.gain.value === 1);
  assert.equal(p.live.utterances.get(first.utterance).end, null);
  assert.equal(typeWith(), 'auto', 'the microphone is still open');
  await hear(p, 'b', new HTMLMediaElement());
  assert.equal(typeWith(), 'auto', 'the page may still use its microphone after an <audio> takes over');
  p.stop(); closeAll(); t.mock.timers.tick(1000);

  p = await player(); await hear(p, 'a', new HTMLMediaElement());
  await assert.rejects(hear(p, 'b', foreign), /another context/);
  assert.equal(audioSession.type, 'playback', 'the <audio> still plays, and no microphone opened');
  p.stop(); t.mock.timers.tick(1000);
  assert.equal(audioSession.type, 'auto');
});

test('of two live voices the later call wins, and stop() ends those still opening', async (t) => {
  const { asked, player, typeWith, closeAll } = await browser(t), late = { name: 'AbortError' };
  let p = await player(), first = p.listen('a', new MediaStream()), second = p.listen('b', new MediaStream());
  asked[1].yes(); const { utterance } = await second;
  asked[0].yes(); await assert.rejects(first, late);
  assert.deepEqual([...p.live.utterances.keys()], [utterance], 'the earlier call opened last');
  p.stop();

  p = await player(); first = p.listen('a', new MediaStream()); second = p.listen('b', new MediaStream());
  asked[1].no(new Error('refused')); await assert.rejects(second, /refused/);
  asked[0].yes(); await first;
  assert.ok(p.hearing, 'the later call failed, so the earlier one is heard');
  p.stop();

  p = await player(); first = p.listen('a', new MediaStream());
  p.stop();
  asked[0].yes(); await assert.rejects(first, late);
  assert.ok(!p.hearing && !p.playing && !p.live.utterances.size, 'nothing starts after stop()');
  closeAll(); t.mock.timers.tick(1000);
  assert.equal(typeWith(), 'playback', 'and it no longer counts as listening');
});

test('an <audio> element can be heard again by the same player, and by another one gives a clear error', async (t) => {
  const { player, hear } = await browser(t), voice = new HTMLMediaElement(), p = await player();
  await hear(p, 'a', voice);
  await hear(p, 'b', voice);
  assert.equal(p.live.at('b', p.time).talking, true);
  p.stop();
  await hear(p, 'a', voice);
  await assert.rejects(hear(await player(), 'a', voice), /<audio>.*only one/);
  p.stop();
});

test('a microphone counts until the page closes it, whoever plays next', async (t) => {
  const { audioSession, asked, player, typeWith, hear, Node } = await browser(t), playing = async (p) => { const pressed = p.play(); asked.at(-1).yes(); await pressed; const { type } = audioSession; p.stop(); t.mock.timers.tick(1000); return type; };
  let microphone = new MediaStream(), p = await player();
  (await hear(p, 'a', microphone)).end(); t.mock.timers.tick(1000);
  assert.equal(await playing(p), 'auto', 'the voice ended, but its track is open');
  assert.equal(await playing(await player()), 'auto', 'for another player too');
  assert.equal(typeWith(), 'auto');
  microphone.tracks[0].stop(); // fires no event
  assert.equal(await playing(p), 'playback');
  assert.equal(typeWith(), 'playback');

  microphone = new MediaStream(); microphone.tracks.push(...new MediaStream().tracks);
  (await hear(p, 'a', microphone)).end(); t.mock.timers.tick(1000);
  microphone.tracks[0].readyState = 'ended'; // by itself, as when it is unplugged
  assert.equal(typeWith(), 'auto', 'one of two is still open');
  microphone.tracks[1].readyState = 'ended';
  assert.equal(typeWith(), 'playback');

  microphone = new MediaStream();
  (await hear(p, 'a', Object.assign(new Node(), { mediaStream: microphone }))).end(); t.mock.timers.tick(1000);
  assert.equal(typeWith(), 'auto', 'a microphone handed over as a Web Audio node');
  microphone.tracks[0].stop();

  microphone = new MediaStream();
  await hear(p, 'a', microphone);
  microphone.tracks[0].stop();
  await hear(p, 'a', new HTMLMediaElement());
  assert.equal(audioSession.type, 'playback', 'closed before an <audio> takes over');
  p.stop(); t.mock.timers.tick(1000);
});
