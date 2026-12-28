// What recorded and live speech share: from the voice engine's sound and timings to one line with its words and mouth cues.
// Also runs the voice engine for live minds.

import { execFile } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { Worker } from 'node:worker_threads';
import { cuesFrom } from '../../voice/headtts.js';

/** The samples of a mono 16-bit WAV. */
function wav(bytes) {
  let at = 12;
  let rate = 0;
  while (at + 8 <= bytes.length) {
    const id = bytes.toString('latin1', at, at + 4);
    const size = bytes.readUInt32LE(at + 4);
    if (id === 'fmt ') rate = bytes.readUInt32LE(at + 12);
    if (id === 'data') return { rate, samples: Float32Array.from({ length: Math.min(size, bytes.length - at - 8) >> 1 }, (_, i) => bytes.readInt16LE(at + 8 + i * 2) / 32768) };
    at += 8 + size + (size & 1);
  }
  throw new Error('no sound in it');
}

export const asWav = (samples, rate) => {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return b;
};

const LEAD = 50; // ms kept before the first sound; the voice model leaves a third of a second

/** Cuts the silence at both ends and adds the pauses the script asks for, moving the cues with the sound. */
function edit({ samples, rate }, cues, gaps = {}) {
  const at = (ms) => Math.round((ms / 1000) * rate);
  const loud = (v) => Math.abs(v) > 0.006;
  const head = Math.max(0, samples.findIndex(loud) - at(LEAD));
  const tail = Math.min(samples.length, samples.findLastIndex(loud) + at(60));
  const cuts = Object.entries(gaps).map(([word, ms]) => {
    const i = cues.findIndex((c) => c.word === word);
    const next = cues.slice(i + 1).find((c) => c.word);
    if (i < 0 || !next) throw new Error(`no pause possible after "${word}"`);
    // The quietest 20 ms between the two words.
    let best = [Infinity, 0];
    for (let t = cues[i].t + cues[i].d * 0.5; t < next.t + 60; t += 5) { let sum = 0; for (let k = at(t); k < at(t + 20); k += 1) sum += samples[k] ** 2; if (sum < best[0]) best = [sum, t + 10]; }
    return { t: best[1], from: Math.min(best[1], next.t), ms }; // the next word is after the pause, even if its first sound began before it
  }).sort((a, b) => a.t - b.t);
  const parts = [];
  let from = head;
  for (const c of cuts) { parts.push(samples.subarray(from, at(c.t)), new Float32Array(at(c.ms))); from = at(c.t); }
  parts.push(samples.subarray(from, tail));
  const whole = Float32Array.from(parts.flatMap((p) => [...p]));
  const move = (t) => Math.round(t - (head / rate) * 1000 + cuts.filter((c) => c.from <= t).reduce((sum, c) => sum + c.ms, 0));
  const ms = Math.round((whole.length / rate) * 1000);
  const moved = cues.map((c) => {
    const t = Math.max(0, move(c.t));
    const cut = cuts.find((k) => k.from > c.t && k.from < c.t + c.d);
    return { ...c, t, d: (cut ? move(cut.from - 0.01) : Math.min(ms, move(c.t + c.d))) - t };
  }).filter((c) => c.d > 0);
  return { samples: whole, ms, cues: moved };
}

/** One finished line: { samples, rate, ms, cues }. timing is what the voice engine says about its own sound. */
export function line(bytes, timing, gaps) {
  const raw = wav(bytes);
  return { rate: raw.rate, ...edit(raw, cuesFrom(timing, raw.samples, raw.rate).cues, gaps) };
}

/**
 * The voice engine, kept running: speak(voice, text) gives { audio, ms, cues } and writes <out>/<name>/<n>.flac.
 * `headtts` is a local HeadTTS checkout with the voices already in it. Needs macOS afconvert.
 */
export async function startVoice({ headtts, out, name }) {
  const root = resolve(headtts);
  const dir = join(out, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const worker = new Worker(pathToFileURL(join(root, 'modules', 'worker-tts.mjs')));
  const waiting = new Map();
  let id = 0;
  await new Promise((ready, fail) => {
    worker.on('error', fail);
    worker.on('message', (m) => {
      if (m.type === 'ready') ready();
      if (m.type === 'audio') waiting.get(m.ref)?.ok(m.data);
      if (m.type === 'error') { const error = new Error(m.data.error); if (waiting.has(m.ref)) waiting.get(m.ref).fail(error); else fail(error); }
    });
    worker.postMessage({ type: 'connect', data: {
      transformersModule: '@huggingface/transformers', model: 'met4citizen/Kokoro-82M-v1.0-ONNX-HeadTTS', dtype: 'fp32', device: 'cpu',
      styleDim: 256, frameRate: 40, audioSampleRate: 24000, languages: ['en-us'], voices: [],
      dictionaryPath: join(root, 'dictionaries'), voicePath: join(root, 'voices'), deltaStart: 0, deltaEnd: 0, trace: 0,
    } });
  });
  return {
    async speak(voice, text) {
      const n = (id += 1);
      const { audio, audioEncoding, ...timing } = await new Promise((ok, fail) => {
        waiting.set(n, { ok, fail });
        worker.postMessage({ type: 'synthesize', id: n, data: { input: text, voice, language: 'en-us', speed: 1, audioEncoding: 'wav' } });
      }).finally(() => waiting.delete(n));
      const { samples, rate, ms, cues } = line(Buffer.from(audio), timing);
      const file = join(dir, `${n}.wav`);
      writeFileSync(file, asWav(samples, rate));
      await promisify(execFile)('/usr/bin/afconvert', ['-f', 'flac', '-d', 'flac', file, join(dir, `${n}.flac`)]);
      rmSync(file);
      return { audio: `${name}/${n}.flac`, ms, cues };
    },
    stop: () => worker.terminate(),
  };
}
