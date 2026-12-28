// The shared mouth vocabulary and its reductions. Draft. Pure: no DOM, no clock, no dependencies.
//
// The wire set is the 15 OpenXR visemes. A face draws what it can and the host reduces: 15 shapes, VRM's five, six
// or seven drawn shapes, the seven Block Buddies shapes, or open and closed.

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
  /** The same, with f and v drawn on their own. bite: the top teeth on the lower lip. */
  'shapes-7': table('closed:sil,PP bite:FF teeth:TH,CH,SS,DD open:kk,nn,E,ih wide:aa round:oh,RR pucker:ou'),
  'open-close': table('closed:sil,PP open:FF,TH,DD,kk,CH,SS,nn,RR,aa,E,ih,oh,ou'),
  'blockbuddies-7': table('rest:sil mbp:PP fv:FF small:TH,DD,CH,SS,nn,kk aa:aa ee:E,ih oo:oh,ou,RR'),
};
/** VRM 1.0 expression weights: a starting point to tune for each model (VOICE.md §6.1). VRM's `ee` is the vowel in "bed"; its `ih` is the one in "see". */
export const VRM5 = {
  sil: {}, PP: {}, FF: { ih: 0.2 }, TH: { ih: 0.3 }, DD: { ih: 0.35 }, kk: { ih: 0.3 }, CH: { ou: 0.4 }, SS: { ih: 0.4 },
  nn: { ih: 0.3 }, RR: { ou: 0.4 }, aa: { aa: 1 }, E: { ee: 1 }, ih: { ih: 1 }, oh: { oh: 1 }, ou: { ou: 1 },
};
export const isShut = (v) => v === 'sil' || v === 'PP';

const LONG_OPEN = 350, QUIET = new Set(['DD', 'kk', 'SS', 'nn']);
/** A mouth with one open shape looks stuck in a long phrase. At a quiet consonant it is drawn small for a moment, and stays open. */
function pulse(track, cues, open, hold) {
  let i = 0; // the first cue not looked at yet
  return track.flatMap((x, n) => {
    const until = track[n + 1]?.t;
    if (x.shape !== open || until === undefined) return [x];
    const parts = [x];
    let since = x.t;
    while (i < cues.length && cues[i].t < x.t) i++;
    for (; i < cues.length && cues[i].t < until; i++) {
      const { t } = cues[i];
      if (t - since < LONG_OPEN || until - t < 2 * hold || !QUIET.has(viseme(cues[i].viseme))) continue;
      since = t + hold;
      parts.push({ ...x, t, weight: Math.min(x.weight, 0.2) }, { ...x, t: since });
    }
    return parts;
  });
}

/**
 * Several short sounds in a row all give their time to the shape before them, which can then look stuck. When a shape would stay for STUCK ms or more,
 * the strongest of the sounds it covers is drawn after all. One long sound covers nothing, so it stays as it is.
 */
const STUCK = 500;
function vary(track, cues, map, hold) {
  const out = [], put = (x) => { const last = out[out.length - 1]; if (last?.shape === x.shape) last.weight = Math.max(last.weight, x.weight); else out.push({ ...x }); };
  let i = 0; // the first cue not looked at yet
  track.forEach((x, n) => {
    const until = track[n + 1]?.t;
    put(x);
    if (until === undefined || x.shape === map.PP || x.shape === map.sil) return;
    while (i < cues.length && cues[i].t < x.t) i++;
    let since = x.t, best = null;
    const draw = () => {
      const end = Math.max(best.t + hold, Math.min(best.t + (best.d ?? 0), until));
      put(best);
      if (until - end >= hold) put({ ...x, t: end });
      since = end; best = null;
    };
    for (; i < cues.length && cues[i].t < until; i++) {
      const { t, d, weight = 1 } = cues[i], shape = map[viseme(cues[i].viseme)];
      if (best && t - since >= STUCK) draw();
      if (until - since < STUCK || t - since < STUCK / 2 || until - t < hold || !weight || [x.shape, map.PP, map.sil].includes(shape)) continue;
      if (!best || weight > best.weight) best = { t, d, shape, weight };
    }
    if (best) draw();
  });
  return out.map(({ t, shape, weight }) => ({ t, shape, weight }));
}

