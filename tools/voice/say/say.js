// Speech made in the page: HeadTTS (Kokoro) in a worker, then an ordinary performance file for <as-talk>.
import { FORMAT, Performance } from '../../../voice/performance.js';
import { cuesFrom } from '../../../voice/headtts.js';

const $ = (id) => document.getElementById(id), status = $('status'), talk = $('talk'), speak = $('speak');
const at = (path) => new URL(path, import.meta.url).href;
let worker = null, next = 0;
const waiting = new Map();

function voice() {
  worker ??= new Promise((ok, fail) => {
    const w = new Worker(at('vendor/headtts/worker-tts.mjs'), { type: 'module' });
    let ready = false;
    const broke = (e) => { worker = null; w.terminate(); fail(e); for (const line of waiting.values()) line.fail(e); };
    w.onerror = () => broke(new Error(ready ? 'The voice stopped working. Press Speak to start it again.' : 'The voice could not start. See tools/voice/copy-voice.mjs.'));
    w.onmessage = ({ data: m }) => {
      if (m.type === 'ready') { ready = true; ok(w); }
      else if (m.type === 'audio') waiting.get(m.ref)?.ok(m.data);
      else if (m.type === 'error') { const e = new Error(m.data?.error ?? 'The voice stopped working.'); if (m.ref == null) broke(e); else waiting.get(m.ref)?.fail(e); }
    };
    w.postMessage({ type: 'connect', data: {
      transformersModule: at('transformers-local.js'), model: 'met4citizen/Kokoro-82M-v1.0-ONNX-HeadTTS', dtype: 'q8', device: 'wasm',
      styleDim: 256, frameRate: 40, audioSampleRate: 24000, languages: ['en-us'], voices: ['af_heart'],
      dictionaryURL: at('vendor/headtts/dictionaries/'), voiceURL: at('vendor/voices/'), deltaStart: 0, deltaEnd: 0, trace: 0,
    } });
  });
  return worker;
}

/** Speaks a line and gives it back as a performance file, sound included. */
export async function perform(text) {
  const w = await voice(), id = ++next;
  const { audio, audioEncoding, ...timing } = await new Promise((ok, fail) => {
    waiting.set(id, { ok, fail });
    w.postMessage({ type: 'synthesize', id, data: { input: text, voice: 'af_heart', language: 'en-us', speed: 1, audioEncoding: 'wav' } });
  }).finally(() => waiting.delete(id));
  // 16-bit mono WAV with a 44-byte header, as HeadTTS writes it.
  const rate = new DataView(audio).getUint32(24, true), samples = Float32Array.from(new Int16Array(audio.slice(44)), (x) => x / 32768);
  const { cues, text: words } = cuesFrom(timing, samples, rate), length = Math.round((samples.length / rate) * 1000);
  const bytes = new Uint8Array(audio);
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  const p = new Performance({ type: 'performance', format: FORMAT, cast: { nova: { name: 'Nova', face: 'faces/moods.json' } }, durationMs: length + 200 });
  p.add({ at: 100, type: 'voice.start', agent: 'nova', data: { utterance: `said-${id}`, audio: `data:audio/wav;base64,${btoa(s)}`, text: words } });
  p.add({ at: 100, type: 'voice.cues', agent: 'nova', data: { utterance: `said-${id}`, cues } });
  p.add({ at: 100 + length, type: 'voice.end', agent: 'nova', data: { utterance: `said-${id}`, reason: 'completed' } });
  return p.toString();
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('text').value.trim();
  if (!text) { status.textContent = 'Type a line first.'; return; }
  speak.disabled = true;
  status.textContent = worker ? 'Making the voice…' : 'Loading the voice, about 120 MB. This happens once per visit.';
  try {
    const file = await perform(text);
    await talk.load(file, at('../../../demo/voice/'));
    status.textContent = '';
    await talk.play();
  } catch (error) { status.textContent = error.message; }
  speak.disabled = false;
});
