// Builds the one line every 2D avatar says on its own page, demo/voice/line.ndjson and line.flac, from speech made by
// synthesize.mjs.
//   node tools/voice/make-line.mjs <audio dir>      (needs macOS afconvert, for FLAC)
// The speech is <audio dir>/am_puck/000.wav and 000.json.

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FORMAT, Performance } from '../../voice/performance.js';
import { cuesFrom } from '../../voice/headtts.js';
import { readWav } from './bakeoff/wav.mjs';

const dir = join(import.meta.dirname, '../../demo/voice'), voice = 'am_puck', from = join(process.argv[2], voice, '000');
const audio = readWav(readFileSync(`${from}.wav`)), { cues, text } = cuesFrom(JSON.parse(readFileSync(`${from}.json`, 'utf8')), audio.samples, audio.rate);
execFileSync('/usr/bin/afconvert', ['-f', 'flac', '-d', 'flac', `${from}.wav`, join(dir, 'line.flac')]);
const agent = 'avatar', utterance = 'line', durationMs = Math.round((audio.samples.length / audio.rate) * 1000);
const p = new Performance({ type: 'performance', format: FORMAT, title: 'One line for every avatar', made: 'scripted', cast: { [agent]: { name: 'Avatar', voice: `Kokoro-82M, stock voice ${voice}`, voiceLicense: 'Apache-2.0' } }, durationMs });
p.add({ at: 0, type: 'voice.start', agent, data: { utterance, audio: 'line.flac', sha256: createHash('sha256').update(readFileSync(join(dir, 'line.flac'))).digest('hex'), text } });
p.add({ at: 0, type: 'voice.cues', agent, data: { utterance, cues } });
p.add({ at: durationMs, type: 'voice.end', agent, data: { utterance, reason: 'completed' } });
writeFileSync(join(dir, 'line.ndjson'), p.toString());
console.log(`${(durationMs / 1000).toFixed(1)} s: ${text}`);
