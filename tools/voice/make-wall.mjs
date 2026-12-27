// Builds the Wall's recording, demo/wall/wall.ndjson and sound/, from speech made by synthesize.mjs.
//   node tools/voice/make-wall.mjs <audio dir>      (needs macOS afconvert, for FLAC)
// script.json holds the cast and the lines; line n of a voice is <audio dir>/<voice>/<nnn>.wav. A line with `cutAt` is
// cut off halfway through that word by the next line, and its sound file ends there too.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FORMAT, Performance } from '../../voice/performance.js';
import { cuesFrom } from '../../voice/headtts.js';
import { readWav } from './bakeoff/wav.mjs';

const dir = join(dirname(fileURLToPath(import.meta.url)), '../../demo/wall');
const { title, consent, cast, lines } = JSON.parse(readFileSync(join(dir, 'script.json'), 'utf8'));
const LEAD = 300, REPLY = 650;

function writeWav(path, samples, rate) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((s, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), 44 + i * 2));
  writeFileSync(path, b);
}

const said = lines.map(({ agent, cutAt }, i) => {
  const from = join(process.argv[2], cast[agent].voice, String(i).padStart(3, '0')), { samples, rate } = readWav(readFileSync(`${from}.wav`));
  const { cues, text } = cuesFrom(JSON.parse(readFileSync(`${from}.json`, 'utf8')), samples, rate);
  const word = cutAt && cues.find((c) => c.word === cutAt);
  if (cutAt && !word) throw new Error(`no word "${cutAt}" in line ${i + 1}`);
  const ms = word ? Math.round(word.t + word.d * 0.6) : Math.round((samples.length / rate) * 1000);
  const onset = Math.round((samples.findIndex((s) => Math.abs(s) > 0.02) / rate) * 1000);
  const heard = Float32Array.from(samples.subarray(0, Math.round((ms / 1000) * rate)));
  if (word) for (let k = 0, n = Math.round(rate * 0.03); k < n; k++) heard[heard.length - 1 - k] *= k / n; // no click
  const file = `sound/w${i + 1}.flac`, wav = join(process.argv[2], `w${i + 1}.wav`);
  writeWav(wav, heard, rate);
  execFileSync('/usr/bin/afconvert', ['-f', 'flac', '-d', 'flac', wav, join(dir, file)]);
  rmSync(wav);
  while (word && cues.some((c) => c.word && c.t >= ms)) cues.splice(cues.findIndex((c) => c.word && c.t >= ms), 1); // words nobody hears would give the cut away
  return { agent, utterance: `w${i + 1}`, file, cues, text, ms, onset, cut: !!word };
});

const frames = [], add = (at, type, agent, data) => frames.push({ at, type, agent, data }), person = (id) => cast[id].kind === 'person';
let at = LEAD;
said.forEach((l, i) => {
  const before = said[i - 1], start = before?.cut ? at - l.onset : at; // a cut happens when the other voice can be heard
  if (person(l.agent)) add(at, 'voice.input', before.agent, { speaking: true });
  if (before) add(before.end, 'voice.end', before.agent, { utterance: before.utterance, reason: before.cut ? 'interrupted' : 'completed', ...(before.cut && { heard: before.ms }) });
  if (before && !person(before.agent)) add(before.end, 'state.changed', before.agent, { state: 'listening' });
  if (before && person(before.agent)) add(before.end, 'voice.input', l.agent, { speaking: false });
  if (!person(l.agent)) add(start, 'state.changed', l.agent, { state: 'speaking' });
  add(start, 'voice.start', l.agent, { utterance: l.utterance, audio: l.file, sha256: createHash('sha256').update(readFileSync(join(dir, l.file))).digest('hex'), text: l.text });
  add(start, 'voice.cues', l.agent, { utterance: l.utterance, cues: l.cues });
  l.end = start + l.ms;
  at = l.end + (l.cut ? 0 : REPLY);
});
const last = said.at(-1);
add(last.end, 'voice.end', last.agent, { utterance: last.utterance, reason: 'completed' });
add(last.end, 'state.changed', last.agent, { state: 'idle' });

const p = new Performance({ type: 'performance', format: FORMAT, title, made: 'scripted', consent, cast: Object.fromEntries(Object.entries(cast).map(([id, { name, kind, voice }]) => [id, { name, ...(kind && { kind }), voice: `Kokoro-82M, stock voice ${voice}`, voiceLicense: 'Apache-2.0' }])), durationMs: last.end + 400 });
for (const f of frames.map((f, i) => [f, i]).sort(([a, i], [b, j]) => a.at - b.at || i - j)) p.add(f[0]);
writeFileSync(join(dir, 'wall.ndjson'), p.toString());
console.log(said.map((l) => `${l.utterance} ${l.agent} ${l.end - l.ms}-${l.end} ms${l.cut ? ', cut off' : ''}`).join('\n'));
