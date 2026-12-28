// Builds the recording Understudy speaks, demo/3d/understudy/hello.ndjson and hello.flac, from speech made by
// tools/voice/synthesize.mjs.
//   node tools/3d/make-hello.mjs <audio dir>      (needs macOS afconvert, for FLAC)
// hello.json holds the words and the voice; the speech is <audio dir>/<voice>/000.wav. The line says that it uses
// every mouth shape, so this stops if one is missing by the time it says so.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FORMAT, Performance } from '../../voice/performance.js';
import { cuesFrom } from '../../voice/headtts.js';
import { readWav } from '../voice/bakeoff/wav.mjs';

const SHAPES = ['sil', 'PP', 'FF', 'TH', 'DD', 'kk', 'CH', 'SS', 'nn', 'RR', 'aa', 'E', 'ih', 'oh', 'ou'];
const dir = join(import.meta.dirname, '../../demo/3d/understudy');
const { title, consent, agent, name, voice, text } = JSON.parse(readFileSync(join(import.meta.dirname, 'hello.json'), 'utf8'));
const from = join(process.argv[2], voice, '000'), { samples, rate } = readWav(readFileSync(`${from}.wav`));
const spoken = cuesFrom(JSON.parse(readFileSync(`${from}.json`, 'utf8')), samples, rate);
if (spoken.text !== text) throw new Error('the speech is not of the words in hello.json');
const print = (s) => s.replaceAll("'", "’"); // the captions use a printed apostrophe, as the page does

const claim = spoken.cues.find((c) => c.word === 'them.'), used = new Set(spoken.cues.filter((c) => c.viseme && c.t < claim.t + claim.d).map((c) => c.viseme));
used.add('sil'); // the mouth is shut before it starts
const missing = SHAPES.filter((v) => !used.has(v));
if (missing.length) throw new Error(`it has not used ${missing.join(', ')} by the time it says so`);

execFileSync('/usr/bin/afconvert', ['-f', 'flac', '-d', 'flac', `${from}.wav`, join(dir, 'hello.flac')]);
const start = 300, end = start + Math.round((samples.length / rate) * 1000), utterance = 'hello';
const p = new Performance({ type: 'performance', format: FORMAT, title, made: 'scripted', consent, cast: { [agent]: { name, voice: `Kokoro-82M, stock voice ${voice}`, voiceLicense: 'Apache-2.0' } }, durationMs: end + 400 });
p.add({ at: start, type: 'state.changed', agent, data: { state: 'speaking' } });
p.add({ at: start, type: 'voice.start', agent, data: { utterance, audio: 'hello.flac', sha256: createHash('sha256').update(readFileSync(join(dir, 'hello.flac'))).digest('hex'), text: print(text) } });
p.add({ at: start, type: 'voice.cues', agent, data: { utterance, cues: spoken.cues.map((c) => (c.word ? { ...c, word: print(c.word) } : c)) } });
p.add({ at: end, type: 'voice.end', agent, data: { utterance, reason: 'completed' } });
p.add({ at: end, type: 'state.changed', agent, data: { state: 'idle' } });
writeFileSync(join(dir, 'hello.ndjson'), p.toString());
console.log(`${end - start} ms, all ${SHAPES.length} mouth shapes used by ${claim.t} ms`);
