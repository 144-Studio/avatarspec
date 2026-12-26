// Speaks a list of sentences with Kokoro through a local HeadTTS checkout, and keeps its timings.
//
//   node tools/voice/synthesize.mjs --headtts <HeadTTS checkout> --in <sentences.json> --out <dir> --voices af_bella,am_michael
//
// Writes <out>/<voice>/<nn>.wav (24 kHz mono) and <nn>.json: text, words and visemes in milliseconds from the first
// sample. HeadTTS (MIT) and the Kokoro model and voices (Apache-2.0) are build tools here, not part of this repository.

import { createHash } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
for (const need of ['headtts', 'in', 'out', 'voices']) {
  if (!args[need]) throw new Error(`missing --${need}`);
}

const root = resolve(args.headtts);
const voices = args.voices.split(',');
const sentences = JSON.parse(await readFile(args.in, 'utf8'));
const PINS = JSON.parse(await readFile(new URL('synthesize.sha256.json', import.meta.url), 'utf8')); // every voice file must match
const MODEL = 'met4citizen/Kokoro-82M-v1.0-ONNX-HeadTTS';

for (const voice of voices) {
  const file = join(root, 'voices', `${voice}.bin`);
  if (!Object.hasOwn(PINS, voice)) throw new Error(`voice ${voice} has no pinned sha256`);
  let bytes = await readFile(file).catch(() => null), fetched = false;
  if (!bytes) {
    const res = await fetch(`https://huggingface.co/${MODEL}/resolve/main/voices/${voice}.bin`);
    if (!res.ok) throw new Error(`voice ${voice}: HTTP ${res.status}`);
    bytes = Buffer.from(await res.arrayBuffer());
    fetched = true;
  }
  if (createHash('sha256').update(bytes).digest('hex') !== PINS[voice]) throw new Error(`voice ${voice} does not match its pinned sha256`);
  if (fetched) await writeFile(file, bytes);
}

const worker = new Worker(pathToFileURL(join(root, 'modules/worker-tts.mjs')));
const waiting = new Map();
let ready;
const isReady = new Promise((ok) => { ready = ok; });
worker.on('message', (m) => {
  if (m.type === 'ready') ready();
  else if (m.type === 'audio') waiting.get(m.ref).ok(m.data);
  else if (m.type === 'error') waiting.get(m.ref).fail(new Error(m.data.error));
});
worker.on('error', (e) => { console.error(e); process.exit(1); });
worker.postMessage({
  type: 'connect',
  data: {
    transformersModule: '@huggingface/transformers', model: MODEL, dtype: args.dtype ?? 'fp32', device: 'cpu',
    styleDim: 256, frameRate: 40, audioSampleRate: 24000, languages: ['en-us'], voices: [],
    dictionaryPath: join(root, 'dictionaries'), voicePath: join(root, 'voices'),
    deltaStart: 0, deltaEnd: 0, // the model's own boundaries, not HeadTTS's animation padding
    trace: 0,
  },
});
await isReady;

let id = 0;
const say = (input, voice, speed) => new Promise((ok, fail) => {
  waiting.set(++id, { ok, fail });
  worker.postMessage({ type: 'synthesize', id, data: { input, voice, language: 'en-us', speed, audioEncoding: 'wav' } });
});

for (const voice of voices) {
  const dir = join(args.out, voice);
  await mkdir(dir, { recursive: true });
  for (const [i, item] of sentences.entries()) {
    const text = typeof item === 'string' ? item : item.text;
    const { audio, audioEncoding, ...timing } = await say(text, voice, Number(args.speed ?? 1));
    const name = String(i).padStart(3, '0');
    await writeFile(join(dir, `${name}.wav`), Buffer.from(audio));
    await writeFile(join(dir, `${name}.json`), JSON.stringify({ text, voice, ...timing }));
  }
  console.log(`${voice}: ${sentences.length} sentences`);
}
await worker.terminate();
