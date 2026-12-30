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

import { Performance, FORMAT, CLOSE_MS, LIMITS, soundAddress } from './performance.js';
import { Face, Tracks, pictureSize } from './face.js';
import { LiveCues, captionPages, cuesFromSound, cutShort } from './live.js';
import { MODEL } from './listener-model.js';
import { listening, outputDelay, quiet, silentHint, sounding } from './sound.js';

const NO_SOUND = 'Playing without sound. To try the sound, press Pause, then Resume.', NOT_STARTED = 'The sound didn’t start. Press Play to try again.';
const SLOW = 500; // ms a start may take before the button says "Loading"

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

export class AsTalk extends HTMLElement {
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
