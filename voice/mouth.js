// The shared mouth vocabulary and its reductions. Draft. Pure: no DOM, no clock, no dependencies.
//
// The wire set is the 15 OpenXR visemes. A face draws what it can and the host reduces: 15 shapes, VRM's five, six
// drawn shapes, the seven Block Buddies shapes, or open and closed.

export const VISEMES = ['sil', 'PP', 'FF', 'TH', 'DD', 'kk', 'CH', 'SS', 'nn', 'RR', 'aa', 'E', 'ih', 'oh', 'ou'];
/** Other spellings of the same shapes, as TalkingHead, HeadTTS, HeadAudio and wawa-lipsync write them. */
export const ALIASES = { I: 'ih', O: 'oh', U: 'ou' };
export const viseme = (name) => {
  const v = String(name).replace(/^viseme_/, '');
  const n = ALIASES[v] ?? v;
  return VISEMES.includes(n) ? n : 'sil';
};

const table = (text) => Object.fromEntries(text.split(' ').flatMap((g) => { const [to, from] = g.split(':'); return from.split(',').map((v) => [v, to]); }));

export const SETS = {
  /** closed: lips together. teeth: lips apart, teeth together. open: a little open. wide: the jaw dropped. round, pucker: o, oo. */
  'shapes-6': table('closed:sil,PP teeth:FF,TH,CH,SS,DD open:kk,nn,E,ih wide:aa round:oh,RR pucker:ou'),
  'open-close': table('closed:sil,PP open:FF,TH,DD,kk,CH,SS,nn,RR,aa,E,ih,oh,ou'),
  'blockbuddies-7': table('rest:sil mbp:PP fv:FF small:TH,DD,CH,SS,nn,kk aa:aa ee:E,ih oo:oh,ou,RR'),
};
/** VRM 1.0 expression weights: a starting point to tune for each model (VOICE.md §6.1). VRM's `ee` is the vowel in "bed"; its `ih` is the one in "see". */
export const VRM5 = {
  sil: {}, PP: {}, FF: { ih: 0.2 }, TH: { ih: 0.3 }, DD: { ih: 0.35 }, kk: { ih: 0.3 }, CH: { ou: 0.4 }, SS: { ih: 0.4 },
  nn: { ih: 0.3 }, RR: { ou: 0.4 }, aa: { aa: 1 }, E: { ee: 1 }, ih: { ih: 1 }, oh: { oh: 1 }, ou: { ou: 1 },
};
export const isShut = (v) => v === 'sil' || v === 'PP';

/** The cue showing at `t` ms, or null. Cues are sorted by t; one without `d` lasts until the next. */
export function cueAt(cues, t) {
  let lo = 0, hi = cues.length - 1, found = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (cues[mid].t <= t) { found = mid; lo = mid + 1; } else hi = mid - 1; }
  if (found < 0) return null;
  const c = cues[found];
  return c.d != null && t >= c.t + c.d ? null : c;
}

/**
 * Drawn mouths for a set, each held for at least `hold` ms so 2D art does not flicker: 88 is five frames at 60 a second, and a little spare. Lip closures win: a short one is
 * lengthened, and other short shapes give way to their neighbours. Returns [{ t, shape, weight }], ending closed.
 */
export function drawnTrack(cues, set, { hold = 88, end = null } = {}) {
  const map = SETS[set], shut = map.PP, rest = map.sil, runs = [];
  const add = (t, shape, weight, lips) => {
    const last = runs[runs.length - 1];
    if (last && last.shape === shape) last.weight = Math.max(last.weight, weight);
    else runs.push({ t, shape, weight, lips });
  };
  cues.forEach((c, i) => {
    const next = cues[i + 1]?.t ?? Infinity;
    const v = (c.weight ?? 1) > 0 ? viseme(c.viseme) : 'sil';
    add(c.t, map[v], c.weight ?? 1, v === 'PP');
    if (c.d != null && c.t + c.d < next) add(c.t + c.d, rest, 0, false);
  });
  if (end != null) { while (runs.length && runs[runs.length - 1].t >= end) runs.pop(); add(end, rest, 0, false); }
  for (let i = 0; i < runs.length - 1;) {
    const r = runs[i], len = runs[i + 1].t - r.t;
    if (len >= hold) { i++; continue; }
    if (r.lips || r.shape === shut) { // keep a closure: borrow time from what follows
      runs[i + 1].t = r.t + hold;
      while (runs[i + 2] && runs[i + 2].t <= runs[i + 1].t) { runs[i + 2].t = runs[i + 1].t; runs.splice(i + 1, 1); }
      i++;
    } else if (i > 0) { runs.splice(i, 1); } // too short to read: the shape before it stays
    else { runs[1].t = r.t; runs.splice(0, 1); }
    if (i > 0 && runs[i] && runs[i - 1].shape === runs[i].shape) { runs.splice(i, 1); i--; }
  }
  return runs.map(({ t, shape, weight }) => ({ t, shape, weight }));
}
