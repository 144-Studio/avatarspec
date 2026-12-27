// Turns speech made by the voice build's synthesize.mjs into what a recording needs: one FLAC a line, and one JSON file
// with every line's length, words and mouth cues. The recorder reads only the JSON, so recording needs no audio.
//
//   node tools/worlds/voices.mjs <audio dir> lever        (needs macOS afconvert, for FLAC)
//
// Line n of scripts/<name>-lines.json is <audio dir>/<voice>/<nnn>.wav and .json.

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asWav, line } from './speech.mjs';

const [, , audio, name] = process.argv;
const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', '..', 'demo', 'worlds', 'performances', name);
const { voices, lines } = JSON.parse(readFileSync(join(here, 'scripts', `${name}-lines.json`), 'utf8'));

/** The converter signs each file with its maker's name. The same number of letters goes in its place; the sound is untouched. */
function unbrand(file) {
  const bytes = readFileSync(file);
  const at = bytes.subarray(0, 8192).indexOf('Apple');
  if (at > 0) { bytes.write('voice', at, 'latin1'); writeFileSync(file, bytes); }
}

mkdirSync(out, { recursive: true });
const made = {};
Object.entries(lines).forEach(([id, { agent, text, gaps }], i) => {
  const from = join(audio, voices[agent], String(i).padStart(3, '0'));
  const { samples, rate, ms, cues } = line(readFileSync(`${from}.wav`), JSON.parse(readFileSync(`${from}.json`, 'utf8')), gaps);
  writeFileSync(`${from}-cut.wav`, asWav(samples, rate));
  execFileSync('/usr/bin/afconvert', ['-f', 'flac', '-d', 'flac', `${from}-cut.wav`, join(out, `${id}.flac`)]);
  unbrand(join(out, `${id}.flac`));
  made[id] = { agent, text, audio: `${name}/${id}.flac`, ms, cues };
});
writeFileSync(join(here, 'scripts', `${name}-voices.json`), `{\n${Object.entries(made).map(([id, v]) => `  ${JSON.stringify(id)}: ${JSON.stringify(v)}`).join(',\n')}\n}\n`);
for (const [id, v] of Object.entries(made)) console.log(id.padEnd(8), `${(v.ms / 1000).toFixed(2)} s`, v.cues.filter((c) => c.word).map((c) => `${c.word}@${c.t}`).join(' '));
