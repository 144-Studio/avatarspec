// Speech features for the mouth listener: 26 mel bands every 10 ms, levelled against the recent peak.
// The same code makes the training data and runs in the browser. No dependencies, no DOM, no clock.

export const BANDS = 26;
export const HOP_MS = 10;
const WINDOW_MS = 25, LOW = 80, HIGH = 7000;
const FLOOR = -7; // log10 power, about -70 dB below full scale
const START_PEAK = -3.5; // assumed speech level before any speech is heard
const DECAY = 0.0005; // log10 power per hop: the remembered peak fades 0.5 dB a second

const mel = (f) => 2595 * Math.log10(1 + f / 700);
const unmel = (m) => 700 * (10 ** (m / 2595) - 1);

export class Features {
  /** @param {number} rate sample rate of what push() will get */
  constructor(rate) {
    this.rate = rate;
    this.size = Math.round((rate * WINDOW_MS) / 1000);
    this.hop = (rate * HOP_MS) / 1000;
    this.n = 2 ** Math.ceil(Math.log2(this.size));
    if (rate / this.n > 32) this.n *= 2;
    this.win = Float64Array.from({ length: this.size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (this.size - 1)));
    this.gain = 1 / this.win.reduce((a, b) => a + b * b, 0);
    this.ring = new Float32Array(this.size);
    this.re = new Float64Array(this.n);
    this.im = new Float64Array(this.n);
    this.cos = Float64Array.from({ length: this.n / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / this.n));
    this.sin = Float64Array.from({ length: this.n / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / this.n));
    const edge = Array.from({ length: BANDS + 2 }, (_, i) => (unmel(mel(LOW) + ((mel(HIGH) - mel(LOW)) * i) / (BANDS + 1)) * this.n) / rate);
    this.bank = Array.from({ length: BANDS }, (_, b) => {
      const [a, c, d] = [edge[b], edge[b + 1], edge[b + 2]], w = [];
      let sum = 0;
      for (let k = Math.max(1, Math.floor(a)); k <= Math.min(this.n / 2 - 1, Math.ceil(d)); k++) {
        const v = k < c ? (k - a) / (c - a) : (d - k) / (d - c);
        if (v > 0) { w.push([k, v]); sum += v; }
      }
      if (!w.length) { w.push([Math.max(1, Math.round(c)), 1]); sum = 1; }
      return w.map(([k, v]) => [k, v / sum]);
    });
    this.out = new Float32Array(BANDS);
    this.reset();
  }

  reset() {
    this.ring.fill(0);
    this.at = 0;
    this.seen = 0;
    this.next = this.hop;
    this.peak = START_PEAK;
  }

  /**
   * Feeds samples. Calls frame(bands, level) once per 10 ms: `bands` is reused between calls, `level` is 0 (silence)
   * to 1 (the recent peak).
   */
  push(samples, frame) {
    for (let i = 0; i < samples.length; i++) {
      this.ring[this.at] = samples[i];
      this.at = (this.at + 1) % this.size;
      if (++this.seen >= this.next) { this.next += this.hop; frame(this.out, this.#compute()); }
    }
  }

  #compute() {
    const { re, im, n, size, win, ring } = this;
    re.fill(0); im.fill(0);
    let power = 0;
    for (let i = 0; i < size; i++) { const s = ring[(this.at + i) % size]; power += s * s; re[i] = s * win[i]; }
    this.#fft();
    const loud = Math.max(FLOOR, Math.log10(power / size + 1e-12));
    this.peak = Math.max(loud, this.peak - DECAY, FLOOR + 2);
    for (let b = 0; b < BANDS; b++) {
      let e = 0;
      for (const [k, w] of this.bank[b]) e += w * (re[k] * re[k] + im[k] * im[k]);
      const v = (Math.log10(e * this.gain + 1e-12) - this.peak) / 3 + 1;
      this.out[b] = v < -1.5 ? -1.5 : v > 1.5 ? 1.5 : v;
    }
    return Math.max(0, Math.min(1, (loud - this.peak) / 3 + 1));
  }

  #fft() {
    const { re, im, n } = this;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1, step = n / len;
      for (let i = 0; i < n; i += len) {
        for (let k = 0; k < half; k++) {
          const c = this.cos[k * step], s = this.sin[k * step], a = i + k, b = a + half;
          const x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
          re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
        }
      }
    }
  }
}
