// Plays an answer that arrives in pieces, and always knows which moment of it is being heard. The mouths follow that
// moment, so when the network stalls the sound stops and the mouths stop with it.

import { outputDelay } from '../../voice/sound.js';

const ears = () => Promise.all([import('../../voice/live.js'), import('../../voice/listener-model.js')]);
const RATE = 24_000, FIRST = 0.12, AGAIN = 0.08; // seconds of sound to hold back at the start, and after a stall

export class Player {
  constructor() {
    this.context = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
    this.out = new GainNode(this.context);
    this.out.connect(this.context.destination);
    this.mix = this.out;
    this.lag = 0; // seconds the listener holds the sound back, when there is one
    this.answer = null;
  }

  /** Browsers start sound only inside a press. The listener is fetched then too, so that the first answer needn't wait for it. */
  wake() { ears().catch(() => {}); return this.context.resume(); }

  /** For a voice that comes without mouth times: our own listener works them out from the sound. */
  async listen(onCue) {
    if (this.ear || this.early) return;
    this.early = []; // sound that comes before the listener is ready waits for it, or it would have no lips
    try { await this.#ear(onCue); } finally { const { early } = this; this.early = null; for (const [n, samples] of early) this.push(n, samples); }
  }

  async #ear(onCue) {
    const [{ LiveCues }, { MODEL }] = await ears();
    this.mix = new GainNode(this.context);
    this.ear = new LiveCues(this.context, this.mix, MODEL, (cue) => { const t = this.#moment(this.ear.from + cue.t / 1000); if (t !== null) onCue({ ...cue, t: Math.round(t) }); }, { output: this.out });
    this.ear.start();
    this.lag = this.ear.delayMs / 1000;
  }

  start(n) {
    this.drop();
    this.answer = { n, pieces: [], sources: new Set(), length: 0, whole: false };
    this.out.gain.cancelScheduledValues(0);
    this.out.gain.setValueAtTime(1, this.context.currentTime);
  }

  /** @param {Int16Array} samples */
  push(n, samples) {
    const a = this.answer, { currentTime } = this.context;
    if (a?.n !== n || !samples.length) return;
    if (this.early) { this.early.push([n, samples]); return; }
    const buffer = new AudioBuffer({ length: samples.length, sampleRate: RATE }), data = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) data[i] = samples[i] / 32768;
    let last = a.pieces.at(-1);
    if (!last || last.at + last.length < currentTime + 0.005) a.pieces.push(last = { at: currentTime + (last ? AGAIN : FIRST), from: a.length, length: 0 }); // the first, or it had run dry
    const source = new AudioBufferSourceNode(this.context, { buffer });
    source.connect(this.mix);
    source.start(last.at + last.length);
    source.onended = () => { a.sources.delete(source); source.disconnect(); };
    a.sources.add(source);
    last.length += buffer.duration;
    a.length += buffer.duration;
  }

  /** The last sound has arrived. */
  finish(n) { if (this.answer?.n === n) this.answer.whole = true; }

  /** Which moment of the answer, in ms, is sounding at a time of the context. Null when none is. */
  #moment(time) {
    const p = this.answer?.pieces.findLast((x) => x.at <= time);
    return p && time < p.at + p.length ? (p.from + time - p.at) * 1000 : null;
  }

  /** What is being heard now: { n, ms, playing, begun, done }, or null. */
  get now() {
    const a = this.answer;
    if (!a) return null;
    const time = this.context.currentTime - outputDelay(this.context) - this.lag;
    const p = a.pieces.findLast((x) => x.at <= time), playing = !!p && time < p.at + p.length;
    const heard = p ? p.from + Math.min(p.length, time - p.at) : 0;
    return { n: a.n, ms: heard * 1000, playing, begun: !!p, done: a.whole && !!p && !playing && heard >= a.length - 0.001 };
  }

  /** Silence, now. Returns how much was heard, in ms. */
  cut() {
    const heard = this.now?.ms ?? 0, t = this.context.currentTime;
    this.out.gain.setValueAtTime(this.out.gain.value, t);
    this.out.gain.linearRampToValueAtTime(0, t + 0.015);
    this.drop(t + 0.02);
    return Math.round(heard);
  }

  drop(at = 0) {
    for (const s of this.answer?.sources ?? []) s.stop(at);
    this.answer = null;
  }
}
