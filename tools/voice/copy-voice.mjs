// Copies the in-browser voice into demo/voice/vendor/ for local use. Nothing in that folder is committed but the notice.
//   node tools/voice/copy-voice.mjs --headtts <HeadTTS checkout, npm installed> --model <model_quantized.onnx>
// Every file must match its pinned sha256. Sources and licences: demo/voice/THIRD-PARTY.md.

import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const h = resolve(args.headtts), here = dirname(fileURLToPath(import.meta.url)), out = join(here, '../../demo/voice/vendor');
const HF = 'node_modules/@huggingface/transformers', MODEL = 'met4citizen/Kokoro-82M-v1.0-ONNX-HeadTTS', cache = `${HF}/.cache/${MODEL}`;
const FILES = [
  ...['worker-tts', 'utils', 'language', 'language-en-us'].map((f) => [join(h, `modules/${f}.mjs`), `headtts/${f}.mjs`]),
  [join(h, 'dictionaries/en-us.txt'), 'headtts/dictionaries/en-us.txt'],
  ...['af_heart', 'am_puck'].map((v) => [join(h, `voices/${v}.bin`), `voices/${v}.bin`]),
  [join(h, `${HF}/dist/transformers.min.js`), 'transformers/transformers.min.js'],
  ...['mjs', 'wasm'].map((x) => [join(h, `node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.${x}`), `transformers/ort-wasm-simd-threaded.asyncify.${x}`]),
  ...['config.json', 'tokenizer.json', 'tokenizer_config.json'].map((f) => [join(h, cache, f), `models/${MODEL}/${f}`]),
  [resolve(args.model), `models/${MODEL}/onnx/model_quantized.onnx`],
];
const pins = join(here, 'copy-voice.sha256.json'), sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
let known = null;
try { known = JSON.parse(readFileSync(pins, 'utf8')); } catch { if (!process.argv.includes('--pin')) throw new Error('no pinned hashes; run once with "--pin yes" and review them'); }
const found = Object.fromEntries(FILES.map(([from, to]) => [to, sha(from)]));
if (known) for (const [to, s] of Object.entries(found)) if (known[to] !== s) throw new Error(`${to} does not match its pinned sha256`);
if (!known) writeFileSync(pins, JSON.stringify(found, null, 2) + '\n');
for (const [from, to] of FILES) { mkdirSync(dirname(join(out, to)), { recursive: true }); copyFileSync(from, join(out, to)); }
console.log(`${FILES.length} files in demo/voice/vendor/`);
