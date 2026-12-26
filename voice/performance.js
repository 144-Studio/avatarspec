// The performance file and what it means. Draft. Pure: no DOM, no clock, no dependencies.
//
// NDJSON: a header line, then frames { at, type, agent, data } in time order. `at` is milliseconds on the performance's
// own clock. Performance.at(ms) is a pure function of the file and a time, so live, replay, seeking and tests all agree.

import { cueAt, viseme } from './mouth.js';

export const FORMAT = 'avatarspec-performance/0.1-draft';
export const VOICE_TYPES = ['voice.start', 'voice.cues', 'voice.clock', 'voice.end', 'voice.input'];
export const END_REASONS = ['completed', 'interrupted', 'error'];
/** After an interruption every mouth is shut within this long. Faces may take this long to ease shut, never longer. */
export const CLOSE_MS = 150;

const isNum = (n) => Number.isFinite(n) && n >= 0;
const need = (ok, message) => { if (!ok) throw new Error(`performance: ${message}`); };

function checkFrame(f) {
  need(f && typeof f === 'object' && isNum(f.at) && typeof f.type === 'string', 'a frame needs `at` and `type`');
  if (!f.type.startsWith('voice.')) return;
  if (!VOICE_TYPES.includes(f.type)) return; // unknown types are ignored, not refused
  const d = f.data;
  need(typeof f.agent === 'string' && d && typeof d === 'object', `${f.type} needs an agent and data`);
  if (f.type !== 'voice.input') need(typeof d.utterance === 'string', `${f.type} needs an utterance`);
  if (f.type === 'voice.cues') {
    need(Array.isArray(d.cues), 'voice.cues needs cues');
    for (const c of d.cues) need(isNum(c.t) && (c.d == null || isNum(c.d)), 'a cue needs t (and d) in milliseconds');
  }
  if (f.type === 'voice.clock') need(isNum(d.position) && typeof d.playing === 'boolean', 'voice.clock needs position and playing');
  if (f.type === 'voice.end') need(END_REASONS.includes(d.reason) && (d.heard == null || isNum(d.heard)), 'voice.end needs a reason');
  if (f.type === 'voice.input') need(typeof d.speaking === 'boolean', 'voice.input needs speaking');
}

export class Performance {
  constructor(header) {
    need(header?.type === 'performance' && header.format === FORMAT, 'not a performance file');
    this.header = header;
    this.frames = [];
    this.utterances = new Map();
    this.agents = new Map();
    this.changed = 0; // grows with every frame, so a face can cache what it derives
  }

  static parse(text) {
    const lines = text.split('\n').filter((l) => l.trim());
    need(lines.length > 0, 'the file is empty');
    const p = new Performance(JSON.parse(lines[0]));
    for (const l of lines.slice(1)) p.add(JSON.parse(l));
    return p;
  }

  toString() { return [this.header, ...this.frames].map((x) => JSON.stringify(x)).join('\n') + '\n'; }

  /** Adds one frame. Frames are in time order. Cues for an ended utterance are dropped. */
  add(frame) {
    checkFrame(frame);
    need(!this.frames.length || frame.at >= this.frames[this.frames.length - 1].at, 'frames must be in time order');
    const { at, type, agent, data } = frame;
    const who = agent && (this.agents.get(agent) ?? this.agents.set(agent, { states: [], inputs: [], utterances: [] }).get(agent));
    if (type === 'state.changed') who.states.push({ at, ...data });
    else if (type === 'voice.input') who.inputs.push({ at, ...data });
    else if (type === 'voice.start') {
      need(!this.utterances.has(data.utterance), `utterance ${data.utterance} was already used`);
      const u = { id: data.utterance, agent, start: at, audio: data.audio ?? null, text: data.text ?? null, cues: [], words: [], clock: [{ at, position: 0, playing: true }], end: null };
      this.utterances.set(u.id, u);
      who.utterances.push(u);
    } else if (VOICE_TYPES.includes(type)) {
      const u = this.utterances.get(data.utterance);
      if (!u || u.end) return false;
      if (type === 'voice.clock') u.clock.push({ at, position: data.position, playing: data.playing });
      else if (type === 'voice.end') u.end = { at, reason: data.reason, heard: data.heard ?? this.#position(u, at) };
      else {
        for (const c of data.cues) {
          if (c.viseme != null) u.cues.push({ ...c, viseme: viseme(c.viseme) });
          if (c.word != null) u.words.push(c);
        }
        u.cues.sort((a, b) => a.t - b.t);
        u.words.sort((a, b) => a.t - b.t);
      }
    }
    this.frames.push(frame);
    this.changed++;
    return true;
  }

  get duration() { return this.header.durationMs ?? this.frames[this.frames.length - 1]?.at ?? 0; }

  #position(u, at) {
    let anchor = u.clock[0];
    for (const c of u.clock) if (c.at <= at) anchor = c;
    return anchor.position + (anchor.playing ? at - anchor.at : 0);
  }

  /** The utterance an agent is in at `at`: { utterance, position, ended }, or null. */
  speech(agent, at) {
    const list = this.agents.get(agent)?.utterances ?? [];
    for (let i = list.length - 1; i >= 0; i--) {
      const u = list[i];
      if (u.start > at) continue;
      if (u.end && at >= u.end.at) return { utterance: u, position: u.end.heard, ended: u.end };
      return { utterance: u, position: this.#position(u, at), ended: null };
    }
    return null;
  }

  /** Everything a body needs for one agent at one time. The mouth is `sil` whenever no utterance is playing. */
  at(agent, at) {
    const who = this.agents.get(agent), s = this.speech(agent, at);
    const last = (list) => { let r = null; for (const x of list ?? []) { if (x.at > at) break; r = x; } return r; };
    const cue = s && !s.ended ? cueAt(s.utterance.cues, s.position) : null;
    const input = last(who?.inputs);
    return {
      state: last(who?.states)?.state ?? 'idle',
      viseme: cue?.viseme ?? 'sil',
      weight: cue && cue.viseme !== 'sil' ? cue.weight ?? 1 : 0,
      talking: !!s && !s.ended,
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
    const cut = s.ended?.reason === 'interrupted', { words, text } = s.utterance;
    if (!words.length) return { words: text ? [{ t: 0, word: text }] : [], now: s.ended ? -1 : 0, cut };
    const said = cut ? words.filter((w) => w.t < s.ended.heard) : words;
    let now = -1;
    if (!s.ended) said.forEach((w, i) => { if (w.t <= s.position) now = i; });
    return { words: said, now, cut };
  }
}
