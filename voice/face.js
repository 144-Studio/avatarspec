// Draws one talking 2D face from a face file (tools/voice/build-faces.mjs). Draft. No dependencies.
//
// Every shape is a finished SVG shown through <img>, so package art never runs script and needs no inline styles. All
// shapes are decoded before the first word; a change of mouth is one image shown and one hidden.

import { drawnTrack, setFor, viseme, SETS } from './mouth.js';
import { CLOSE_MS, LIMITS } from './performance.js';
import { place } from './turn.js';

/** Blinks at uneven 2 to 6 second gaps, the same every time for one agent. */
export function blinksAt(seed, t, ms = 130) {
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
export function drawing(face, shape, weight) {
  const count = [face.mouths[shape]].flat().length;
  if (count > 1) return `${shape}.${Math.min(weight < 0.4 ? 0 : weight < 0.75 ? 1 : 2, count - 1)}`;
  return weight < 0.4 && SMALLER[shape] ? drawing(face, SMALLER[shape], weight) : shape;
}

/** The mouth track of one utterance for one face, worked out again only when something was added. */
export class Tracks {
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
export function pictureSize(data) {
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

export class Face {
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
export const shapeOf = (data, name) => { const set = playedSet(data); return set && SETS[set][viseme(name)]; };
