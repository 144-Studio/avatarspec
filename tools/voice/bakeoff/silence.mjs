// Does the mouth stay shut between sentences? The clips of a voice joined with 0.7 s of silence, as a live track has them.
//   node tools/voice/bakeoff/silence.mjs --audio <dir from synthesize.mjs> --model <listener model.json> [--voices a,b] [--show 5] [--noise 0.0003]
// Counts only time after a sentence's last sound (plus 250 ms) and before the next one's first (less 150 ms).

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Listener } from '../../../voice/listener.js';
import { isShut } from '../../../voice/mouth.js';
import { readWav } from './wav.mjs';

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const model = JSON.parse(readFileSync(args.model, 'utf8')), GAP = 700, noise = Number(args.noise ?? 0);
for (const voice of (args.voices ?? readdirSync(args.audio).sort().join(',')).split(',')) {
  const names = readdirSync(join(args.audio, voice)).filter((f) => f.endsWith('.wav')).sort();
  let listener, at = 0, quiet = 0, open = 0;
  const frames = [], spans = [];
  let seed = 1;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2147483648 - 1; };
  const feed = (samples) => listener.push(noise ? samples.map((s) => s + noise * rnd()) : samples, (f) => frames.push(f));
  for (const n of names) {
    const { samples, rate } = readWav(readFileSync(join(args.audio, voice, n))), timing = JSON.parse(readFileSync(join(args.audio, voice, n.replace('.wav', '.json')), 'utf8'));
    listener ??= new Listener(rate, model);
    const last = timing.visemes.length - 1;
    spans.push([at + timing.vtimes[0], at + timing.vtimes[last] + timing.vdurations[last]]);
    feed(samples); feed(new Float32Array((rate * GAP) / 1000));
    at += (samples.length / rate) * 1000 + GAP;
  }
  const bad = [];
  for (const f of frames) {
    const i = spans.findIndex(([, end], j) => f.t > end + 250 && f.t < (spans[j + 1]?.[0] ?? Infinity) - 150);
    if (i < 0) continue;
    quiet++;
    if (!isShut(f.v)) { open++; bad.push(`${names[i]} +${Math.round(f.t - spans[i][1])} ms ${f.v} level ${f.level.toFixed(2)}`); }
  }
  console.log(`${voice}: shut ${(100 - (100 * open) / quiet).toFixed(1)}% of ${(quiet / 100).toFixed(1)} s between sentences`);
  for (const b of bad.slice(0, Number(args.show ?? 0))) console.log(`  ${b}`);
}
