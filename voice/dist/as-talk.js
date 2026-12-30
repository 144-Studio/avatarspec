// <as-talk>, built by tools/voice/build.mjs from voice/. Do not edit.
const M = {};
M['mouth'] = (() => {
// The shared mouth vocabulary and its reductions. Draft. Pure: no DOM, no clock, no dependencies.
//
// The wire set is the 15 OpenXR visemes. A face draws what it can and the host reduces: 15 shapes, VRM's five, six
// or seven drawn shapes, the seven Block Buddies shapes, or open and closed.

const VISEMES = ['sil', 'PP', 'FF', 'TH', 'DD', 'kk', 'CH', 'SS', 'nn', 'RR', 'aa', 'E', 'ih', 'oh', 'ou'];
/** Other spellings of the same shapes, as TalkingHead, HeadTTS, HeadAudio and wawa-lipsync write them. */
const ALIASES = { I: 'ih', O: 'oh', U: 'ou' };
const viseme = (name) => {
  const v = String(name).replace(/^viseme_/, '');
  const n = ALIASES[v] ?? v;
  return VISEMES.includes(n) ? n : 'sil';
};

const table = (text) => Object.fromEntries(text.split(' ').flatMap((g) => { const [to, from] = g.split(':'); return from.split(',').map((v) => [v, to]); }));

const SETS = {
  /** closed: lips together. teeth: lips apart, teeth together. open: a little open. wide: the jaw dropped. round, pucker: o, oo. */
  'shapes-6': table('closed:sil,PP teeth:FF,TH,CH,SS,DD open:kk,nn,E,ih wide:aa round:oh,RR pucker:ou'),
  /** The same, with f and v drawn on their own. bite: the top teeth on the lower lip. */
  'shapes-7': table('closed:sil,PP bite:FF teeth:TH,CH,SS,DD open:kk,nn,E,ih wide:aa round:oh,RR pucker:ou'),
  'open-close': table('closed:sil,PP open:FF,TH,DD,kk,CH,SS,nn,RR,aa,E,ih,oh,ou'),
  'blockbuddies-7': table('rest:sil mbp:PP fv:FF small:TH,DD,CH,SS,nn,kk aa:aa ee:E,ih oo:oh,ou,RR'),
};
/** VRM 1.0 expression weights: a starting point to tune for each model (VOICE.md §6.1). VRM's `ee` is the vowel in "bed"; its `ih` is the one in "see". */
const VRM5 = {
  sil: {}, PP: {}, FF: { ih: 0.2 }, TH: { ih: 0.3 }, DD: { ih: 0.35 }, kk: { ih: 0.3 }, CH: { ou: 0.4 }, SS: { ih: 0.4 },
  nn: { ih: 0.3 }, RR: { ou: 0.4 }, aa: { aa: 1 }, E: { ee: 1 }, ih: { ih: 1 }, oh: { oh: 1 }, ou: { ou: 1 },
};
const isShut = (v) => v === 'sil' || v === 'PP';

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
function cueAt(cues, t) {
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
const setFor = (name, has) => (Object.hasOwn(SETS, name) ? name : ['shapes-6', 'open-close'].find((s) => Object.values(SETS[s]).every(has)) ?? null);

/**
 * Drawn mouths for a set, each held for at least `hold` ms so 2D art does not flicker: 88 is five frames at 60 a second, and a little spare.
 * Lip closures win: a short one is lengthened, and so is a short f or v, whose teeth on the lip are easy to see. Other short shapes give their time to an open neighbour, never to shut lips, so
 * the mouth is not left shut through a quick word like "bubbles"; one with shut lips on both sides is lengthened instead.
 * With `open-close`, a long open stretch is drawn small for a moment now and then. With the others, a shape that would stay long gives way for a moment to a sound it covers.
 * Returns [{ t, shape, weight }], ending closed.
 */
function drawnTrack(cues, set, { hold = 88, end = null } = {}) {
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

return { VISEMES, ALIASES, viseme, SETS, VRM5, isShut, cueAt, setFor, drawnTrack };
})();
M['performance'] = (() => {
// The performance file and what it means (PERFORMANCE.md, VOICE.md). Draft. Pure: no DOM, no clock, no dependencies.
//
// NDJSON: a header line, then frames { at, type, agent, data } in time order. `at` is milliseconds on the performance's
// own clock. Performance.at(ms) is a pure function of the file and a time, so live, replay, seeking and tests all agree.

const { cueAt, viseme } = M['mouth'];

const FORMAT = 'avatarspec-performance/0.1-draft';
const VOICE_TYPES = ['voice.start', 'voice.cues', 'voice.clock', 'voice.end', 'voice.input'];
const END_REASONS = ['completed', 'interrupted', 'error'];
/** After an interruption every mouth is shut within this long. Faces may take this long to ease shut, never longer. */
const CLOSE_MS = 150;
/**
 * Past the first three a file is refused, so a hostile one can't hang the page (PERFORMANCE.md §5). The rest are for what a
 * file names: bytes in one sound or face, how many of each, bytes of sound once unpacked, and milliseconds to wait.
 */
const LIMITS = { characters: 64 * 2 ** 20, frames: 100_000, cues: 100_000, sound: 16 * 2 ** 20, face: 4 * 2 ** 20, sounds: 500, faces: 64, drawings: 100, pictures: 32 * 2 ** 20, unpacked: 512 * 2 ** 20, wait: 30_000 };

/** Cues in time order, sorted when they are read and not on every message: a long file arrives in many small ones. */
class Timed {
  #list = [];
  #sorted = true;
  get size() { return this.#list.length; }
  add(cue) { this.#sorted &&= !(this.#list.at(-1)?.t > cue.t); this.#list.push(cue); }
  get list() { if (!this.#sorted) { this.#list.sort((a, b) => a.t - b.t); this.#sorted = true; } return this.#list; }
}

/** A type reads the same with or without this in front (PERFORMANCE.md §2). */
const PREFIX = 'org.avatarspec.';

const isNum = (n) => Number.isFinite(n) && n >= 0;
const isId = (s) => typeof s === 'string' && s.length > 0 && s.length <= 400 && [...s].length <= 200;
const maybe = (x, ok) => x === undefined || ok(x);
const isText = (s) => typeof s === 'string';
const need = (ok, message) => { if (!ok) throw new Error(`performance: ${message}`); };

function checkFrame(f) {
  need(f && typeof f === 'object' && isNum(f.at) && typeof f.type === 'string', 'a frame needs `at` and `type`');
  if (!VOICE_TYPES.includes(f.type) && f.type !== 'state.changed') return; // unknown types are ignored, not refused
  const d = f.data;
  need(isId(f.agent) && d && typeof d === 'object', `${f.type} needs an agent and data`);
  if (f.type === 'state.changed') { need(isText(d.state), 'state.changed needs a state'); return; }
  if (f.type !== 'voice.input') need(isId(d.utterance), `${f.type} needs an utterance`);
  if (f.type === 'voice.start') need(maybe(d.audio, isText) && maybe(d.text, isText) && maybe(d.sha256, isText), 'audio, text and sha256 are strings');
  if (f.type === 'voice.cues') {
    need(Array.isArray(d.cues), 'voice.cues needs cues');
    for (const c of d.cues) {
      need(c && isNum(c.t) && maybe(c.d, isNum), 'a cue needs t (and d) in milliseconds');
      need(maybe(c.viseme, isText) && maybe(c.word, isText) && maybe(c.weight, (w) => typeof w === 'number'), 'a cue has the wrong kind of viseme, word or weight');
    }
  }
  if (f.type === 'voice.clock') need(isNum(d.position) && typeof d.playing === 'boolean', 'voice.clock needs position and playing');
  if (f.type === 'voice.end') need(isText(d.reason) && maybe(d.heard, isNum), 'voice.end needs a reason');
  if (f.type === 'voice.input') need(typeof d.speaking === 'boolean', 'voice.input needs speaking');
}

/**
 * Where an utterance's sound may be fetched from, or null when it must not be (PERFORMANCE.md §4). `file` is the address of
 * the performance file, `allow` the other origins the page has chosen to trust.
 */
function soundAddress(audio, file, allow = []) {
  if (typeof audio !== 'string') return null;
  if (/^data:/i.test(audio)) return /^data:audio\/[a-z0-9.+-]{1,60}(?:;[a-z0-9=.+-]{1,60}){0,3};base64,/i.test(audio) ? audio : null;
  try {
    if (/[\s\p{Cc}\\]/u.test(audio)) return null; // URL parsers drop some of these, so ".<tab>./" would become "../"
    if (/^(?!\/)(?!(?:.*\/)?\.\.?(?:\/|$))[^:%?#]+$/.test(audio)) {
      const folder = new URL('.', file), url = new URL(audio, file);
      for (const u of [folder, url]) u.username = u.password = '';
      return url.href.startsWith(folder.href) ? url.href : null; // whatever the rule above missed, this decides
    }
    const url = new URL(audio);
    return /^https:\/\//i.test(audio) && !url.username && !url.password && allow.includes(url.origin) ? url.href : null;
  } catch { return null; }
}

class Performance {
  constructor(header) {
    need(header?.type === 'performance' && header.format === FORMAT, 'not a performance file');
    need(maybe(header.durationMs, isNum), 'durationMs is a number of milliseconds');
    const isMap = (o) => o && typeof o === 'object' && !Array.isArray(o);
    need(maybe(header.title, isText) && maybe(header.cast, (c) => isMap(c) && Object.entries(c).every(([id, who]) => isId(id) && isMap(who) && ['name', 'kind', 'voice', 'voiceLicense'].every((k) => maybe(who[k], isText)))), 'the title or cast is not valid');
    need(maybe(header.made, isText) && maybe(header.consent, isText), 'made and consent are text');
    this.last = 0; // `at` of the last frame that was not broken
    this.header = header;
    this.frames = [];
    this.utterances = new Map();
    this.agents = new Map();
    this.changed = 0; // grows with every frame, so a face can cache what it derives
  }

  static parse(text) {
    need(text.length <= LIMITS.characters, 'the file is too big');
    const lines = text.split('\n').filter((l) => l.trim());
    need(lines.length > 0, 'the file is empty');
    const p = new Performance(JSON.parse(lines[0]));
    need(lines.length <= LIMITS.frames + 1, 'too many frames');
    for (const l of lines.slice(1)) p.add(JSON.parse(l));
    for (const u of p.utterances.values()) u.end ??= { at: p.duration, reason: 'completed', heard: p.#position(u, p.duration) }; // the file stops, so its voices do
    return p;
  }

  toString() { return [this.header, ...this.frames].map((x) => JSON.stringify(x)).join('\n') + '\n'; }

  /**
   * Adds one frame. Frames are in time order. Throws on a broken frame: a file is then refused, a live player skips the
   * frame. Returns false for a frame that is fine but has nothing to act on, such as cues for an ended utterance.
   */
  add(frame) {
    if (typeof frame?.type === 'string' && frame.type.startsWith(PREFIX)) frame = { ...frame, type: frame.type.slice(PREFIX.length) };
    checkFrame(frame);
    const { at, type, agent, data } = frame;
    need(at >= this.last, 'frames must be in time order');
    if (type === 'voice.start') need(!this.utterances.has(data.utterance), `utterance ${data.utterance} was already used`);
    const about = this.utterances.get(data?.utterance);
    if (type === 'voice.cues' && about) need(about.arrived.cues.size + data.cues.length <= LIMITS.cues, 'too many cues');
    this.last = at;
    const who = agent && (this.agents.get(agent) ?? this.agents.set(agent, { states: [], inputs: [], utterances: [] }).get(agent));
    if (type === 'state.changed') who.states.push({ ...data, at }); // the frame's own time, whatever `data` says
    else if (type === 'voice.input') who.inputs.push({ ...data, at });
    else if (type === 'voice.start') {
      const arrived = { cues: new Timed(), words: new Timed() };
      const u = { id: data.utterance, agent, start: at, audio: data.audio ?? null, sha256: data.sha256 ?? null, text: data.text ?? null, arrived, get cues() { return arrived.cues.list; }, get words() { return arrived.words.list; }, clock: [{ at, position: 0, playing: true }], end: null };
      const before = who.utterances.at(-1);
      if (before && !before.end) before.end = { at, reason: 'interrupted', heard: this.#position(before, at) }; // one voice each
      this.utterances.set(u.id, u);
      who.utterances.push(u);
    } else if (VOICE_TYPES.includes(type)) {
      const u = this.utterances.get(data.utterance);
      if (!u || u.end || u.agent !== agent) return false;
      if (type === 'voice.clock') u.clock.push({ at, position: data.position, playing: data.playing });
      else if (type === 'voice.end') u.end = { at, reason: END_REASONS.includes(data.reason) ? data.reason : 'error', heard: data.heard ?? this.#position(u, at) };
      else {
        for (const c of data.cues) {
          if (c.viseme !== undefined) u.arrived.cues.add({ ...c, viseme: viseme(c.viseme), weight: Math.min(1, Math.max(0, c.weight ?? 1)), at });
          if (c.word !== undefined) u.arrived.words.add({ ...c, at });
        }
        u.told = at;
      }
    }
    this.frames.push(frame);
    this.changed++;
    return true;
  }

  get duration() { return Math.max(this.header.durationMs ?? 0, this.last); }

  #anchor(u, at) {
    let anchor = u.clock[0];
    for (const c of u.clock) if (c.at <= at) anchor = c;
    return anchor;
  }

  #position(u, at) {
    const anchor = this.#anchor(u, at);
    return anchor.position + (anchor.playing ? at - anchor.at : 0);
  }

  /** What was known of an utterance at `at`: cues have no effect before they arrived, so seeking and playing agree. */
  #known(u, list, at) { return u.told > at ? list.filter((c) => c.at <= at) : list; }

  /** The utterance an agent is in at `at`: { utterance, position, ended }, or null. */
  speech(agent, at) {
    const list = this.agents.get(agent)?.utterances ?? [];
    for (let i = list.length - 1; i >= 0; i--) {
      const u = list[i];
      if (u.start > at) continue;
      if (u.end && at >= u.end.at) return { utterance: u, position: u.end.heard, playing: false, ended: u.end };
      return { utterance: u, position: this.#position(u, at), playing: this.#anchor(u, at).playing, ended: null };
    }
    return null;
  }

  /** Everything a body needs for one agent at one time. The mouth is `sil` whenever no sound is playing, a stall included. */
  at(agent, at) {
    const who = this.agents.get(agent), s = this.speech(agent, at);
    const last = (list) => { let r = null; for (const x of list ?? []) { if (x.at > at) break; r = x; } return r; };
    const showing = s?.playing ? cueAt(this.#known(s.utterance, s.utterance.cues, at), s.position) : null, cue = showing?.weight > 0 ? showing : null;
    const input = last(who?.inputs);
    return {
      state: last(who?.states)?.state ?? 'idle',
      viseme: cue?.viseme ?? 'sil',
      weight: cue && cue.viseme !== 'sil' ? cue.weight : 0,
      talking: !!s && !s.ended,
      playing: !!s?.playing,
      utterance: s?.utterance ?? null,
      position: s?.position ?? 0,
      ended: s?.ended ?? null,
      userSpeaking: input?.speaking ?? false,
    };
  }

  /** The words to caption for an utterance: all of them so far, cut where the listener stopped hearing. */
  caption(agent, at) {
    const s = this.speech(agent, at);
    if (!s) return { words: [], now: -1, cut: false };
    const cut = !!s.ended && s.ended.reason !== 'completed', { text } = s.utterance;
    const known = this.#known(s.utterance, s.utterance.words, at), words = known.length || !text ? known : [{ t: 0, word: text }]; // no word times: all of it at once
    const said = cut ? words.filter((w) => w.t < s.ended.heard) : words;
    let now = -1;
    if (!s.ended) said.forEach((w, i) => { if (w.t <= s.position) now = i; });
    return { words: said, now, cut };
  }
}

return { FORMAT, VOICE_TYPES, END_REASONS, CLOSE_MS, LIMITS, soundAddress, Performance };
})();
M['features'] = (() => {
// Speech features for the mouth listener: 26 mel bands every 10 ms, levelled against the recent peak.
// The same code makes the training data and runs in the browser. No dependencies, no DOM, no clock.

const BANDS = 26;
const HOP_MS = 10;
const WINDOW_MS = 25, LOW = 80, HIGH = 7000;
const FLOOR = -7; // log10 power, about -70 dB below full scale
const START_PEAK = -3.5; // assumed speech level before any speech is heard
const DECAY = 0.0005; // log10 power per hop: the remembered peak fades 0.5 dB a second

const mel = (f) => 2595 * Math.log10(1 + f / 700);
const unmel = (m) => 700 * (10 ** (m / 2595) - 1);

class Features {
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

return { BANDS, HOP_MS, Features };
})();
M['listener'] = (() => {
// Turns speech audio into mouth shapes, live or offline: features.js, then a small recurrent net, then a steady choice.
// Pure: samples in, { t, v, level } frames out. It never sees text, and nothing leaves the page.

const { BANDS, Features, HOP_MS } = M['features'];

const WINDOW_CENTRE_MS = 12.5;
const sigmoid = (x) => 1 / (1 + Math.exp(-x));

function unpack({ shape, scale, q8 }) {
  const raw = atob(q8), out = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = ((raw.charCodeAt(i) << 24) >> 24) * scale;
  if (out.length !== shape.reduce((a, b) => a * b, 1)) throw new Error('listener model: wrong size');
  return out;
}

class Listener {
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

return { Listener };
})();
M['listener-model'] = (() => {
// The trained mouth listener. Generated by tools/voice/train/train.py and tools/voice/build.mjs. Do not edit.
const MODEL = {"format":"avatarspec-listener/1","visemes":["sil","PP","FF","TH","DD","kk","CH","SS","nn","RR","aa","E","I","O","U"],"bands":26,"hidden":64,"ahead":8,"mean":[0.2177,0.1897,0.1349,0.1004,0.0598,-0.0144,-0.0862,-0.1269,-0.1623,-0.205,-0.2439,-0.2685,-0.2868,-0.3117,-0.3351,-0.3458,-0.35,-0.3641,-0.3922,-0.4274,-0.4599,-0.4902,-0.5207,-0.5661,-0.6052,-0.6296],"std":[0.9828,0.9788,0.9469,0.9285,0.9061,0.8656,0.8262,0.8005,0.7804,0.7598,0.7409,0.7264,0.7152,0.7045,0.696,0.6972,0.7025,0.7014,0.6925,0.6792,0.6674,0.6607,0.6518,0.6444,0.638,0.6372],"wi":{"shape":[192,26],"scale":0.00972913,"q8":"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"},"wh":{"shape":[192,64],"scale":0.01277713,"q8":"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"},"bi":{"shape":[192],"scale":0.00709487,"q8":"E/sKHEMi3f3uJgLpGR0jFj0NDvsnSvc8S/4WEvbu8ykeQOFGBB/t+hcRAQ2sLgD/1xY5EisIMCIjOvIXFwMHEAJ7BRj96flOCC9H+VsOXxNHPOkuKdoYIxBTGUx/HBoY+0b+LyI8TFYSMELvBz4d+DT7LCYHICfRyCYbQQsqUcEc6ujjrEIZJSAGCunp/CUHC/kD5d7I6PUzFygFyhPwQVMC8j37G/tMCA4Y/hAiIQrWOOq5HREKTRHs780GuBTe"},"bh":{"shape":[192],"scale":0.00663239,"q8":"DfstDkAY6gLmIwj7JRERJD32EO8PR/QmOwIZI/jc+iImRds7AzDv9BQf7QysMvwc4xZLDjUjJzQtVf8jDQj7FORfEh/k+d1V8C5ZFGgTVxw5UN88K+UWJig8LFB/LxYE/Ub1NypJQE8TKSz6JDkn6lDzLUMgPTvByh4qTBE1P9K/IxbK6ma2FdlSMND88g3M/OwiALOVDbomD0nFCCFYM+T/z/cPFPjQNB1R9iDm3wP6L+ZURRQDdxwPzdUq4QeD"},"wo":{"shape":[15,64],"scale":0.02465954,"q8":"CBPvBf/08wAEAf0H8AYF8gj9/+8F+en+/+j/BvwS/f8C+OgG//7kCQAvCPYC8QsRFQn/6wD/6Q/82fX9BO0KAvSm9vYBCPX0AP8KAv4U4AEDLwfuCf8GBvn8CPn0AP8SBQ75BfIJ+Qb/DAAA/iHn8g4FAv0H6Q4JBA78+QcM/fcfHAn1AP4A3vgC8/LcAucaKOYL/f0iCOEA//oOAvMLBBIV/7zqGBgA7u3wCAzL+woPFvQIG/kKAfssIhH+CPcBCPfx+Ab1EQ3pFwn05gf8Fu0FDef2EvDzEQUAI/f6BvEJm/+h+QIq7wsLC/IAAAAQDP/q9PIE9wP//gwc8wjqCAMXCvv4DgEABvcJAtwkEPfg1fPqBfz18AQFDfAH/Pb5ASIQzQDmBf729An/ADD75fnv5f3zAhH1CgXi6wP++/4HLxAI/AYP+fYW7w7g+xT0+Un9AAf5CwT4BPvp+gAGBQM4EPr6DQD6B9s5CPzt9wgIAuP+/wEF8gvn+RL99gMEChcCAfcDCf8LCPcA8/YA/QP88vX5Ag74/foCAQf7APYFFwIfDf78CAH7gfoJGPv8APgAAQMI+/oF+ef6/PcC9AUMCP/+/vwAFwPzAtPiCQr61AnhAgoISAYNEAT57w4N+Cnw/Pr88xcNCAj+9/MFAyzbEAYJ8wPzExkNAPb5BAr42voKAgb0ERD8APQ85RPvAOz9EvoA+/v6/fjn+/sIDAECDcQF//n6+9QJ/f3lFvrq+wgJ9iIG/guw9vL6DAP3+xAJ8AIB+voHAvcIcgUA/v7x9h3+/BT5CQ8C/gMJCvz9Dfse8wUJ+fzy8vv1AQf+Df/uAwQJ6///IwYH+9IC//f3/wQFCv3O8gnTGe32DAsH8vsf6PMGCfvr7DP/+fz6Bv0HIQwI9A0MxfkD6QABA+QJB+z6BxEA8xIBCAT2MAQCCwAAAv0CXvH59v7YCPz9/PH9J/0F+wD9B/4IBP358f7P/yADCxn5ANH89Q0I/fzk/gPL/f31BAQLDhwD69MB+wAQAgPx+uH99BIE5PoA+fwF/ST8/Ov6ABcCAxj9/f7/7ggz+QAE8PwQCPsP+QHv8AYPXAcLAfYG5w0TAvfc/fQRAx8B/Q328v4SGRH0DCMK+Azv+g0AA/gT/toEDvn6AQH7LRrzO+8KKvsBBN4CFdHyAvD1/P398ykQwAoSEgD8Kgb+AfYI8gbzH+Mv5AXwDA4HBAP8FggBBfT/CvYHAgnlCRIPAND95SYVBwkRBf4D/xUADg8T/gAPCA//WiAJ"},"bo":{"shape":[15],"scale":0.00501969,"q8":"CVfds0G6Xn/w+tmuH4LM"}};

return { MODEL };
})();
M['turn'] = (() => {
// How a flat face looks around and seems to have depth. Draft. No dependencies, and nothing here touches the page.
//
// One rule moves everything. A face looks at a point in front of it; the direction to that point is a place on a ball.
// Seen from the front, a straight sweep across the ball bows away from its middle: over the top half of the face the eyes
// travel in an arch, over the bottom half in a cup. Each feature then goes its own share of that way, by how far it stands
// out from the head. So always ease where the face is looking, and never where a feature is: eased positions go straight.

const D = 0.6; // how far in front of the face the point is, against the farthest it can be to a side; less bows more
/** The direction to a point (x and y from -1 to 1, right and down) as a place on the ball, seen from the front. */
function aim(x, y) {
  const far = Math.max(1, Math.hypot(x, y)), a = x / far, b = y / far, long = Math.hypot(a, b, D);
  return [a / long, b / long];
}

// How far each feature stands out, against the eyes. Measured on MediaPipe's average face, from the side of the face, which
// is what a head seems to turn around. What is not listed stays put: hair, ears and the outline.
const DEPTH = { white: 1, eye: 1, pupil: 1, lid: 1, lash: 1, cheek: 1, brow: 1.1, glasses: 1.1, muzzle: 1.2, mouth: 1.3, nose: 1.7 };
/** Shares of the width of the face: how far the eyes go when it turns all the way, and what the pupils add to that. */
const TURN = 0.035, GAZE = 0.06;
const NARROW = 0.14; // how much the eye on the far side closes up

// Eases into a limit instead of stopping at it. Each way has its own: a shared one makes the pupil jump sideways as the look
// crosses the middle of an eye with no room up or down. It is never steeper than 1, so a limit never makes a step longer.
const within = (v, less, more) => { const most = v < 0 ? less : more; return most > 0 ? v / (1 + (v / most) ** 4) ** 0.25 : 0; };

/**
 * Where a part goes, in hundredths of the drawing: { x, y, wide }.
 * part: { kind, box, depth?, room?, home? }; face: { at: [x, y], width, reach?, gaze?, grid? }; eyes and head: two places on the ball.
 * reach is less than 1 where the drawing has little room: one share, or four for left, right, up and down.
 * room is how far a pupil can go in its white, left, right, up and down, and home is the middle of that white, across.
 * gaze is the share of the pupils' own look, less than 1 where eyes with no whites would leave their brows behind.
 */
function place(part, face, eyes, head) {
  const looks = part.kind === 'pupil' || part.kind === 'eye', { grid, width, reach = 1, gaze = 1 } = face;
  const far = (v, i) => v * width * (Array.isArray(reach) ? reach[i * 2 + (v > 0)] : reach);
  if (grid) { // pixel art moves whole pixels, and only its eyes do
    const step = (v) => (looks && Math.abs(v) > 0.45 ? Math.sign(v) * grid : 0), [l, r, u, d] = part.room ?? [grid, grid, grid, grid], x = step(eyes[0]), y = step(eyes[1]);
    return { x: Math.max(-l, Math.min(r, x)), y: Math.max(-u, Math.min(d, y)), wide: 1 };
  }
  const depth = (part.depth ?? DEPTH[part.kind] ?? 0) * TURN;
  if (!depth || !width) return { x: 0, y: 0, wide: 1 };
  let x = far(head[0], 0) * depth, y = far(head[1], 1) * depth;
  if (looks) {
    let gx = far(eyes[0], 0) * GAZE * gaze, gy = far(eyes[1], 1) * GAZE * gaze;
    if (part.room) { // a pupil stays inside the white of its eye, wherever in it the artist put it
      const [l, r, u, d] = part.room;
      gx = within(gx, l, r); gy = within(gy, u, d);
    }
    x += gx; y += gy;
  }
  const own = part.box[0] + part.box[2] / 2, middle = part.home ?? own, side = Math.max(-1, Math.min(1, (middle - face.at[0]) / (width * 0.2)));
  const wide = ['mouth', 'nose', 'muzzle', 'glasses'].includes(part.kind) ? 1 : 1 - NARROW * Math.max(0, side * head[0]);
  return { x: x + (own - middle) * (wide - 1), y, wide }; // a pupil closes up together with its white
}

const hash = (seed) => { let h = 2166136261; for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return () => { h = (Math.imul(h, 1664525) + 1013904223) >>> 0; return h / 4294967296; }; };

/**
 * Where an avatar looks when nobody has its attention, at `t` ms: a point, or null when it looks at you. The same every time
 * for one seed. Two times in three something goes by, and its eyes follow it from one side to the other.
 */
function glanceAt(seed, t) {
  const rnd = hash(`${seed} glances`), time = t % 600000; // the same ten minutes again, so that finding the place never gets slow
  for (let at = 800 + rnd() * 2500; at <= time;) {
    const passes = rnd() < 0.67, long = passes ? 1700 + rnd() * 900 : 700 + rnd() * 1300, side = rnd() < 0.5 ? -1 : 1;
    // Above or below the middle of the face and never level with it, where the way across is a straight line.
    const y = (rnd() < 0.5 ? -1 : 1) * (0.4 + rnd() * 0.4), from = side * (0.6 + rnd() * 0.35), to = -side * (0.6 + rnd() * 0.35), gap = 1500 + rnd() * 3500;
    if (time < at + long) {
      const k = passes ? Math.max(0, Math.min(1, (time - at - 350) / (long - 700))) : 0;
      return [from + (to - from) * k * k * (3 - 2 * k), y];
    }
    at += long + gap;
  }
  return null;
}

/** What one face is looking at, eased: the eyes go first and the head follows. Give it the point on every frame. */
class Look {
  constructor() { this.reset(); }

  reset() { this.eyes = [0, 0]; this.head = [0, 0]; this.goal = [0, 0]; this.speed = [0, 0]; this.target = [0, 0]; this.moved = 0; this.late = null; this.follows = false; this.now = null; }

  /** @param {number} now ms @param {[number, number] | null} point -1 to 1 each way from the middle of the face, or null: straight at you */
  at(now, point) {
    const to = point ?? [0, 0], dt = this.now === null ? 0 : Math.min(100, now - this.now) / 1000;
    this.now = now;
    if (Math.hypot(to[0] - this.target[0], to[1] - this.target[1]) > 0.04) { this.target = [...to]; this.moved = now; }
    // Small moves are for the eyes alone. The head comes along for a big one, a tenth of a second later, or once the eyes have stayed.
    const waited = now - this.moved, apart = Math.hypot(to[0] - this.goal[0], to[1] - this.goal[1]);
    if (apart > 0.33) { if ((this.late ??= now + 100) <= now) this.follows = true; } else this.late = null;
    if (this.follows || waited > 400) this.goal = [...to];
    if (waited > 100) this.follows = false; // what it followed has stopped
    for (const i of [0, 1]) {
      this.eyes[i] += (to[i] - this.eyes[i]) * (1 - Math.exp(-dt / 0.045));
      // A critically damped spring, solved exactly for this frame: it starts softly, never overshoots, and any frame rate gives the same path.
      const w = 14, off = this.head[i] - this.goal[i], k = this.speed[i] + w * off, e = Math.exp(-w * dt);
      this.head[i] = this.goal[i] + (off + k * dt) * e;
      this.speed[i] = (this.speed[i] - w * k * dt) * e;
    }
    return { eyes: aim(...this.eyes), head: aim(...this.head) };
  }
}

return { aim, DEPTH, TURN, place, glanceAt, Look };
})();
M['face'] = (() => {
// Draws one talking 2D face from a face file (tools/voice/build-faces.mjs). Draft. No dependencies.
//
// Every shape is a finished SVG shown through <img>, so package art never runs script and needs no inline styles. All
// shapes are decoded before the first word; a change of mouth is one image shown and one hidden.

const { drawnTrack, setFor, viseme, SETS } = M['mouth'];
const { CLOSE_MS, LIMITS } = M['performance'];
const { place } = M['turn'];

/** Blinks at uneven 2 to 6 second gaps, the same every time for one agent. */
function blinksAt(seed, t, ms = 130) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const rnd = () => { h = (Math.imul(h, 1664525) + 1013904223) >>> 0; return h / 4294967296; };
  let at = 500 + rnd() * 2500;
  while (at + ms <= t) at += 2000 + rnd() * 4000;
  return t >= at;
}

const SMALLER = { wide: 'open', round: 'pucker' };
/**
 * Which drawing a face shows for a shape at a loudness: loud words open wider than quiet ones. A mouth may be a list of up
 * to three drawings, from small to large. With two, the second is for every louder sound; one is the same as no list.
 */
function drawing(face, shape, weight) {
  const count = [face.mouths[shape]].flat().length;
  if (count > 1) return `${shape}.${Math.min(weight < 0.4 ? 0 : weight < 0.75 ? 1 : 2, count - 1)}`;
  return weight < 0.4 && SMALLER[shape] ? drawing(face, SMALLER[shape], weight) : shape;
}

/** The mouth track of one utterance for one face, worked out again only when something was added. */
class Tracks {
  constructor(performance) { this.p = performance; this.cache = new Map(); }

  shape(set, utterance, position) {
    const key = `${set} ${utterance.id}`;
    let e = this.cache.get(key);
    if (!e || e.cues !== utterance.cues.length) {
      const last = utterance.cues[utterance.cues.length - 1];
      e = { cues: utterance.cues.length, track: drawnTrack(utterance.cues, set, last?.d != null ? { end: last.t + last.d } : {}) };
      this.cache.set(key, e);
    }
    let now = null;
    for (let lo = 0, hi = e.track.length - 1; lo <= hi;) { const mid = (lo + hi) >> 1; if (e.track[mid].t <= position) { now = e.track[mid]; lo = mid + 1; } else hi = mid - 1; }
    return now ?? { shape: SETS[set].sil, weight: 0 };
  }
}

const hasPicture = (mouths, shape) => Object.hasOwn(mouths, shape) && [mouths[shape]].flat().length > 0;
/** The set a face file is played with, or null if its mouth stays at rest. */
const playedSet = ({ set, mouths }) => setFor(set, (shape) => hasPicture(mouths, shape));

/**
 * How many characters of picture a face file turns into, worked out before any is made: each mouth is drawn on a copy of
 * the whole face, and again for a blink. Throws if it is not a face file or has too many drawings.
 */
function pictureSize(data) {
  const text = (...list) => list.every((x) => typeof x === 'string');
  if (data?.format !== 'avatarspec-face/0.1-draft' || typeof data.set !== 'string' || !data.mouths) throw new Error('not a face file');
  if (Object.hasOwn(SETS, data.set) && !Object.values(SETS[data.set]).every((shape) => hasPicture(data.mouths, shape))) throw new Error('a face is missing a mouth its set needs');
  const { pre, post, rest, listening = rest, lid } = data, parts = Object.values(data.mouths).flat();
  if (!text(pre, post, rest, listening ?? rest, lid ?? '', ...parts)) throw new Error('not a face file');
  if (parts.length * (lid ? 2 : 1) + 2 > LIMITS.drawings) throw new Error('a face has too many drawings');
  if (data.turn) return partsSize(data);
  let size = rest.length + (listening ?? rest).length;
  for (const part of parts) size += (pre.length + part.length + post.length) * (lid ? 2 : 1);
  if (!lid || size > LIMITS.pictures) return size;
  for (const part of parts) size += ((pre + part + post).split('data-lid').length - 1) * lid.length; // counted in the whole picture, as it is drawn
  return size;
}

/** The same for a face cut into parts, which turns them into pictures and not the whole drawings. Throws if they do not fit together. */
function partsSize({ turn, mouths }) {
  const { view, own, face, parts, looks } = turn, bad = () => { throw new Error('not a face file: its parts are wrong'); };
  const numbers = (list, n) => Array.isArray(list) && list.length === n && list.every((v) => Number.isFinite(v) && Math.abs(v) < 1e5);
  if (!numbers(view, 4) || !Array.isArray(parts) || typeof looks !== 'object' || !looks || !numbers(face?.at, 2) || !Number.isFinite(face.width) || ![face.grid ?? 0, face.gaze ?? 1].every(Number.isFinite) || !(Number.isFinite(face.reach ?? 1) || numbers(face.reach, 4))) bad();
  if (!(view[2] > 0 && view[3] > view[2] / 10 && view[3] < view[2] * 10)) bad();
  if (parts.length > LIMITS.drawings) throw new Error('a face has too many drawings');
  if (!Object.entries(own ?? {}).every(([k, v]) => typeof v === 'string' && /^[a-z-]+$/.test(k) && /^[^"<>&]*$/.test(v))) bad();
  const names = ['idle', 'listening', ...Object.entries(mouths).flatMap(([s, m]) => (Array.isArray(m) && m.length > 1 ? m.map((_, i) => `${s}.${i}`) : [s]))];
  if (!names.every((n) => Array.isArray(looks[n]) && looks[n].every((p) => Number.isInteger(p) && p >= 0 && p < parts.length))) bad();
  const head = Object.entries(own ?? {}).reduce((n, [k, v]) => n + k.length + v.length + 4, 0); // written again on every part
  let size = 0;
  for (const p of parts) {
    if (!numbers(p?.box, 4) || p.box.some((v) => v < 0 || v > 100) || !p.box[2] || !p.box[3] || typeof p.art !== 'string' || typeof p.kind !== 'string' || (p.room && !numbers(p.room, 4)) || ![p.depth ?? 0, p.home ?? 0].every(Number.isFinite)) bad();
    size += p.art.length + head;
  }
  return size;
}

const LOOK = { eyes: [0, 0], head: [0, 0] };

class Face {
  /** @param {object} data a face file @param {string} [seed] sets the blink times */
  constructor(data, seed = data.agent) {
    if (pictureSize(data) > LIMITS.pictures) throw new Error('a face has too many pictures');
    this.data = data;
    this.seed = seed;
    this.element = document.createElement('span');
    this.element.className = 'face';
    this.images = new Map();
    this.now = null;
    this.pose = null;
    this.painted = new WeakMap();
    /** Where it looks: what Look.at() returns, or null for straight at you. Only a face cut into parts can look around. */
    this.look = null;
    this.set = playedSet(data);
    this.closed = this.set ? SETS[this.set].sil : 'idle';
    if (data.turn) { this.#cut(data.turn); return; }
    const { pre, post, mouths, lid } = data;
    this.#add('idle', data.rest); // not 'rest': Block Buddies have a mouth of that name
    this.#add('listening', data.listening ?? data.rest);
    for (const [shape, m] of Object.entries(mouths)) {
      [m].flat().forEach((part, i, all) => {
        const id = all.length > 1 ? `${shape}.${i}` : shape, svg = pre + part + post;
        this.#add(id, svg);
        if (lid) this.#add(`${id} blink`, svg, lid);
      });
    }
    this.ready = Promise.all([...this.images.values()].map((i) => i.decode().catch(() => {})));
    this.#show('idle');
  }

  #add(id, svg, lid) {
    if (!/^<svg[^>]*\swidth=/.test(svg)) svg = svg.replace(/^<svg /, '<svg width="512" height="512" '); // Firefox draws no canvas image without a size
    // data:, not blob:. A blob: picture opened in its own tab runs its scripts as this site; a data: one belongs to no site.
    const url = `data:image/svg+xml,${encodeURIComponent(lid ? svg.replaceAll('data-lid', () => `style="${lid}"`) : svg.replaceAll(' data-lid', ''))}`;
    const img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    img.src = url;
    img.style.visibility = 'hidden';
    this.images.set(id, img);
    this.element.append(img);
  }

  /** One small picture for each part, all in place, and those of the present look visible. */
  #cut({ view: [left, top, w, h], own, parts }) {
    const head = Object.entries(own ?? {}).map(([k, v]) => ` ${k}="${v}"`).join('');
    this.parts = parts.map((part) => {
      const [x, y, wide, tall] = part.box, img = document.createElement('img'), px = [wide * w, tall * h].map((v) => Math.max(8, Math.round((v / 100) * (512 / w))));
      const svg = `<svg xmlns="http://www.w3.org/2000/svg"${head} viewBox="${[left + (x / 100) * w, top + (y / 100) * h, (wide / 100) * w, (tall / 100) * h].map((v) => +v.toFixed(4)).join(' ')}" width="${px[0]}" height="${px[1]}" preserveAspectRatio="none">${part.art}</svg>`;
      img.alt = '';
      img.draggable = false;
      img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
      Object.assign(img.style, { inset: 'auto', left: `${x}%`, top: `${y}%`, width: `${wide}%`, height: `${tall}%`, visibility: 'hidden' });
      this.element.append(img);
      return { ...part, img, shown: false, moved: '' };
    });
    this.ready = Promise.all(this.parts.map((p) => p.img.decode().catch(() => {})));
    this.#show('idle');
    this.#turn();
  }

  /** Puts every visible part where the look takes it. */
  #turn() {
    const { turn, lid } = this.data, { eyes, head } = this.look ?? LOOK, blink = this.now.endsWith(' blink');
    for (const p of this.parts) {
      if (!p.shown || p.kind === 'back') continue;
      const { x, y, wide } = place(p, turn.face, eyes, head), shut = blink && p.lid && /scale/.test(lid) ? 0.1 : 1;
      p.at = { x, y, wide, shut };
      const moved = x || y || wide !== 1 || shut !== 1 ? `translate(${((x / p.box[2]) * 100).toFixed(1)}%, ${((y / p.box[3]) * 100).toFixed(1)}%) scale(${wide.toFixed(3)}, ${shut})` : '';
      if (moved !== p.moved) p.img.style.transform = p.moved = moved;
    }
  }

  #show(id) {
    if (id === this.now) return;
    if (this.parts) {
      const [name, blink] = id.split(' '), on = new Set(this.data.turn.looks[name]), hides = blink && !/scale|opacity:1/.test(this.data.lid);
      this.parts.forEach((p, i) => {
        const shown = on.has(i) && (p.kind === 'lid' ? !!blink : !(hides && p.lid));
        if (shown !== p.shown) { p.shown = shown; p.img.style.visibility = shown ? 'visible' : 'hidden'; }
      });
      this.now = id;
      return;
    }
    if (this.now) this.images.get(this.now).style.visibility = 'hidden';
    this.images.get(id).style.visibility = 'visible';
    this.now = id;
  }

  /**
   * Draws the agent as it is at `at` ms.
   * @param {ReturnType<import('./performance.js').Performance['at']>} s
   * @param {Tracks} tracks
   */
  draw(s, tracks, at, { reduced = false } = {}) {
    const since = s.ended ? at - s.ended.at : Infinity, cut = s.ended?.reason === 'interrupted';
    let id, lift = 0, lean = 0;
    if (s.talking) {
      const m = s.playing && this.set ? tracks.shape(this.set, s.utterance, s.position) : { shape: this.closed, weight: 0 }; // a stalled sound shuts the mouth
      id = drawing(this.data, m.shape, m.weight);
      lift = m.shape === this.closed ? 0 : m.weight;
      if (this.data.lid && this.set && !reduced && blinksAt(this.seed, at)) id += ' blink';
    } else if (cut && since < CLOSE_MS) id = drawing(this.data, this.closed, 0); // shut at once, then turn to the person
    else id = cut || s.userSpeaking || s.state === 'listening' ? 'listening' : 'idle';
    if (cut && since < 450) lean = Math.sin(Math.PI * Math.min(1, since / 450)); // a small start: it heard you
    this.#show(id);
    if (this.parts) { if (reduced) this.look = null; this.#turn(); }
    // The body moves a little with the voice: eased here, never by a CSS transition, so a seek lands on the same picture.
    this.lift = reduced ? 0 : (this.lift ?? 0) + (lift - (this.lift ?? 0)) * 0.25;
    this.pose = reduced || (this.lift < 0.01 && !lean) ? null : { y: (-1.6 * this.lift + 1.2 * lean).toFixed(2), turn: (-2.5 * lean).toFixed(2), size: (1 - 0.03 * lean).toFixed(3) };
    this.element.style.transform = this.pose ? `translateY(${this.pose.y}%) rotate(${this.pose.turn}deg) scale(${this.pose.size})` : '';
    return id;
  }

  /**
   * Paints what draw() last chose onto a canvas, for a texture or a recording. Returns false if nothing changed.
   * `move` adds the small body movement; leave it off when something else, like a 3D head, moves the face.
   * @param {HTMLCanvasElement | OffscreenCanvas} canvas
   */
  paint(canvas, { move = false } = {}) {
    const { width: w, height: h } = canvas, pose = move ? this.pose : null, key = `${this.now} ${w} ${h} ${pose ? Object.values(pose) : ''} ${this.parts?.map((p) => p.shown && p.moved) ?? ''}`;
    if (this.painted.get(canvas) === key) return false;
    this.painted.set(canvas, key);
    const c = canvas.getContext('2d');
    c.clearRect(0, 0, w, h);
    c.save();
    if (pose) { c.translate(w / 2, h / 2 + (pose.y / 100) * h); c.rotate((pose.turn * Math.PI) / 180); c.scale(+pose.size, +pose.size); c.translate(-w / 2, -h / 2); }
    if (this.parts) {
      for (const p of this.parts) {
        if (!p.shown) continue;
        const [x, y, wide, tall] = p.box, at = p.kind === 'back' ? { x: 0, y: 0, wide: 1, shut: 1 } : p.at, dw = wide * at.wide, dh = tall * at.shut;
        c.drawImage(p.img, ((x + at.x + (wide - dw) / 2) / 100) * w, ((y + at.y + (tall - dh) / 2) / 100) * h, (dw / 100) * w, (dh / 100) * h);
      }
    } else c.drawImage(this.images.get(this.now), 0, 0, w, h);
    c.restore();
    return true;
  }

  remove() { this.element.remove(); }
}

/** The shape a face file draws for a viseme, for callers without a performance. null if its mouth stays at rest. */
const shapeOf = (data, name) => { const set = playedSet(data); return set && SETS[set][viseme(name)]; };

return { blinksAt, drawing, Tracks, pictureSize, Face, shapeOf };
})();
M['live'] = (() => {
// Mouth cues from a live audio track (a MediaStream, an <audio> element or any Web Audio node). Draft.
//
// The track is read through an AnalyserNode, so there is no worklet file to serve and it works under a strict CSP. The
// listener answers a little after the sound, so the sound is played through a delay of the same length: what you hear
// and what you see belong together. Nothing is recorded or sent anywhere.

const { Listener } = M['listener'];
const { isShut, viseme } = M['mouth'];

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
const cuesFromSound = async (samples, rate, model, wanted = () => true) => {
  const cues = [], listener = new Listener(rate, model), hear = changes((cue) => cues.push(cue));
  for (let i = 0; i < samples.length; i += rate) {
    listener.push(samples.subarray(i, i + rate), hear);
    if (i % (10 * rate) === 0) await new Promise((ok) => { setTimeout(ok); });
    if (!wanted()) return null;
  }
  cues.push({ t: Math.round((samples.length / rate) * 1000), viseme: 'sil', weight: 0 });
  return cues;
};

class LiveCues {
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
function captionPages(words, room = 74) {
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
function cutShort(words, heard) {
  const last = words.at(-1);
  if (!last) return [];
  const letters = bare(last.word), part = letters.slice(0, last.d ? Math.round((letters.length * (heard - last.t)) / last.d) : letters.length).join('');
  const kept = part ? [...words.slice(0, -1), { ...last, word: part }] : words.slice(0, -1); // it had hardly begun
  return kept.map((w, i) => (i < kept.length - 1 ? w : { ...w, word: `${bare(w.word).join('')}—` }));
}

return { cuesFromSound, LiveCues, captionPages, cutShort };
})();
M['sound'] = (() => {
// A phone's silent switch. On an iPhone, sound made with Web Audio is muted while the phone is on silent, though a video is
// not. A page can say that it plays media, as a video does. It says so only while something plays, so that it does not keep
// the phone's sound to itself or somebody's music stopped.

const LINGER = 1000; // ms: a cut fades out first, and an answer straight after it changes nothing
const page = (globalThis[Symbol.for('avatarspec.sound')] ??= { players: new Set(), ours: false }); // shared, because two scripts on a page may each hold a copy of this file
page.listeners ??= new Set(); // players that listen, and the streams they were given; the first copy may be an older one, which kept only players

/** A stream may be a microphone, and only the page can close that. No event says when it does, so its tracks are looked at each time. */
const closed = (x) => typeof x.getAudioTracks === 'function' && x.getAudioTracks().every((track) => track.readyState !== 'live');

/** Sets the page's type to match what is going on. It only ever changes 'auto', and what it set itself. */
function settle() {
  for (const x of page.listeners) if (closed(x)) page.listeners.delete(x);
  const session = globalThis.navigator?.audioSession, media = page.players.size > 0 && !page.listeners.size;
  if (media && session?.type === 'auto') { // else it is set already, or the page chose a type itself: 'play-and-record' keeps a microphone open
    session.type = 'playback';
    page.ours = true;
  } else if (!media && page.ours) {
    page.ours = false;
    if (session?.type === 'playback') session.type = 'auto';
  }
}

/** `player` is about to make sound. Call it from the tap that starts it. */
function sounding(player) {
  page.players.add(player);
  settle();
}

/** `player` is about to take a live voice. That may be a microphone, which the browser may close while a page only plays, so this comes before anything that plays. Its `stream` counts until its last track has ended, even once the player is quiet. */
function listening(player, stream) {
  page.players.delete(player);
  page.listeners.add(player);
  if (stream) page.listeners.add(stream);
  settle();
}

/** `player` has stopped, paused, been cut off or heard the last of a live voice. `now` skips the wait. */
function quiet(player, now = false) {
  page.players.delete(player);
  page.listeners.delete(player);
  if (now) settle(); else setTimeout(settle, LINGER);
}

/** What to tell the listener where a page cannot do this: an iPhone or iPad with an older system. Empty everywhere else. */
const silentHint = () => (!navigator.audioSession && 'ongesturestart' in globalThis && navigator.maxTouchPoints > 0 ? 'No sound? Check the silent switch.' : '');

/**
 * How late the speakers are, in seconds. It can change while a sound plays, for one when headphones connect. Firefox on Linux
 * is not asked before version 164: the first question can freeze the page there for good (Mozilla bug 2087988, fixed in 164).
 * It gets a usual value. Two limits there. Bluetooth headphones are later than that, by an estimated 0.1 to 0.2 seconds, so
 * mouths come early with them. And a Firefox that hides which system it runs on is asked like any other browser.
 */
function outputDelay(context) {
  if (/Linux.*Firefox\/(\d+)/.exec(navigator.userAgent)?.[1] < 164) return 0.04;
  return context.outputLatency || context.baseLatency || 0;
}

return { sounding, listening, quiet, silentHint, outputDelay };
})();
M['as-talk'] = (() => {
// <as-talk>: talking 2D faces from one script tag. Draft. No dependencies.
//
//   <script type="module" src="as-talk.js"></script>
//   <as-talk src="exchange.ndjson"></as-talk>
//
// `src` is a performance file whose header has a cast: { "nova": { "name": "Nova", "face": "faces/moods.json" } }.
// It plays the file, captions it, can be interrupted, and saves what really happened as a new performance file.
// Sound never starts by itself. Package art is only ever shown as images, and nothing leaves the page. A file can only
// name sound and faces in its own folder or below; allow="https://sounds.example" lets it name those sites too.
// A cast entry with no face still speaks and is captioned, for a page that draws the bodies itself from `live` and `now`;
// { "kind": "person" } marks a recorded person, whom nobody can interrupt. caption-length="40" makes captions shorter.
//
// Methods: load(text, base), play(), pause(), interrupt(), stop(), seek(ms), listen(agent, node), save(), canvas(agent).
// Events: `frame` (detail: the frame just added), `change`, `ended`.

const { Performance, FORMAT, CLOSE_MS, LIMITS, soundAddress } = M['performance'];
const { Face, Tracks, pictureSize } = M['face'];
const { LiveCues, captionPages, cuesFromSound, cutShort } = M['live'];
const { MODEL } = M['listener-model'];
const { listening, outputDelay, quiet, silentHint, sounding } = M['sound'];

const NO_SOUND = 'Playing without sound. To try the sound, press Pause, then Resume.', NOT_STARTED = 'The sound didn’t start. Press Play to try again.';
const SLOW = 300; // ms a start may take before the button says "Loading"

const CSS = `
:host { display: block; color: inherit; font: inherit; }
[hidden] { display: none !important; }
.stage { display: flex; flex-wrap: wrap; justify-content: center; gap: 16px; }
.waiting:empty::before { content: ""; width: var(--as-size, clamp(96px, 38%, 260px)); aspect-ratio: 1; margin-bottom: calc(8px + 1lh + 1.25em); } /* a row of faces and their names, so the page does not jump when they arrive */
figure { margin: 0; width: var(--as-size, clamp(96px, 38%, 260px)); text-align: center; }
.face { display: block; position: relative; width: 100%; aspect-ratio: 1; border-radius: 18%; overflow: hidden; background: var(--as-bg, #f4f1ea); }
.face img { position: absolute; inset: 0; width: 100%; height: 100%; }
figcaption { margin-top: 8px; font-weight: 600; }
figcaption small { display: block; min-height: 1.5em; font-weight: 400; }
figcaption span { text-decoration: none; }
.talking figcaption span { text-decoration: underline; text-decoration-thickness: 3px; text-underline-offset: 4px; }
.caption:empty { visibility: hidden; }
.caption { min-height: calc(2.9em + 20px); box-sizing: border-box; margin: 12px auto; padding: 10px 14px; max-width: 46ch; border-radius: 10px; background: #1c1c1e; color: #fff; font-size: 18px; line-height: 1.45; text-wrap: balance; }
.caption b { color: #ffe08a; }
.caption .later { color: #b9bac0; }
.caption mark { background: none; color: #fff; text-decoration: underline; text-underline-offset: 4px; }
.controls { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 12px; }
button { font: inherit; min-width: 44px; min-height: 44px; padding: 8px 16px; border: 1px solid currentColor; border-radius: 10px; background: none; color: inherit; cursor: pointer; }
button:focus-visible { outline: 3px solid var(--as-accent, #2a50b8); outline-offset: 2px; }
button[aria-pressed="true"]::before { content: "✓ "; }
button:disabled, button[aria-disabled="true"] { opacity: .55; cursor: default; }
.note { text-align: center; min-height: 1.5em; margin: 8px 0 0; }
.transcript { margin: 12px auto 0; max-width: 60ch; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
`;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const unpackedSize = (buffer) => buffer.length * buffer.numberOfChannels * 4;
const toBytes = (uri) => Uint8Array.from(atob(uri.slice(uri.indexOf(',') + 1)), (c) => c.charCodeAt(0)).buffer;

class AsTalk extends HTMLElement {
  static observedAttributes = ['src'];

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' }), sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    root.adoptedStyleSheets = [sheet];
    this.stage = el('div', { className: 'stage' });
    this.captions = el('p', { className: 'caption' });
    this.captions.setAttribute('aria-hidden', 'true'); // the transcript below says the same, once, for screen readers
    this.buttons = {
      play: el('button', { type: 'button', textContent: 'Play', disabled: true }), // until there is something to play
      interrupt: el('button', { type: 'button', textContent: 'Cut in', disabled: true }),
      captions: el('button', { type: 'button', textContent: 'Captions' }),
      replay: el('button', { type: 'button', textContent: 'Replay', disabled: true }),
      save: el('button', { type: 'button', textContent: 'Save session', disabled: true }),
    };
    this.buttons.captions.setAttribute('aria-pressed', 'true');
    this.note = el('p', { className: 'note' });
    this.note.setAttribute('role', 'status');
    this.log = el('div', { className: 'sr' });
    this.log.setAttribute('role', 'log');
    root.append(this.stage, el('div', { className: 'controls' }, ...Object.values(this.buttons)), this.captions, this.note, this.log); // the buttons stay beside the faces while no caption shows
    this.buttons.play.onclick = () => (this.playing ? this.pause() : this.play());
    this.buttons.interrupt.onclick = () => this.interrupt();
    this.buttons.replay.onclick = () => this.replay();
    this.buttons.save.onclick = () => this.#download();
    this.buttons.captions.onclick = () => {
      this.captions.hidden = !this.captions.hidden;
      this.buttons.captions.setAttribute('aria-pressed', String(!this.captions.hidden));
    };
    this.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.stop(); });
    this.faces = new Map();
    this.sounds = new Map();
    this.unpacked = 0; // bytes, once decoded
    this.unpacking = Promise.resolve();
    this.canvases = new Map();
    this.reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
    this.playing = false;
    this.silent = false; // the browser's sound did not start: the file runs on the page's clock, with captions and mouths
    this.loads = 0; // files asked for so far: only the last one is shown, whichever arrives first
    this.presses = 0; // a play() still getting ready gives up when this changes: after stop(), or a live voice
    this.pressed = -1; // which of them is getting ready now, if it is still the last
    this.loading = false; // it takes long enough to say so
    this.opening = []; // the listen() calls that still wait for the browser's sound, each as how it counts: `listening` or `sounding`
    this.counts = null; // the same for the live voice it hears
    this.asked = 0; // listen() calls so far
    this.turn = 0; // the last of them that was heard, or was asked before a stop(): earlier ones come too late
    this.elements = new WeakMap(); // <audio> elements it has heard, and their nodes: a browser gives each only one
    this.offset = 0;
    this.base = '';
    this.ready = Promise.resolve();
  }

  /** Reduced motion: the system setting, or the `reduced` attribute. Read on every frame, so a change applies at once. */
  get reduced() { return this.hasAttribute('reduced') || this.reducedQuery.matches; }

  connectedCallback() { this.#loop(); }
  disconnectedCallback() { cancelAnimationFrame(this.raf); this.stop(); }

  attributeChangedCallback(_, before, src) {
    if (!src || src === before) return;
    const turn = ++this.loads;
    this.stage.className = 'stage waiting';
    this.ready = (async () => {
      const url = new URL(src, document.baseURI), res = await fetch(url);
      if (!res.ok) throw new Error(`${src}: HTTP ${res.status}`);
      await this.#load(await res.text(), url.href, turn);
    })();
    this.ready.catch(() => {
      if (turn !== this.loads) return;
      this.stage.className = 'stage';
      this.note.textContent = 'This conversation didn’t load.';
    });
  }

  /**
   * Loads a performance file. `base` is what its audio and face paths are relative to. Nothing can be played until its
   * faces are here too. If another file is asked for meanwhile, this one is dropped.
   */
  load(text, base = this.base) { return this.#load(text, base, ++this.loads); }

  async #load(text, base, turn) {
    if (turn !== this.loads) return;
    this.stop();
    this.script = null;
    this.buttons.play.disabled = true;
    this.base = base;
    const script = Performance.parse(text);
    this.sounds = new Map(); // the same name can mean another sound in another file
    this.unpacked = 0;
    this.heard = new Set(); // utterances whose shapes were worked out from their sound
    const cast = script.header.cast ?? {};
    if (Object.keys(cast).length > LIMITS.faces) throw new Error('it has too many faces');
    const missing = Object.entries(cast).filter(([id, c]) => c.face && !this.faces.get(id)?.face);
    const data = await Promise.all(missing.map(async ([, c]) => {
      return JSON.parse(new TextDecoder().decode(await this.#fetch(c.face, LIMITS.face)));
    }));
    if (turn !== this.loads) return;
    let size = 0;
    for (const d of data) if ((size += pictureSize(d)) > LIMITS.pictures) throw new Error('its faces have too many pictures');
    for (const [id, c] of Object.entries(cast)) if (!c.face && !this.faces.get(id)?.face) this.faces.set(id, { name: c.name ?? id });
    missing.forEach(([id, c], i) => this.addFace(id, data[i], c.name)); // in cast order, whichever file came first
    this.stage.hidden = [...this.faces.values()].every((f) => !f.face);
    for (const [id, c] of Object.entries(cast)) this.faces.get(id).person = c.kind === 'person';
    await Promise.all([...this.faces.values()].map((f) => f.face?.ready));
    if (turn !== this.loads) return;
    if (this.hearing) { // a live voice began while this was loading: it goes on, and the file is ready for the next play()
      this.script = script;
      this.live.header = { ...script.header, durationMs: undefined };
    } else this.#begin(script);
    this.#buttons();
  }

  /**
   * Fetches something a file names: only from where it may, with no cookies, never sent on to somewhere else, and only
   * up to `most` bytes.
   */
  async #fetch(ref, most) {
    const url = soundAddress(ref, this.base || document.baseURI, (this.getAttribute('allow') ?? '').split(/\s+/));
    if (!url || /^data:/i.test(url)) throw new Error('it names an address that is not allowed'); // only sound may be held inside the file
    const res = await fetch(url, { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(LIMITS.wait) });
    if (!res.ok) throw new Error(`${ref}: HTTP ${res.status}`);
    const parts = [];
    let size = 0;
    for (const reader = res.body.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > most) { reader.cancel().catch(() => {}); throw new Error('it names a file that is too big'); }
      parts.push(value);
    }
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const p of parts) { bytes.set(p, at); at += p.length; }
    return bytes.buffer;
  }

  addFace(id, data, name = id) {
    const face = new Face(data, id), state = el('small'), figure = el('figure', {}, face.element, el('figcaption', {}, el('span', { textContent: name })));
    figure.querySelector('figcaption').append(state);
    this.stage.append(figure);
    this.faces.set(id, { face, figure, state, name });
    return face;
  }

  /**
   * An agent's face as a square canvas that stays up to date, for a WebGL texture. It fires `paint` when it changes, so
   * upload it then and not on every frame. It keeps working while this element is hidden, but not once it is removed.
   */
  canvas(agent, { size = 512, move = false } = {}) {
    if (!this.faces.get(agent)?.face) throw new Error(`no agent "${agent}" here`);
    const canvas = el('canvas', { width: size, height: size });
    this.canvases.set(canvas, { agent, move });
    return canvas;
  }

  /** What is shown is always `live`: the script as far as it has really played, plus what happened to it. */
  #begin(script) {
    this.script = script;
    this.live = new Performance({ ...script.header, durationMs: undefined });
    this.tracks = new Tracks(this.live);
    this.next = 0;
    this.offset = 0;
    this.finished = false;
    this.after = null;
    this.captionKey = null;
    this.log.replaceChildren();
    this.said = new Set();
  }

  #add(frame) {
    try { if (!this.live.add(frame)) return; } catch { return; } // a live player skips a broken message and carries on
    this.dispatchEvent(new CustomEvent('frame', { detail: frame }));
  }

  /** Milliseconds on the performance's clock: what is being heard now, not what was last scheduled. */
  get time() {
    if (!this.playing) return this.offset;
    if (this.silent) return this.offset + performance.now() - this.startedAt;
    // The audio clock moves in steps of several ms, and the browser's guess at the speakers' delay jumps about. Follow
    // both smoothly on the page's own clock and never run backwards, or mouths come out short.
    const c = this.context, late = outputDelay(c) * 1000;
    this.late = this.late === undefined ? late : this.late + (late - this.late) * 0.01;
    const page = performance.now(), ahead = this.offset + (c.currentTime - this.startedAt) * 1000 - this.late - page;
    this.ahead = Math.abs(ahead - this.ahead) < 60 ? this.ahead + (ahead - this.ahead) * 0.02 : ahead;
    this.latest = Math.max(this.latest, this.offset, page + this.ahead);
    return this.latest;
  }

  /** The moment to draw: `time`, and for a second after a cut a little more, so the reaction plays on. */
  get now() { return this.after ? this.time + Math.min(1000, performance.now() - this.after) : this.time; }

  #open() {
    this.context ??= new AudioContext({ latencyHint: 'interactive' });
    return this.context.resume();
  }

  /** Whether the browser's sound is running. Now and then a browser never answers: then this gives up after `wait` ms. */
  #started(wait) {
    this.starting = this.#open().then(() => true, () => false);
    return Promise.race([this.starting, new Promise((r) => { setTimeout(r, wait, false); })]);
  }

  /** Lets go of a sound that did not start, so the next press begins afresh, unless a live voice needs it. */
  #drop() {
    if (this.hearing || this.opening.length) return;
    this.context?.close().catch(() => {});
    this.context = null;
  }

  async #sound(u) {
    if (!u.audio) return null;
    const key = `${u.sha256 ?? ''} ${u.audio}`;
    if (!this.sounds.has(key)) {
      if (this.sounds.size >= LIMITS.sounds) throw new Error('it has too many sounds');
      const { sounds } = this;
      sounds.set(key, (async () => {
        const inside = /^data:/i.test(u.audio) && soundAddress(u.audio);
        if (inside && u.audio.length > LIMITS.sound * 1.4) throw new Error('it holds a sound that is too big');
        const bytes = inside ? toBytes(u.audio) : await this.#fetch(u.audio, LIMITS.sound);
        if (u.sha256 && globalThis.crypto?.subtle) { // browsers offer it on https pages and localhost only
          const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
          if (sum !== u.sha256.toLowerCase()) throw new Error('a sound is not the one the file names');
        }
        // A tiny file can unpack to hours of silence. One at a time, so a file full of them is stopped after the first.
        const mine = this.unpacking.then(async () => {
          if (this.sounds !== sounds) throw new Error('another file was loaded');
          if (this.unpacked > LIMITS.unpacked) throw new Error('it has too much sound');
          const buffer = await this.context.decodeAudioData(bytes.slice(0));
          this.unpacked += unpackedSize(buffer);
          if (this.unpacked > LIMITS.unpacked) throw new Error('it has too much sound');
          return { bytes, buffer };
        });
        this.unpacking = mine.catch(() => {});
        return mine;
      })());
    }
    return this.sounds.get(key);
  }

  /**
   * Starts, or carries on after a pause. Only call it from a tap or a key: browsers keep sound off until then.
   * If the sound does not start, the captions and the mouths run without it, and the next play() tries the sound again.
   * While it gets ready, another play() changes nothing, so nobody makes the wait longer by pressing again.
   */
  async play() {
    if (this.playing || !this.script) return;
    if (this.pressed === this.presses) { this.#open().catch(() => {}); return; } // it may be the first real tap, which some browsers wait for
    const press = this.pressed = ++this.presses, wanted = () => press === this.presses;
    const slow = setTimeout(() => { if (wanted()) { this.loading = true; this.#buttons(); } }, SLOW);
    try { await this.#play(wanted); } finally {
      clearTimeout(slow);
      if (wanted()) {
        this.pressed = -1;
        if (this.loading) { this.loading = false; this.#buttons(); } // nothing began
      }
    }
  }

  /** What was still getting ready comes too late. */
  #giveUp() {
    this.presses++;
    this.loading = false;
  }

  async #play(wanted) {
    sounding(this);
    if (this.finished) this.#begin(this.script);
    const again = this.silent;
    if (again && this.context?.state !== 'running') this.#drop();
    this.silent = false;
    const silent = !(await this.#started(again ? 1000 : 3000));
    if (silent) {
      if (!wanted()) return;
      if (!this.hearing && !this.opening.length) quiet(this);
      if (navigator.userActivation?.hasBeenActive === false) { // nobody has touched the page yet, so the browser keeps the sound off: nothing begins by itself
        this.#drop();
        this.note.textContent = NOT_STARTED;
        return;
      }
    } else this.#soundNote();
    const { list, buffers, missing } = await this.#lines(silent);
    if (!wanted()) return;
    if (missing) this.note.textContent = 'Some of the sound didn’t play.'; // the mouths and captions still run
    await this.#hear(list, buffers, wanted);
    if (this.playing || !wanted()) return; // stopped, or pressed twice, while it was loading
    if (silent) {
      this.silent = true;
      this.note.textContent = NO_SOUND;
      this.startedAt = performance.now();
      this.playing = true;
      this.loading = false;
      this.#buttons();
      this.#late(wanted);
      return;
    }
    this.#aloud(list, buffers);
  }

  /** The lines that have sound, and their sounds. Without sound, only lines with no mouth shapes of their own need theirs. */
  async #lines(silent = false) {
    // One sound can be used many times, and each use costs as much as another sound: count uses, not names.
    const lines = [...this.script.utterances.values()].filter((u) => u.audio && !(silent && u.cues.length)), list = lines.slice(0, LIMITS.sounds);
    let used = 0, missing = lines.length > list.length;
    const buffers = (await Promise.all(list.map((u) => this.#sound(u).catch(() => null)))).map((s) => {
      used += s ? unpackedSize(s.buffer) : 0;
      if (s && used <= LIMITS.unpacked) return s;
      missing = true;
      return null;
    });
    return { list, buffers, missing };
  }

  /** The note about sound that did not start goes, once that is no longer so. */
  #soundNote() {
    if ([NO_SOUND, NOT_STARTED].includes(this.note.textContent)) this.note.textContent = '';
  }

  /** Plays the lines from `offset` on. */
  #aloud(list, buffers) {
    this.note.textContent ||= silentHint();
    const c = this.context, t0 = c.currentTime + 0.06;
    this.out = new GainNode(c);
    this.out.connect(c.destination);
    this.sources = [];
    list.forEach((u, i) => {
      const end = u.end?.at ?? Infinity, sound = buffers[i]?.buffer;
      if (!sound || end <= this.offset) return;
      const s = new AudioBufferSourceNode(c, { buffer: sound }), into = Math.max(0, this.offset - u.start) / 1000;
      s.connect(this.out);
      s.start(t0 + Math.max(0, u.start - this.offset) / 1000, into);
      if (end < Infinity) s.stop(t0 + (end - this.offset) / 1000);
      this.sources.push(s);
    });
    this.startedAt = t0;
    this.latest = this.offset;
    this.ahead = NaN;
    this.silent = false;
    this.playing = true;
    this.loading = false;
    this.#buttons();
  }

  /** The browser was only slow: once its sound runs, and the lines are here, the file goes on with sound from where it is. */
  async #late(wanted) {
    if (!(await this.starting)) return;
    const { list, buffers, missing } = await this.#lines();
    if (!wanted() || !this.playing || !this.silent) return; // paused: the next play() has the sound
    sounding(this);
    this.#soundNote();
    if (missing) this.note.textContent = 'Some of the sound didn’t play.';
    this.offset = this.time;
    this.#aloud(list, buffers);
  }

  /** Sound with no mouth shapes of its own: works them out, and puts them in the file as ordinary cues. */
  async #hear(list, buffers, wanted) {
    const { script } = this, found = new Map();
    for (const [i, u] of list.entries()) {
      const sound = buffers[i]?.buffer;
      if (!sound || u.cues.length || this.heard.has(u.id)) continue;
      buffers[i].cues ??= await cuesFromSound(sound.getChannelData(0), sound.sampleRate, MODEL, wanted); // once, however often it is used
      if (!wanted()) return;
      found.set(u.id, buffers[i].cues);
    }
    if (!found.size) return;
    let started = false; // was one of them already taken?
    script.frames = script.frames.flatMap((f, i) => {
      const utterance = f.type === 'voice.start' && f.data.utterance, cues = utterance && found.get(utterance); // a frame of an unknown type may have no data
      if (!cues) return [f];
      started ||= i < this.next;
      this.heard.add(utterance);
      return [f, { at: f.at, type: 'voice.cues', agent: f.agent, data: { utterance, cues } }];
    });
    if (!started) return;
    const { offset } = this; // take the start again, with its cues: once, however many there are
    this.#begin(script);
    this.offset = offset;
    this.#take(offset);
  }

  #silence(fadeMs = 0) {
    const { out, sources = [], context: c } = this;
    if (!out) return;
    out.gain.setValueAtTime(1, c.currentTime);
    out.gain.linearRampToValueAtTime(0, c.currentTime + fadeMs / 1000);
    for (const s of sources) { try { s.stop(c.currentTime + fadeMs / 1000 + 0.01); } catch { /* it had already ended */ } }
    this.out = null;
  }

  /** Pauses the file. A live voice belongs to the page and goes on, so this leaves it alone: stop() or its `end()` ends it. */
  pause() {
    if (!this.playing || this.hearing) return;
    this.offset = this.time;
    this.playing = false;
    this.#silence(15);
    this.#buttons();
  }

  /** The person cuts in. Every mouth shuts within CLOSE_MS and the file keeps how much was heard. */
  interrupt() {
    const at = this.time, talking = [...this.faces].filter(([, f]) => !f.person).map(([id]) => [id, this.live.speech(id, at)]).filter(([, s]) => s && !s.ended);
    if (!talking.length) return null;
    this.#silence(40);
    this.hearing?.stop(40);
    this.hearing = null;
    this.offset = at;
    this.playing = false;
    this.finished = true;
    let heard = 0;
    for (const [agent, s] of talking) {
      heard = Math.round(s.position);
      this.#add({ at, type: 'voice.input', agent, data: { speaking: true } });
      this.#add({ at, type: 'voice.end', agent, data: { utterance: s.utterance.id, reason: 'interrupted', heard } });
    }
    this.after = performance.now();
    const names = talking.map(([id]) => this.faces.get(id).name).join(' and ');
    const seconds = (heard / 1000).toFixed(1);
    this.note.textContent = `${names} stopped to listen${this.silent ? ` after ${seconds} seconds` : `. You heard ${seconds} seconds`}.`;
    this.#buttons();
    return { agents: talking.map(([id]) => id), heard, within: CLOSE_MS };
  }

  /** Back to the start, silent. */
  stop() {
    this.#giveUp();
    this.turn = this.asked;
    this.#silence(15);
    this.hearing?.stop(15);
    this.hearing = null;
    this.playing = false;
    this.after = null;
    if (this.script) this.#begin(this.script);
    this.note.textContent = '';
    this.#buttons();
  }

  /** Shows the session that just happened again, from its own file. */
  async replay() {
    const text = await this.save();
    this.recorded = text;
    await this.load(text);
    this.note.textContent = 'Playing the saved session.';
    return this.play();
  }

  /** Draws any moment of the file while paused. A live voice has no other moments. */
  seek(ms) {
    if (!this.script || this.hearing) return;
    const was = this.playing;
    if (was) this.pause();
    this.#begin(this.script);
    this.offset = ms;
    this.#take(ms);
    this.draw();
    if (was) this.play();
  }

  /** Tells the page what this player does now. One voice that may be a microphone outweighs the rest. */
  #count() {
    const voices = this.hearing ? [...this.opening, this.counts] : this.opening;
    if (voices.includes(listening)) { listening(this); return; }
    quiet(this, true);
    if (voices.length || (this.playing && !this.silent)) sounding(this);
  }

  #node(voice) {
    const c = this.context;
    if (voice instanceof MediaStream) return new MediaStreamAudioSourceNode(c, { mediaStream: voice });
    if (!(voice instanceof HTMLMediaElement)) return voice;
    let node = this.elements.get(voice);
    if (node?.context !== c) {
      try { node = new MediaElementAudioSourceNode(c, { mediaElement: voice }); } catch (cause) { throw new Error('this <audio> element is already used by other sound code, and a browser allows only one', { cause }); }
      this.elements.set(voice, node);
    }
    return node;
  }

  /** The live voice has been heard to its end, as far as this player goes. The page's own stream or <audio> stays as it is. */
  #endLive() {
    if (!this.hearing) return;
    const { agent, utterance } = this.hearing.voice;
    this.#add({ at: this.time, type: 'voice.end', agent, data: { utterance, reason: 'completed' } });
    this.hearing.stop();
    this.hearing = null;
  }

  /** The file gives way to a live voice: its sound stops, and whoever was talking in it is cut off, playing or paused. */
  #endFile() {
    this.#giveUp();
    this.#silence(40);
    const at = this.time;
    for (const { id, agent, end } of [...this.live.utterances.values()]) {
      if (!end) this.#add({ at, type: 'voice.end', agent, data: { utterance: id, reason: 'interrupted', heard: Math.round(this.live.speech(agent, at).position) } });
    }
  }

  /**
   * Gives an agent a live voice: a MediaStream, an <audio> element or a Web Audio node. No timings needed. A player hears
   * one at a time, so this ends the one before, or the file it plays, but only once the new one is ready. If it fails, what
   * came before goes on.
   * Rejects with an AbortError if stop() or a later voice came first.
   */
  async listen(agent, voice, { text, ...options } = {}) {
    const turn = ++this.asked, counts = voice instanceof HTMLMediaElement ? sounding : listening; // anything but an <audio> may be a microphone
    const utterance = `live-${crypto.randomUUID()}`, stream = voice instanceof MediaStream ? voice : voice?.mediaStream;
    let hearing;
    if (stream) listening(this, stream);
    this.opening.push(counts);
    this.#count();
    try {
      await this.#open();
      if (turn <= this.turn) throw new DOMException('stop() or a later voice came first', 'AbortError');
      hearing = new LiveCues(this.context, this.#node(voice), MODEL, (cue) => this.#add({ at: Math.max(this.live.frames.at(-1)?.at ?? 0, this.time), type: 'voice.cues', agent, data: { utterance, cues: [cue] } }), options);
    } finally {
      this.opening.splice(this.opening.indexOf(counts), 1);
      if (!hearing) this.#count(); // whatever else it hears or plays goes on
    }
    const c = this.context;
    const unknown = this.counts === listening && this.hearing && !this.hearing.voice.stream; // a Web Audio node may still carry a microphone, and does not say
    this.turn = turn;
    if (!this.script) { this.#begin(new Performance({ type: 'performance', format: FORMAT })); }
    this.#endLive();
    this.#endFile();
    this.offset = this.time;
    this.silent = false;
    this.startedAt = c.currentTime;
    this.latest = this.offset;
    this.ahead = NaN;
    this.playing = true;
    if (!unknown) this.counts = counts;
    this.hearing = Object.assign(hearing, { voice: { agent, utterance, stream } });
    this.#count();
    hearing.start();
    // The sound is late on purpose, so the utterance starts that much later on the clock the listener hears.
    const at = this.time;
    this.#add({ at, type: 'voice.start', agent, data: { utterance, ...(text && { text }) } });
    this.#add({ at, type: 'voice.clock', agent, data: { utterance, position: 0, playing: false } });
    hearing.began = { at: at + hearing.delayMs + outputDelay(c) * 1000, agent, utterance };
    this.#buttons();
    return {
      utterance,
      end: () => {
        if (this.hearing !== hearing) return; // it has ended already
        this.#endLive();
        this.offset = this.time;
        this.playing = false;
        this.finished = true;
        this.#buttons();
      },
    };
  }

  /** The session as a performance file, with its sound inside, so it plays again with no network: as much of it as a file may hold. */
  async save({ audio = true } = {}) {
    const p = Performance.parse(this.live.toString());
    p.header = { ...p.header, durationMs: Math.ceil(Math.max(this.time, p.frames.at(-1)?.at ?? 0)) };
    if (audio) {
      let room = LIMITS.characters - p.toString().length;
      for (const f of p.frames) {
        if (f.type !== 'voice.start' || !f.data.audio || f.data.audio.startsWith('data:')) continue;
        const sound = await this.#sound(f.data).catch(() => null);
        const size = sound ? Math.ceil(sound.bytes.byteLength / 3) * 4 + 30 : 0;
        if (!sound || size > room) continue; // missing now, or no room for it: named in the file for whoever has it
        room -= size;
        const b = new Uint8Array(sound.bytes);
        let s = '';
        for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
        f.data = { ...f.data, audio: `data:audio/flac;base64,${btoa(s)}` };
      }
    }
    return p.toString();
  }

  async #download() {
    const url = URL.createObjectURL(new Blob([await this.save()], { type: 'application/x-ndjson' }));
    el('a', { href: url, download: 'session.ndjson' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.note.textContent = 'Session saved.';
  }

  /** Moves script frames that are due into the live session. */
  #take(t) {
    const f = this.script.frames;
    while (this.next < f.length && f[this.next].at <= t) this.#add(f[this.next++]);
  }

  #buttons() {
    if (!this.playing && !this.loading && !this.hearing && !this.opening.length) quiet(this);
    const { play, interrupt, replay, save } = this.buttons;
    play.textContent = this.loading ? 'Loading' : this.playing ? 'Pause' : this.finished ? 'Play again' : this.offset > 0 ? 'Resume' : 'Play';
    play.disabled = !this.script || Boolean(this.hearing); // a live voice cannot be paused here
    play.setAttribute('aria-disabled', String(this.loading)); // not `disabled`, which would take the keyboard's place on the page away
    interrupt.disabled = !this.playing;
    replay.disabled = save.disabled = this.playing || !(this.finished || this.offset > 0);
    this.dispatchEvent(new Event('change'));
  }

  #loop() {
    this.raf = requestAnimationFrame(() => this.#loop());
    if (!this.live) return;
    if (this.playing && !this.hearing) {
      this.#take(this.time);
      if (this.time >= this.script.duration + 200) {
        for (const id of this.faces.keys()) { // a file may stop without ending its last utterance
          const s = this.live.speech(id, this.time);
          if (s && !s.ended) this.#add({ at: this.script.duration, type: 'voice.end', agent: id, data: { utterance: s.utterance.id, reason: 'completed' } });
        }
        this.offset = this.script.duration;
        this.playing = false;
        this.finished = true;
        this.after = performance.now(); // a saved session that ends in an interruption still shows the reaction
        this.#soundNote(); // it names buttons that are gone now
        this.#buttons();
        this.dispatchEvent(new Event('ended'));
      }
    } else if (this.hearing) {
      this.hearing.poll();
      const b = this.hearing.began;
      if (b && this.time >= b.at) { this.#add({ at: this.time, type: 'voice.clock', agent: b.agent, data: { utterance: b.utterance, position: this.time - b.at, playing: true } }); this.hearing.began = null; }
    }
    this.draw();
  }

  /** Draws every face and the caption for now. A pure function of the live session and the time. */
  draw() {
    const began = performance.now(), { reduced } = this;
    const t = this.now;
    let speaker = null;
    for (const [id, f] of this.faces) {
      const s = this.live.at(id, t);
      if (f.face) {
        f.shown = f.face.draw(s, this.tracks, t, { reduced });
        f.figure.classList.toggle('talking', s.talking);
        const word = s.talking ? 'talking' : s.userSpeaking || s.state === 'listening' ? 'listening' : '';
        if (f.state.textContent !== word) f.state.textContent = word;
      }
      if (s.utterance && (!speaker || s.utterance.start >= speaker.s.utterance.start)) speaker = { id, f, s };
      if (s.ended && !this.said.has(s.utterance.id)) {
        this.said.add(s.utterance.id);
        const c = this.live.caption(id, t);
        this.log.append(el('p', { textContent: `${f.name}: ${c.words.map((w) => w.word).join(' ')}${c.cut ? ' (interrupted)' : ''}` }));
      }
    }
    this.#caption(speaker, t);
    for (const [canvas, { agent, move }] of this.canvases) if (this.faces.get(agent).face.paint(canvas, { move })) canvas.dispatchEvent(new Event('paint'));
    this.costMs = performance.now() - began;
  }

  #caption(speaker, t) {
    const c = speaker && this.live.caption(speaker.id, t), key = speaker ? `${speaker.s.utterance.id} ${c.now} ${c.words.length} ${c.cut}` : '';
    if (key === this.captionKey) return;
    this.captionKey = key;
    if (!speaker) { this.captions.replaceChildren(); return; }
    // Two short lines at most. A page stays until its last word is said.
    const { words: all } = speaker.s.utterance, said = c.cut ? cutShort(c.words, speaker.s.ended.heard) : c.words;
    const pages = captionPages(c.cut && all.length >= said.length ? all : c.words, Number(this.getAttribute('caption-length')) || undefined) // a cut moves no break
      .map((p) => p.filter(([, i]) => i < said.length).map(([, i]) => [said[i], i])).filter((p, i) => p.length || !i);
    const at = c.now < 0 ? (speaker.s.ended ? pages.length - 1 : 0) : pages.findIndex((p) => p.some(([, i]) => i === c.now));
    const parts = pages[Math.max(0, at)].flatMap(([w, i]) => [el(i === c.now ? 'mark' : 'span', { textContent: w.word, className: c.now >= 0 && i > c.now ? 'later' : '' }), /^\p{L}{1,2}$/u.test(w.word) ? '\u00a0' : ' ']); // "a" stays with its noun
    this.captions.replaceChildren(el('b', { textContent: `${speaker.f.name}: ` }), ...parts);
  }
}

customElements.define('as-talk', AsTalk);

return { AsTalk };
})();
