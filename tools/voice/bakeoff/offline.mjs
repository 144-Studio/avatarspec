// The deterministic half of the lip-sync bake-off: the same audio through each analyser, no browser, no clock.
//
//   node tools/voice/bakeoff/offline.mjs --headaudio <HeadAudio checkout> --wawa <its built entry file> --audio <dir from synthesize.mjs> \
//     [--model <listener model.json>] [--truth audio|fixed|raw] [--voices a,b] [--only <method prefix>] [--delay ms] [--shut 0.3,0.4]
//
// HeadAudio runs its own processor. wawa-lipsync needs an AnalyserNode, so `analyser()` reproduces the Web Audio
// definition of getByteFrequencyData and the package's own rules run on top of it (see wawa.mjs). Live playback in a
// browser is measured separately, by live.html.

import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { options } from '../cli.mjs';
import { scoreSentence, total, truthOf } from './score.mjs';
import { readWav, loudness } from './wav.mjs';
import { loadWawa, to48k } from './wawa.mjs';
import { Listener } from '../../../voice/listener.js';

const args = options(['headaudio', 'wawa', 'audio']);
const ha = resolve(args.headaudio);
const { Processor } = await import(pathToFileURL(join(ha, 'modules/processor.mjs')));
const { Training } = await import(pathToFileURL(join(ha, 'modules/training.mjs')));
const modelBytes = await readFile(join(ha, 'dist/model-en-mixed.bin'));
const wawaTrack = await loadWawa(await import(pathToFileURL(resolve(args.wawa))));
const NAMES = ['aa', 'E', 'I', 'O', 'U', 'PP', 'SS', 'TH', 'DD', 'FF', 'kk', 'nn', 'RR', 'CH', 'sil'];
const FRAME = 1000 / 60;

globalThis.fetch = async () => new Response(modelBytes); // loadModel() reads a URL; the file is already in memory
const { model } = await new Training().loadModel('memory:model');

function headAudioTrack({ samples, rate }, { minMs }) {
  const events = [];
  let now = 0;
  const p = new Processor({ sampleRate: rate }, { port: { onmessage: null, postMessage: (o) => events.push({ ...o, at: now }) } });
  p._onmessage({ data: { event: 'model', model: structuredClone(model) } });
  for (let i = 0; i < samples.length; i += 128) {
    now = ((i + 128) / rate) * 1000;
    p.process(samples.subarray(i, i + 128));
  }
  const track = [];
  let v = 'sil', since = -Infinity, e = 0;
  for (let t = 0; t < now; t += FRAME) {
    for (; e < events.length && events[e].at <= t; e++) { // the node's own hold rule, on audio time
      const m = events[e];
      if (m.event === 'viseme') { const n = NAMES[m.viseme] ?? 'sil'; if (n !== v && m.at - since >= minMs) { v = n; since = m.at; } }
      else if (m.event === 'ended') { v = 'sil'; since = -Infinity; }
    }
    track.push({ t, v });
  }
  return track;
}

function amplitudeTrack({ samples, rate }, { shut }) {
  const track = [], n = Math.round(rate * 0.02);
  let peak = 0.05;
  for (let t = 0; t < (samples.length / rate) * 1000; t += FRAME) {
    const end = Math.round((t / 1000) * rate);
    let s = 0;
    for (let i = Math.max(0, end - n); i < end; i++) s += samples[i] ** 2;
    const rms = Math.sqrt(s / n);
    peak = Math.max(rms, peak * 0.997);
    track.push({ t, v: rms < Math.max(0.004, shut * peak) ? 'sil' : 'aa' });
  }
  return track;
}

const ours = args.model ? JSON.parse(await readFile(args.model, 'utf8')) : null;
function listenerTrack({ samples, rate }, options) {
  const l = new Listener(rate, ours, options), frames = [], track = [];
  l.push(samples, (f) => frames.push(f));
  let e = 0, v = 'sil';
  for (let t = 0; t < (samples.length / rate) * 1000; t += FRAME) {
    while (e < frames.length && frames[e].t + l.latencyMs <= t) v = frames[e++].v;
    track.push({ t, v });
  }
  return track;
}

const METHODS = {
  ...(ours && Object.fromEntries((args.shut ?? '0.4').split(',').map((s) => [`listener (shut at ${s})`, (a) => listenerTrack(a, { shutAt: Number(s) })]))),
  'headaudio (defaults, 120 ms hold)': (a) => headAudioTrack(a, { minMs: 120 }),
  'headaudio (no hold)': (a) => headAudioTrack(a, { minMs: 0 }),
  'headaudio (50 ms hold)': (a) => headAudioTrack(a, { minMs: 50 }),
  'wawa-lipsync': (a) => wawaTrack(to48k(a)),
  'amplitude (15% of peak)': (a) => amplitudeTrack(a, { shut: 0.15 }),
  'amplitude (30% of peak)': (a) => amplitudeTrack(a, { shut: 0.3 }),
};

if (args.only) for (const k of Object.keys(METHODS)) if (!k.startsWith(args.only)) delete METHODS[k];
if (!Object.keys(METHODS).length) throw new Error(`no method starts with "${args.only}"`);
// One audio delay per method for every voice: a player can't pick a different one for each speaker. --delay fixes it.
const delays = args.delay ? [Number(args.delay)] : [0, 20, 40, 60, 80, 100, 120];
const voices = [];
for (const voice of (args.voices ?? (await readdir(args.audio)).sort().join(',')).split(',')) {
  const clips = [];
  for (const f of (await readdir(join(args.audio, voice))).filter((x) => x.endsWith('.json')).sort()) {
    const timing = JSON.parse(await readFile(join(args.audio, voice, f), 'utf8'));
    const audio = readWav(await readFile(join(args.audio, voice, f.replace('.json', '.wav'))));
    clips.push({ audio, truth: truthOf(timing, audio, args.truth), loud: loudness(audio) });
  }
  voices.push({ voice, clips });
}
const rows = [];
for (const [method, run] of Object.entries(METHODS)) {
  const tracks = voices.map((v) => v.clips.map((c) => run(c.audio)));
  let best = null;
  for (const delay of delays) {
    const scores = voices.map((v, i) => v.clips.map((c, j) => scoreSentence(c.truth, tracks[i][j].map((f) => ({ t: f.t - delay, v: f.v })), c.loud)));
    const all = total(scores.flat());
    if (!best || all.within80 > best.all.within80) best = { delay, scores, all };
  }
  voices.forEach((v, i) => rows.push({ method, voice: v.voice, audioDelayMs: best.delay, ...total(best.scores[i]) }));
  rows.push({ method, voice: 'ALL', audioDelayMs: best.delay, ...best.all });
}
console.table(rows);
