// Mouth cues from a live audio track (a MediaStream, an <audio> element or any Web Audio node). Draft.
//
// The track is read through an AnalyserNode, so there is no worklet file to serve and it works under a strict CSP. The
// listener answers a little after the sound, so the sound is played through a delay of the same length: what you hear
// and what you see belong together. Nothing is recorded or sent anywhere.

import { Listener } from './listener.js';
import { isShut } from './mouth.js';

const SIZE = 16384; // about a third of a second at 48 kHz: how late a poll may be before sound is missed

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
    this.last = null;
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
    listener.push(this.buffer.subarray(SIZE - fresh), ({ t, v, level }) => {
      const shut = isShut(v), weight = v === 'sil' ? 0 : shut ? 1 : Math.max(0.15, (level - 0.4) / 0.6); // 1 is the recent peak
      const now = this.last;
      if (now && now.v === v && (shut || Math.abs(weight - now.weight) < 0.2)) return;
      this.last = { v, weight };
      this.onCue({ t: Math.round(t), viseme: v, weight: +weight.toFixed(2) });
    });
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
