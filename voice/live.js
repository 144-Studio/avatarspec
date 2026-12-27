// Mouth cues from a live audio track (a MediaStream, an <audio> element or any Web Audio node). Draft.
//
// The track is read through an AnalyserNode, so there is no worklet file to serve and it works under a strict CSP. The
// listener answers a little after the sound, so the sound is played through a delay of the same length: what you hear
// and what you see belong together. Nothing is recorded or sent anywhere.

import { Listener } from './listener.js';
import { isShut, viseme } from './mouth.js';

const SIZE = 16384; // about a third of a second at 48 kHz: how late a poll may be before sound is missed

/** Turns what the listener hears, frame by frame, into cues: one for each change worth drawing. */
const changes = (onCue) => {
  let now = null;
  return ({ t, v, level }) => {
    const shut = isShut(v), weight = v === 'sil' ? 0 : shut ? 1 : Math.max(0.15, (level - 0.4) / 0.6); // 1 is the recent peak
    if (now && now.v === v && (shut || Math.abs(weight - now.weight) < 0.2)) return;
    now = { v, weight };
    // The model says I, O and U; a voice source writes ih, oh and ou.
    onCue({ t: Math.round(t), viseme: viseme(v), weight: +weight.toFixed(2) });
  };
};

/** Cues for a whole sound that came without any. It rests now and then, so the page stays awake, and gives up with null once `wanted` says no. */
export const cuesFromSound = async (samples, rate, model, wanted = () => true) => {
  const cues = [], listener = new Listener(rate, model), hear = changes((cue) => cues.push(cue));
  for (let i = 0; i < samples.length; i += rate) {
    listener.push(samples.subarray(i, i + rate), hear);
    if (i % (10 * rate) === 0) await new Promise((ok) => { setTimeout(ok); });
    if (!wanted()) return null;
  }
  cues.push({ t: Math.round((samples.length / rate) * 1000), viseme: 'sil', weight: 0 });
  return cues;
};

export class LiveCues {
  /**
   * @param {AudioContext} context
   * @param {AudioNode} source   the voice
   * @param {object} model       the trained listener
   * @param {(cue: { t: number, viseme: string, weight: number }) => void} onCue  t: ms since start() on the voice's clock
   */
  constructor(context, source, model, onCue, { output = context.destination, delayMs, ...options } = {}) {
    this.context = context;
    this.source = source;
    this.onCue = onCue;
    this.listener = new Listener(context.sampleRate, model, options);
    this.tap = new AnalyserNode(context, { fftSize: SIZE, smoothingTimeConstant: 0 });
    /** Sound is this late, and so is `position`. A little more than the listener needs, to cover one drawn frame. */
    this.delayMs = delayMs ?? this.listener.latencyMs + 17;
    this.delay = new DelayNode(context, { delayTime: this.delayMs / 1000, maxDelayTime: 1 });
    this.gain = new GainNode(context);
    source.connect(this.tap);
    source.connect(this.delay).connect(this.gain);
    if (output) this.gain.connect(output);
    this.buffer = new Float32Array(SIZE);
    this.missed = 0;
    this.costMs = 0;
  }

  start() {
    this.from = this.context.currentTime;
    this.read = 0;
    this.hear = changes(this.onCue);
    this.timer = setInterval(() => this.poll(), 50); // drawing polls too; this keeps the sound flowing when it doesn't
  }

  /** Where the listener's ears are, in ms since start(). */
  get position() { return Math.max(0, (this.context.currentTime - this.from) * 1000 - this.delayMs); }

  poll() {
    const { context, listener } = this, began = performance.now();
    this.tap.getFloatTimeDomainData(this.buffer);
    const total = Math.round((context.currentTime - this.from) * context.sampleRate);
    let fresh = total - this.read;
    if (fresh <= 0) return;
    if (fresh > SIZE) { this.missed += fresh - SIZE; listener.push(new Float32Array(fresh - SIZE), () => {}); fresh = SIZE; }
    this.read = total;
    listener.push(this.buffer.subarray(SIZE - fresh), this.hear);
    this.costMs = performance.now() - began;
  }

  /** Fades out fast (an interruption) and lets go of the track. */
  stop(fadeMs = 40) {
    clearInterval(this.timer);
    const { gain, context } = this;
    gain.gain.setValueAtTime(gain.gain.value, context.currentTime);
    gain.gain.linearRampToValueAtTime(0, context.currentTime + fadeMs / 1000);
    setTimeout(() => { this.source.disconnect(this.tap); this.source.disconnect(this.delay); gain.disconnect(); }, fadeMs + 30);
  }
}

/**
 * Splits words into caption pages of at most `room` characters, as [word, index] pairs. A page ends at the end of a
 * sentence or at a colon if it can, then at a comma, then between any two words. One or two words are never left
 * alone, unless they are a sentence or the page is very narrow. A page is only closed by the words that overflow it, so words that arrive later
 * never move an earlier break.
 */
export function captionPages(words, room = 74) {
  const pages = [], size = (from, to) => words.slice(from, to).reduce((n, w) => n + w.word.length + 1, -1);
  let from = 0;
  for (let i = 1; i < words.length; i++) {
    if (size(from, i + 1) <= room) continue;
    const last = i - 3, find = (mark, end = last) => { for (let k = end; k >= from + 2; k--) if (mark.test(words[k].word)) return k + 1; return 0; };
    const to = Math.max(find(/[.!?]["'”’)]*$/, i - 1), find(/[:;]["'”’)]*$/)) || find(/,["'”’)]*$/) || (last >= from + 2 ? last + 1 : i); // too narrow for three words on each side: fill the page
    pages.push([from, to]);
    from = to;
  }
  pages.push([from, words.length]);
  return pages.map(([a, b]) => words.slice(a, b).map((w, k) => [w, a + k]));
}

/** The letters of a word without the punctuation at its end. One step per letter: a pattern would take far longer on a long word. */
function bare(word) {
  const letters = [...word];
  while (letters.length && /\p{P}/u.test(letters.at(-1))) letters.pop();
  return letters;
}

/** The words of a line that was cut off after `heard` ms, ending where the sound did: "with five bodi—". */
export function cutShort(words, heard) {
  const last = words.at(-1);
  if (!last) return [];
  const letters = bare(last.word), part = letters.slice(0, last.d ? Math.round((letters.length * (heard - last.t)) / last.d) : letters.length).join('');
  const kept = part ? [...words.slice(0, -1), { ...last, word: part }] : words.slice(0, -1); // it had hardly begun
  return kept.map((w, i) => (i < kept.length - 1 ? w : { ...w, word: `${bare(w.word).join('')}—` }));
}
