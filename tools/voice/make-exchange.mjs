// Builds the scripted exchange in demo/voice/ from speech made by synthesize.mjs.
//   node tools/voice/make-exchange.mjs <audio dir>      (needs macOS afconvert, for FLAC)
// exchange.json holds the cast and the lines; line n of a voice is <audio dir>/<voice>/<nnn>.wav.

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FORMAT, Performance } from '../../voice/performance.js';
import { cuesFrom } from '../../voice/headtts.js';
import { readWav } from './bakeoff/wav.mjs';

const dir = join(dirname(fileURLToPath(import.meta.url)), '../../demo/voice/exchange');
const { cast, lines } = JSON.parse(readFileSync(join(dir, 'exchange.json'), 'utf8'));
const p = new Performance({ type: 'performance', format: FORMAT, title: 'A short introduction', made: 'scripted', cast: Object.fromEntries(Object.entries(cast).map(([id, { name, face, voice }]) => [id, { name, face, voice: `Kokoro-82M, stock voice ${voice}`, voiceLicense: 'Apache-2.0' }])) });
let at = 300;
const others = (id) => Object.keys(cast).filter((x) => x !== id);
lines.forEach(({ agent }, i) => {
  const from = join(process.argv[2], cast[agent].voice, String(i).padStart(3, '0')), utterance = `u${i + 1}`, file = `${utterance}.flac`;
  const audio = readWav(readFileSync(`${from}.wav`)), { cues, text } = cuesFrom(JSON.parse(readFileSync(`${from}.json`, 'utf8')), audio.samples, audio.rate);
  execFileSync('/usr/bin/afconvert', ['-f', 'flac', '-d', 'flac', `${from}.wav`, join(dir, file)]);
  p.add({ at, type: 'state.changed', agent, data: { state: 'speaking' } });
  for (const id of others(agent)) p.add({ at, type: 'state.changed', agent: id, data: { state: 'listening' } });
  p.add({ at, type: 'voice.start', agent, data: { utterance, audio: `exchange/${file}`, sha256: createHash('sha256').update(readFileSync(join(dir, file))).digest('hex'), text } });
  p.add({ at, type: 'voice.cues', agent, data: { utterance, cues } });
  at += Math.round((audio.samples.length / audio.rate) * 1000);
  p.add({ at, type: 'voice.end', agent, data: { utterance, reason: 'completed' } });
  p.add({ at, type: 'state.changed', agent, data: { state: 'idle' } });
  at += 250;
});
p.header.durationMs = at;
writeFileSync(join(dir, '../exchange.ndjson'), p.toString());
console.log(`${lines.length} lines, ${(at / 1000).toFixed(1)} s`);