/** The cue showing at `t` ms, or null. Cues are sorted by t; one without `d` lasts until the next. */
export function cueAt(cues, t) {
  let lo = 0, hi = cues.length - 1, found = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (cues[mid].t <= t) { found = mid; lo = mid + 1; } else hi = mid - 1; }
  if (found < 0) return null;
  const c = cues[found];
  return c.d != null && t >= c.t + c.d ? null : c;
}

/**
 * The set to play a face with. A set this player does not know, such as one added later, falls back to the first here
 * that the face has every picture for. null: none fits, so its mouth stays at rest.
 * @param {string} name the set the face names @param {(shape: string) => boolean} has whether the face has that picture
 */
export const setFor = (name, has) => (Object.hasOwn(SETS, name) ? name : ['shapes-6', 'open-close'].find((s) => Object.values(SETS[s]).every(has)) ?? null);

/**
 * Drawn mouths for a set, each held for at least `hold` ms so 2D art does not flicker: 88 is five frames at 60 a second, and a little spare.
 * Lip closures win: a short one is lengthened, and so is a short f or v, whose teeth on the lip are easy to see. Other short shapes give their time to an open neighbour, never to shut lips, so
 * the mouth is not left shut through a quick word like "bubbles"; one with shut lips on both sides is lengthened instead.
 * With `open-close`, a long open stretch is drawn small for a moment now and then. With the others, a shape that would stay long gives way for a moment to a sound it covers.
 * Returns [{ t, shape, weight }], ending closed.
 */
export function drawnTrack(cues, set, { hold = 88, end = null } = {}) {
  const map = SETS[set], shut = map.PP, rest = map.sil, runs = [];
  const add = (t, shape, weight, lips, bite = false) => {
    const last = runs[runs.length - 1];
    if (last && last.shape === shape) { last.weight = Math.max(last.weight, weight); last.lips ||= lips; last.bite ||= bite; }
    else runs.push({ t, shape, weight, lips, bite });
  };
  cues.forEach((c, i) => {
    const next = cues[i + 1]?.t ?? Infinity;
    const v = (c.weight ?? 1) > 0 ? viseme(c.viseme) : 'sil';
    add(c.t, map[v], c.weight ?? 1, v === 'PP', v === 'FF' && map.FF !== map.aa);
    if (c.d != null && c.t + c.d < next) add(c.t + c.d, rest, 0, false);
  });
  if (end != null) { while (runs.length && runs[runs.length - 1].t >= end) runs.pop(); add(end, rest, 0, false); }
  // Runs are joined as a chain, so taking one out costs the same in a long line as in a short one.
  runs.forEach((r, i) => { r.before = runs[i - 1]; r.after = runs[i + 1]; });
  const isClosed = (x) => !x || x.shape === shut || x.shape === rest;
  let first = runs[0], r = first;
  const drop = (x) => { if (x.before) x.before.after = x.after; else first = x.after; if (x.after) x.after.before = x.before; };
  while (r?.after) {
    const next = r.after;
    if (next.t - r.t >= hold) { r = next; continue; }
    const between = !r.lips && isClosed(r.before) && isClosed(next) && r.shape !== rest;
    if (r.lips || r.bite || between) { // keep it: borrow time from the closure before it if that has some to spare, then from what follows
      if (between && r.before) r.t = Math.max(r.before.t + hold, Math.min(r.t, next.t - hold));
      next.t = Math.max(next.t, r.t + hold);
      while (r.after.after && r.after.after.t <= r.after.t) { r.after.after.t = r.after.t; drop(r.after); }
      r = r.after;
    } else { // too short to read: the shape before it stays, or the next one starts early
      if (!r.before || (isClosed(r.before) && !isClosed(next) && r.shape !== rest)) next.t = r.t;
      drop(r);
      r = next;
    }
    if (r.before?.shape === r.shape) { const same = r; r = r.before; r.weight = Math.max(r.weight, same.weight); drop(same); }
  }
  const track = [];
  for (let x = first; x; x = x.after) track.push({ t: x.t, shape: x.shape, weight: x.weight });
  return set === 'open-close' ? pulse(track, cues, map.aa, hold) : vary(track, cues, map, hold);
}
