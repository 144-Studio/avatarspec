// What a talking body does with a line: a pure function of the line and a time in it, so live, replay and seeking match.
// The mouth moves a little ahead of the sound and the shapes run into each other, as real ones do; stressed words get
// a nod, a lift of the brows, and now and then a hand.

import { hash, random, smoothstep } from './math.js';

const LIPS = new Set(['PP', 'FF']);
const SAD = /^(won|don|doesn|didn|can|couldn|isn)['’]t|^(sorry|sadly|alone|lonely)\b/i;
// How far each shape goes at full loudness. Drawn mouths need more than real ones to read at a distance.
const SIZE = { PP: 1, FF: 0.95, TH: 0.75, DD: 0.65, kk: 0.6, CH: 0.85, SS: 0.7, nn: 0.6, RR: 0.75, aa: 0.95, E: 0.85, ih: 0.75, oh: 0.95, ou: 0.95 };
const WIDE = { aa: 1, oh: 0.75, E: 0.6, ih: 0.35, ou: 0.35, RR: 0.3, kk: 0.35 }; // how much of the jaw each uses
/** The names the bodies use for the shared shapes. */
export const EXPRESSION = Object.fromEntries(['sil', ...Object.keys(SIZE)].map((v) => [v, `viseme_${{ ih: 'I', oh: 'O', ou: 'U' }[v] || v}`]));

/** utterance: { id, cues, words } from the performance, times in milliseconds. */
export function planSpeech({ id, cues, words }) {
  const shapes = cues.filter((c) => c.viseme !== 'sil').map((c) => ({ v: c.viseme, a: c.t / 1000, b: (c.t + (c.d ?? 90)) / 1000, w: c.weight ?? 1 }));
  const rand = random(hash(`${id} ${words.map((w) => w.word).join(' ')}`));
  const loud = (a, b) => { let most = 0; for (const s of shapes) if (s.b > a && s.a < b && !LIPS.has(s.v)) most = Math.max(most, s.w); return most; };
  const beats = [];
  let hand = -9;
  words.forEach((w, i) => {
    const t = w.t / 1000;
    const d = (w.d ?? 250) / 1000;
    const force = loud(t, t + d) + (/[!?]/.test(w.word) ? 0.25 : 0) + (d > 0.34 ? 0.12 : 0);
    const last = beats[beats.length - 1];
    if (force < 0.72 || (last && t - last.t < 0.32)) return;
    const beat = { t: t + 0.06, k: Math.min(force, 1.15), brow: rand() < 0.5 || /\?/.test(w.word), side: rand() - 0.5, hand: 0 };
    if (t - hand > 1.5 && words.length > 2 && i > 0) { beat.hand = 0.6 + rand() * 0.4; hand = t; }
    beats.push(beat);
  });
  const stops = words.filter((w) => /[.!?]$/.test(w.word)).map((w) => (w.t + (w.d ?? 200)) / 1000);

  // How it feels to say it, from the words themselves: { from, to, glad or sad }.
  const moods = [];
  for (let i = 0; i < words.length;) {
    let last = i;
    while (last < words.length - 1 && !/[.!?]$/.test(words[last].word)) last += 1;
    const said = words.slice(i, last + 1);
    const to = (words[last].t + (words[last].d ?? 200)) / 1000;
    const low = said.find((w) => SAD.test(w.word));
    const kind = low ? 'sad' : /!$/.test(words[last].word) || (/^so\b/i.test(said[0].word) && /\?$/.test(words[last].word)) ? 'glad' : null;
    if (kind) moods.push({ kind, from: (low || said[0]).t / 1000, to });
    i = last + 1;
  }
  const feel = (t, left) => {
    const out = { glad: 0, sad: 0 };
    for (const m of moods) out[m.kind] = Math.max(out[m.kind], smoothstep(m.from - 0.12, m.from + 0.12, t) * (1 - smoothstep(m.to + 0.25, m.to + 0.7, t)) * left);
    return out;
  };

  return {
    stops,
    /** t: seconds into the line; cut: the second at which it was interrupted, if it was. */
    at(t, cut = null) {
      const weights = {};
      let shut = 0;
      const left = cut === null ? 1 : 1 - smoothstep(cut, cut + 0.09, t);
      for (const s of shapes) {
        if (s.a > t + 0.12) break;
        if (s.b < t - 0.12 || (cut !== null && s.a >= cut)) continue;
        const lips = LIPS.has(s.v);
        const rise = smoothstep(s.a - (lips ? 0.045 : 0.06), s.a + Math.min(0.025, (s.b - s.a) * 0.4), t);
        const k = rise * (1 - smoothstep(s.b - 0.02, s.b + (lips ? 0.04 : 0.07), t));
        if (s.v === 'PP') shut = Math.max(shut, k);
        weights[s.v] = Math.max(weights[s.v] || 0, k * SIZE[s.v] * (lips ? 1 : 0.45 + 0.55 * s.w));
      }
      let sum = 0;
      for (const v of Object.keys(weights)) { if (v !== 'PP') weights[v] *= 1 - 0.97 * shut; weights[v] *= left; sum += weights[v]; }
      if (sum > 1) for (const v of Object.keys(weights)) weights[v] /= sum;
      const jaw = Math.min(Object.entries(WIDE).reduce((all, [v, k]) => all + (weights[v] || 0) * k, 0), 1);
      const out = { weights, jaw, nod: 0, brow: 0, tilt: 0, hand: 0, feel: feel(t, left) };
      for (const b of beats) {
        const u = t - b.t;
        if (u < -0.4 || u > 1.2) continue;
        const k = smoothstep(-0.12, 0.08, u) * (1 - smoothstep(0.1, 0.46, u)) * left;
        out.nod += k * b.k * 0.085;
        out.tilt += k * b.side * 0.1;
        if (b.brow) out.brow = Math.max(out.brow, k * b.k * 0.6);
        out.hand = Math.max(out.hand, b.hand * smoothstep(-0.32, 0.04, u) * (1 - smoothstep(0.35, 1.05, u)) * left);
      }
      return out;
    },
  };
}
