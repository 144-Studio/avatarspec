// Turns synthesised speech (synthesize.mjs) into training frames for the mouth listener.
//   node tools/voice/train/make-data.mjs <audio dir> <out prefix> [variants per clip]
// Writes <prefix>.f32 (26 bands per 10 ms frame), <prefix>.u8 (a viseme index per frame) and <prefix>.json (clip lengths).
// Each clip is varied (level, speed and pitch, tilt, bandwidth, noise, silence) so one engine's sound is not learned.

import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BANDS, Features, HOP_MS } from '../../../voice/features.js';
import { truthOf } from '../bakeoff/score.mjs';
import { readWav } from '../bakeoff/wav.mjs';

export const VISEMES = ['sil', 'PP', 'FF', 'TH', 'DD', 'kk', 'CH', 'SS', 'nn', 'RR', 'aa', 'E', 'I', 'O', 'U'];
const [dir, prefix, variants = '4'] = process.argv.slice(2);

let seed = 7;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const between = (a, b) => a + (b - a) * rnd();

function vary({ samples, rate }, plain) {
  const speed = plain ? 1 : between(0.82, 1.22), pad = Math.round(rate * between(0.1, 0.5));
  const gain = plain ? 1 : 10 ** between(-1, 0.1), tilt = plain ? 0 : between(-0.5, 0.6);
  const cut = !plain && rnd() < 0.3 ? between(3400, 6000) : 0, noise = plain ? 0 : 10 ** between(-4.5, -2.3);
  const out = new Float32Array(samples.length + pad * 2);
  const k = cut ? 1 - Math.exp((-2 * Math.PI * cut) / rate) : 1;
  let prev = 0, a = 0, b = 0, hiss = 0;
  for (let i = 0; i < out.length; i++) {
    const s = samples[i - pad] ?? 0;
    let x = s - tilt * prev;
    prev = s;
    a += k * (x - a); b += k * (a - b); x = b;
    hiss = 0.6 * hiss + 0.4 * (rnd() * 2 - 1);
    out[i] = Math.max(-1, Math.min(1, gain * (x + noise * hiss)));
  }
  return { samples: out, rate: rate * speed, speed, padMs: (pad / rate) * 1000 };
}

const feats = [], labels = [], lengths = [];
for (const voice of (await readdir(dir)).sort()) {
  for (const f of (await readdir(join(dir, voice))).filter((x) => x.endsWith('.json')).sort()) {
    const timing = JSON.parse(await readFile(join(dir, voice, f), 'utf8'));
    const audio = readWav(await readFile(join(dir, voice, f.replace('.json', '.wav'))));
    const truth = truthOf(timing, audio);
    for (let v = 0; v < Number(variants); v++) {
      const x = vary(audio, v === 0), fe = new Features(x.rate);
      let n = 0;
      fe.push(x.samples, (bands) => {
        const t = (n * HOP_MS + HOP_MS - 12.5) * x.speed - x.padMs; // the middle of the window, on the clip's own clock
        const s = truth.find((q) => t >= q.t0 && t < q.t1);
        feats.push(Float32Array.from(bands));
        labels.push(VISEMES.indexOf(s ? s.v : 'sil'));
        n++;
      });
      lengths.push(n);
    }
  }
}
const flat = new Float32Array(feats.length * BANDS);
feats.forEach((f, i) => flat.set(f, i * BANDS));
await writeFile(`${prefix}.f32`, Buffer.from(flat.buffer));
await writeFile(`${prefix}.u8`, Uint8Array.from(labels));
await writeFile(`${prefix}.json`, JSON.stringify({ bands: BANDS, visemes: VISEMES, lengths }));
console.log(`${lengths.length} clips, ${feats.length} frames`);
