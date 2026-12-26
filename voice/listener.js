// Turns speech audio into mouth shapes, live or offline: features.js, then a small recurrent net, then a steady choice.
// Pure: samples in, { t, v, level } frames out. It never sees text, and nothing leaves the page.

import { BANDS, Features, HOP_MS } from './features.js';

const WINDOW_CENTRE_MS = 12.5;
const sigmoid = (x) => 1 / (1 + Math.exp(-x));

function unpack({ shape, scale, q8 }) {
  const raw = atob(q8), out = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = ((raw.charCodeAt(i) << 24) >> 24) * scale;
  if (out.length !== shape.reduce((a, b) => a * b, 1)) throw new Error('listener model: wrong size');
  return out;
}

export class Listener {
  /**
   * @param {number} rate  sample rate of the audio push() will get
   * @param {object} model the trained listener (listener-model.js)
   * @param {{ shutAt?: number, holdMs?: number }} [options] shutAt: how sure of a p, b or m before the lips shut.
   *   holdMs: the shortest time a shape stays, except that lips may always shut.
   */
  constructor(rate, model, { shutAt = 0.4, holdMs = 50 } = {}) {
    if (model.format !== 'avatarspec-listener/1' || model.bands !== BANDS) throw new Error('listener model: unknown format');
    this.m = Object.fromEntries(['wi', 'wh', 'bi', 'bh', 'wo', 'bo'].map((k) => [k, unpack(model[k])]));
    this.names = model.visemes;
    this.hidden = model.hidden;
    this.mean = model.mean;
    this.std = model.std;
    this.shutAt = shutAt;
    this.holdMs = holdMs;
    this.features = new Features(rate);
    /** How far behind the sound each answer is. Delay the audio by this much and the lips are in step. */
    this.latencyMs = WINDOW_CENTRE_MS + model.ahead * HOP_MS;
    this.sil = this.names.indexOf('sil');
    this.pp = this.names.indexOf('PP');
    this.reset();
  }

  reset() {
    this.features.reset();
    this.h = new Float32Array(this.hidden);
    this.x = new Float32Array(BANDS);
    this.p = new Float32Array(this.names.length);
    this.frames = 0;
    this.levels = [];
    this.now = this.sil;
    this.since = -Infinity;
  }

  /** Feeds samples; calls onFrame({ t, v, level }) per 10 ms, where t is the audio time (ms) the shape belongs to. */
  push(samples, onFrame) {
    this.features.push(samples, (bands, level) => {
      this.#step(bands);
      this.levels.push(level);
      const t = ++this.frames * HOP_MS - this.latencyMs;
      const back = Math.round((this.latencyMs - WINDOW_CENTRE_MS) / HOP_MS);
      const heard = this.levels[Math.max(0, this.levels.length - 1 - back)];
      if (this.levels.length > back + 1) this.levels.shift(); // from `t` up to now
      if (t >= 0) onFrame({ t, v: this.names[this.#choose(t)], level: heard });
    });
  }

  #choose(t) {
    const { p } = this;
    let best = 0;
    for (let i = 1; i < p.length; i++) if (p[i] > p[best]) best = i;
    // The net can hang on to the last vowel after a voice stops. All it has heard since `t` was silent: lips shut.
    if (this.levels.every((l) => l === 0)) best = this.sil;
    else if (p[this.pp] >= this.shutAt || (best !== this.sil && p[this.pp] + p[this.sil] > 0.6)) best = this.pp;
    const shuts = best === this.pp || best === this.sil;
    if (best !== this.now && (shuts || t - this.since >= this.holdMs)) { this.now = best; this.since = t; }
    return this.now;
  }

  /** One GRU step (the PyTorch form: the reset gate acts on the recurrent product). */
  #step(bands) {
    const { h, x, m, hidden: H, p } = this;
    for (let i = 0; i < BANDS; i++) x[i] = (bands[i] - this.mean[i]) / this.std[i];
    const a = new Float32Array(3 * H), b = new Float32Array(3 * H);
    for (let r = 0; r < 3 * H; r++) {
      let u = m.bi[r], w = m.bh[r];
      for (let i = 0, k = r * BANDS; i < BANDS; i++) u += m.wi[k + i] * x[i];
      for (let i = 0, k = r * H; i < H; i++) w += m.wh[k + i] * h[i];
      a[r] = u; b[r] = w;
    }
    for (let i = 0; i < H; i++) {
      const reset = sigmoid(a[i] + b[i]), keep = sigmoid(a[H + i] + b[H + i]);
      h[i] = (1 - keep) * Math.tanh(a[2 * H + i] + reset * b[2 * H + i]) + keep * h[i];
    }
    let top = -Infinity, sum = 0;
    for (let o = 0; o < p.length; o++) {
      let v = m.bo[o];
      for (let i = 0, k = o * H; i < H; i++) v += m.wo[k + i] * h[i];
      p[o] = v;
      if (v > top) top = v;
    }
    for (let o = 0; o < p.length; o++) sum += p[o] = Math.exp(p[o] - top);
    for (let o = 0; o < p.length; o++) p[o] /= sum;
  }
}
