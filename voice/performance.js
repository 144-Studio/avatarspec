// The performance file and what it means (PERFORMANCE.md, VOICE.md). Draft. Pure: no DOM, no clock, no dependencies.
//
// NDJSON: a header line, then frames { at, type, agent, data } in time order. `at` is milliseconds on the performance's
// own clock. Performance.at(ms) is a pure function of the file and a time, so live, replay, seeking and tests all agree.

import { cueAt, viseme } from './mouth.js';

export const FORMAT = 'avatarspec-performance/0.1-draft';
export const VOICE_TYPES = ['voice.start', 'voice.cues', 'voice.clock', 'voice.end', 'voice.input'];
export const END_REASONS = ['completed', 'interrupted', 'error'];
/** After an interruption every mouth is shut within this long. Faces may take this long to ease shut, never longer. */
export const CLOSE_MS = 150;
/**
 * Past the first three a file is refused, so a hostile one can't hang the page (PERFORMANCE.md §5). The rest are for what a
 * file names: bytes in one sound or face, how many of each, bytes of sound once unpacked, and milliseconds to wait.
 */
export const LIMITS = { characters: 64 * 2 ** 20, frames: 100_000, cues: 100_000, sound: 16 * 2 ** 20, face: 4 * 2 ** 20, sounds: 500, faces: 64, drawings: 100, pictures: 32 * 2 ** 20, unpacked: 512 * 2 ** 20, wait: 30_000 };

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
export function soundAddress(audio, file, allow = []) {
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

export class Performance {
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
