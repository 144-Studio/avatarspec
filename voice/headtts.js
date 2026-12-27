// Turns speech from HeadTTS (Kokoro, in the browser or in Node) into mouth cues and words. Draft. Pure.
//
// HeadTTS gives visemes and words with times. Four things are put right here:
//   - Kokoro reports the sounds made with the lips (p, b, m, f, v) late, so those start 60 ms earlier and end 40 ms earlier.
//     Over 700 spoken lines, the lips were open again about 40 to 80 ms before the end Kokoro gives.
//   - The vowels in "wide", "now" and "boy" glide from one shape to another. HeadTTS names only the last, so the first is added.
//   - The pause after a word counts as part of its last sound. An open shape ends when the voice has faded.
//   - Each open shape gets a weight from how loud it is.

import { isShut, viseme } from './mouth.js';

const LEAD = 60, OPENS = 40, LIPS = new Set(['p', 'b', 'm', 'f', 'v']);
const GLIDES = { I: 'aa', W: 'aa', Y: 'oh' }, GLIDE = 2 / 3; // how each starts, and for how much of its time
const VOWELS = new Set(['aa', 'E', 'ih', 'oh', 'ou']), SEEN = 130; // ms a vowel needs to show, when shut lips before it are held for some of that
const FADED = 0.001, PAUSE = 80; // 30 dB below the loudest 50 ms, and how long that lasts before it is a pause

/** `loud`: how loud `samples` are between two times, 0 to 1 against the loudest 50 ms: 1 is the peak, 0 is 18 dB below it. `heard`: when the voice was last heard between them. */
function loudness(samples, rate) {
  const step = Math.round(rate * 0.01), energy = [];
  for (let i = 0; i < samples.length; i += step) { let s = 0; for (let k = i; k < Math.min(samples.length, i + step); k++) s += samples[k] ** 2; energy.push(s / step); }
  const mean = (a, b) => { let s = 0, n = 0; for (let i = Math.max(0, Math.floor(a / 10)); i < Math.min(energy.length, Math.max(Math.ceil(b / 10), Math.floor(a / 10) + 1)); i++) { s += energy[i]; n++; } return n ? s / n : 0; };
  let peak = 1e-9;
  for (let i = 0; i + 5 <= energy.length; i++) peak = Math.max(peak, mean(i * 10, i * 10 + 50));
  return {
    loud: (a, b) => Math.max(0, Math.min(1, 1 + (10 * Math.log10(mean(a, b) / peak + 1e-9)) / 18)),
    heard: (a, b) => { let t = Math.min(b, energy.length * 10); while (t > a && mean(t - 10, t) < peak * FADED) t -= 10; return Math.max(a, t); },
  };
}

/** @returns {{ cues: object[], text: string }} cues for one voice.cues message: shapes, then words */
export function cuesFrom({ visemes, vtimes, vdurations, phonemes = [], words = [], wtimes = [], wdurations = [] }, samples, rate) {
  const { loud, heard } = loudness(samples, rate), out = [];
  let early = 0; // how much sooner the sound before this one ended
  visemes.forEach((name, i) => {
    const v = viseme(name), last = out[out.length - 1], lips = last && LIPS.has(phonemes[i]);
    let t = vtimes[i];
    if (lips || early) t = Math.max(last.t + 20, t - (lips ? LEAD : early));
    const end = Math.max(t + 20, vtimes[i] + vdurations[i] - (lips ? OPENS : 0));
    early = lips ? OPENS : 0;
    if (last && last.t + last.d > t) last.d = t - last.t;
    out.push({ t, d: end - t, viseme: v, from: GLIDES[phonemes[i]] });
  });
  for (const c of out) {
    const until = heard(c.t, c.t + c.d);
    if (c.t + c.d - until > PAUSE && !isShut(c.viseme)) c.d = Math.max(VOWELS.has(c.viseme) ? Math.min(c.d, SEEN) : 20, until - c.t);
  }
  const parts = out.flatMap(({ t, d, viseme: v, from }) => {
    const first = Math.max(d * GLIDE, SEEN);
    if (!from) return [{ t, d, viseme: v }];
    return d - first < 20 ? [{ t, d, viseme: from }] : [{ t, d: first, viseme: from }, { t: t + first, d: d - first, viseme: v }];
  });
  const cues = parts.filter((c) => c.d > 0).map((c) => ({ t: Math.round(c.t), d: Math.round(c.d), viseme: c.viseme, weight: c.viseme === 'sil' ? 0 : isShut(c.viseme) ? 1 : +Math.max(0.15, loud(c.t, c.t + c.d)).toFixed(2) }));
  // HeadTTS gives each word with its trailing space, and punctuation on its own; captions want "word,".
  const said = [];
  words.forEach((w, i) => {
    const word = w.trim();
    if (!word) return;
    if (said.length && /^[^\p{L}\p{N}]+$/u.test(word)) said[said.length - 1].word += word;
    else said.push({ t: Math.round(wtimes[i]), d: Math.round(wdurations[i]), word });
  });
  return { cues: [...cues, ...said], text: said.map((w) => w.word).join(' ') };
}
