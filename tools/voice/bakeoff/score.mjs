// Scoring shared by the offline and live bake-off runs. Pure functions, no I/O.
//
// A track is a list of { t, v } frames: at audio position t (ms, what the listener hears) the mouth shows viseme v.
// Truth is the synthesiser's own viseme list. Lips are shut for `sil` and `PP`; every other viseme opens them.

export const SHUT = new Set(['sil', 'PP']);
export const VOWELS = new Set(['aa', 'E', 'I', 'O', 'U']);
export const WINDOW = 80; // ms, the pass window for a closure

const PLOSIVE = new Set(['p', 'b']);
const LEAD = 60; // ms, the mean closure before a p or b that Kokoro reports (check-truth.mjs)

/** When the lips really shut for a p or b reported at t0: the last fall into the quietest point just before it. */
function closureStart(t0, { samples, rate }) {
  const db = (t) => {
    const from = Math.max(0, Math.round(((t - 5) / 1000) * rate)), to = Math.min(samples.length, from + Math.round(rate * 0.01));
    let s = 0;
    for (let i = from; i < to; i++) s += samples[i] ** 2;
    return 10 * Math.log10(s / Math.max(1, to - from) + 1e-9);
  };
  let low = t0;
  for (let t = t0 - 130; t <= t0 + 50; t += 5) if (db(t) < db(low)) low = t;
  let top = -Infinity;
  for (let t = low - 80; t <= low; t += 5) top = Math.max(top, db(t));
  if (top - db(low) < 8) return t0 - LEAD;
  const edge = (top + db(low)) / 2;
  let t = low;
  while (t > low - 80 && db(t) < edge) t -= 5;
  return t + 5;
}

/**
 * Viseme spans from a HeadTTS result. Kokoro counts the silence of a p or b as part of the sound before it and reports
 * the release, so those start later than the lips shut. `mode` is how that is put right: 'audio' finds each closure in
 * the sound, 'fixed' moves every one by the mean, 'raw' keeps the reported time.
 */
export function truthOf(timing, audio, mode = 'audio') {
  const out = [];
  timing.visemes.forEach((v, i) => {
    let t0 = timing.vtimes[i];
    const t1 = t0 + timing.vdurations[i], last = out[out.length - 1];
    if (v === 'PP' && last && PLOSIVE.has(timing.phonemes[i]) && mode !== 'raw') {
      t0 = mode === 'fixed' ? t0 - LEAD : closureStart(t0, audio);
      last.t1 = Math.max(last.t0, Math.min(last.t1, t0));
    }
    if (last && last.v === v && t0 - last.t1 < 30) last.t1 = t1; // "mp" is one closure
    else out.push({ v, t0, t1 });
  });
  return out;
}

const runs = (track) => {
  const out = [];
  for (const f of track) {
    const shut = SHUT.has(f.v), last = out[out.length - 1];
    if (last && last.shut === shut) last.t1 = f.t;
    else out.push({ shut, t0: f.t, t1: f.t });
  }
  return out;
};

/** Scores one sentence. `loud(t)` says whether the audio is above the silence floor at t. */
export function scoreSentence(truth, track, loud) {
  const closures = truth.filter((s, i) => s.v === 'PP' && i > 0 && s.t0 - truth[i - 1].t1 < 60); // after a sound, not after silence
  const shutRuns = runs(track).filter((r) => r.shut);
  const start = truth[0].t0, end = truth[truth.length - 1].t1;
  const landed = closures.map((c) => {
    const near = shutRuns.map((r) => r.t0 - c.t0).filter((d) => Math.abs(d) <= 200);
    return near.length ? near.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a)) : null;
  });
  const quietGap = (t) => !loud(t) || !loud(t + 40);
  const falseRuns = shutRuns.filter((r) => r.t0 > start + 100 && r.t0 < end - 100 && !quietGap(r.t0)
    && !truth.some((s) => s.v === 'PP' && r.t0 > s.t0 - 100 && r.t0 < s.t1 + 60));
  let vowel = 0, vowelOpen = 0, quiet = 0, quietShut = 0;
  for (const f of track) {
    const s = truth.find((x) => f.t >= x.t0 && f.t < x.t1);
    if (s && VOWELS.has(s.v) && s.t1 - s.t0 >= 60 && Math.abs(f.t - (s.t0 + s.t1) / 2) <= 25) { vowel++; if (!SHUT.has(f.v)) vowelOpen++; }
    if (f.t < start - 150 || f.t > end + 250) { quiet++; if (SHUT.has(f.v)) quietShut++; }
  }
  return { closures: closures.length, landed, falseClosures: falseRuns.length, speechMs: end - start, vowel, vowelOpen, quiet, quietShut };
}

export function total(list) {
  const sum = (k) => list.reduce((a, s) => a + s[k], 0);
  const offs = list.flatMap((s) => s.landed), hit = offs.filter((d) => d !== null && Math.abs(d) <= WINDOW).length;
  const got = offs.filter((d) => d !== null).sort((a, b) => a - b);
  return {
    closures: offs.length,
    within80: +(100 * hit / offs.length).toFixed(1),
    medianOffsetMs: got.length ? Math.round(got[got.length >> 1]) : null,
    falsePerSec: +(1000 * sum('falseClosures') / sum('speechMs')).toFixed(2),
    openOnVowels: +(100 * sum('vowelOpen') / sum('vowel')).toFixed(1),
    shutInSilence: +(100 * sum('quietShut') / Math.max(1, sum('quiet'))).toFixed(1),
  };
}
