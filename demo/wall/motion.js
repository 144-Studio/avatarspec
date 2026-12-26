// What a talking 3D body does with a line: a pure function of the line and a time in it, so live, replay and seeking
// match. Shapes run into each other as real ones do; stressed words get a nod, a lift of the brows, and now and then a hand.

export const smoothstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const LIPS = new Set(['PP', 'FF']);
// How far each shape goes at full loudness. Drawn mouths need more than real ones to read at a distance.
const SIZE = { PP: 1, FF: 0.95, TH: 0.75, DD: 0.65, kk: 0.6, CH: 0.85, SS: 0.7, nn: 0.6, RR: 0.75, aa: 0.95, E: 0.85, ih: 0.75, oh: 0.95, ou: 0.95 };
const WIDE = { aa: 1, oh: 0.75, E: 0.6, ih: 0.35, ou: 0.35, RR: 0.3, kk: 0.35 }; // how much of the jaw each uses
/** The character's names for the shared shapes. */
export const EXPRESSION = Object.fromEntries(Object.keys(SIZE).map((v) => [v, `viseme_${{ ih: 'I', oh: 'O', ou: 'U' }[v] || v}`]));

/** utterance: { cues, words } from the performance, times in milliseconds. */
export function planSpeech({ cues, words }) {
  const shapes = cues.filter((c) => c.viseme !== 'sil').map((c) => ({ v: c.viseme, a: c.t / 1000, b: (c.t + (c.d ?? 90)) / 1000, w: c.weight ?? 1 }));
  const loud = (a, b) => { let most = 0; for (const s of shapes) if (s.b > a && s.a < b && !LIPS.has(s.v)) most = Math.max(most, s.w); return most; };
  const beats = [];
  let hand = -9;
  words.forEach((w, i) => {
    const t = w.t / 1000, d = (w.d ?? 250) / 1000, force = loud(t, t + d) + (/[!?]/.test(w.word) ? 0.25 : 0) + (d > 0.34 ? 0.12 : 0);
    if (force < 0.72 || t - (beats.at(-1)?.t ?? -9) < 0.32) return;
    const beat = { t: t + 0.06, k: Math.min(force, 1.15), brow: i % 2 === 0, side: Math.sin(i * 12.9) * 0.5, hand: 0 };
    if (t - hand > 1.5 && i > 0) { beat.hand = 0.8 + Math.sin(i * 7.7) * 0.2; hand = t; }
    beats.push(beat);
  });
  /** t: seconds into the line; cut: the second at which it was interrupted, if it was. */
  return (t, cut = null) => {
    const weights = {}, mouth = cut === null || t < cut ? 1 : 0, left = cut === null ? 1 : 1 - smoothstep(cut, cut + 0.3, t); // the mouth shuts at once, a hand comes down
    let shut = 0;
    for (const s of shapes) {
      if (s.a > t + 0.12) break;
      if (s.b < t - 0.12 || (cut !== null && s.a >= cut)) continue;
      const lips = LIPS.has(s.v), rise = smoothstep(s.a - (lips ? 0.045 : 0.06), s.a + Math.min(0.025, (s.b - s.a) * 0.4), t);
      const k = rise * (1 - smoothstep(s.b - 0.02, s.b + (lips ? 0.04 : 0.07), t));
      if (s.v === 'PP') shut = Math.max(shut, k);
      weights[s.v] = Math.max(weights[s.v] || 0, k * SIZE[s.v] * (lips ? 1 : 0.45 + 0.55 * s.w));
    }
    let sum = 0;
    for (const v of Object.keys(weights)) { if (v !== 'PP') weights[v] *= 1 - 0.97 * shut; weights[v] *= mouth; sum += weights[v]; }
    if (sum > 1) for (const v of Object.keys(weights)) weights[v] /= sum;
    const out = { weights, jaw: Math.min(1, Object.entries(WIDE).reduce((all, [v, k]) => all + (weights[v] || 0) * k, 0)), nod: 0, brow: 0, tilt: 0, hand: 0 };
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
  };
}
