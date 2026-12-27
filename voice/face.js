// Draws one talking 2D face from a face file (tools/voice/build-faces.mjs). Draft. No dependencies.
//
// Every shape is a finished SVG shown through <img>, so package art never runs script and needs no inline styles. All
// shapes are decoded before the first word; a change of mouth is one image shown and one hidden.

import { drawnTrack, viseme, SETS } from './mouth.js';
import { CLOSE_MS, LIMITS } from './performance.js';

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
/** Which drawing a face shows for a shape at a loudness: loud words open wider than quiet ones. */
export function drawing(face, shape, weight) {
  const m = face.mouths[shape];
  if (Array.isArray(m)) return `${shape}.${weight < 0.4 ? 0 : weight < 0.75 ? 1 : 2}`;
  return weight < 0.4 && SMALLER[shape] ? SMALLER[shape] : shape;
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

/**
 * How many characters of picture a face file turns into, worked out before any is made: each mouth is drawn on a copy of
 * the whole face, and again for a blink. Throws if it is not a face file or has too many drawings.
 */
export function pictureSize(data) {
  const text = (...list) => list.every((x) => typeof x === 'string');
  if (data?.format !== 'avatarspec-face/0.1-draft' || !SETS[data.set] || !data.mouths) throw new Error('not a face file');
  const { pre, post, rest, listening = rest, lid } = data, parts = Object.values(data.mouths).flat();
  if (!text(pre, post, rest, listening ?? rest, lid ?? '', ...parts)) throw new Error('not a face file');
  if (parts.length * (lid ? 2 : 1) + 2 > LIMITS.drawings) throw new Error('a face has too many drawings');
  let size = rest.length + (listening ?? rest).length;
  for (const part of parts) size += (pre.length + part.length + post.length) * (lid ? 2 : 1);
  if (!lid || size > LIMITS.pictures) return size;
  for (const part of parts) size += ((pre + part + post).split('data-lid').length - 1) * lid.length; // counted in the whole picture, as it is drawn
  return size;
}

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
    this.closed = SETS[data.set].sil;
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

  #show(id) {
    if (id === this.now) return;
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
      const m = s.playing ? tracks.shape(this.data.set, s.utterance, s.position) : { shape: this.closed, weight: 0 }; // a stalled sound shuts the mouth
      id = drawing(this.data, m.shape, m.weight);
      lift = m.shape === this.closed ? 0 : m.weight;
      if (this.data.lid && !reduced && blinksAt(this.seed, at)) id += ' blink';
    } else if (cut && since < CLOSE_MS) id = this.closed; // shut at once, then turn to the person
    else id = cut || s.userSpeaking || s.state === 'listening' ? 'listening' : 'idle';
    if (cut && since < 450) lean = Math.sin(Math.PI * Math.min(1, since / 450)); // a small start: it heard you
    this.#show(id);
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
    const { width: w, height: h } = canvas, pose = move ? this.pose : null, key = `${this.now} ${w} ${h} ${pose ? Object.values(pose) : ''}`;
    if (this.painted.get(canvas) === key) return false;
    this.painted.set(canvas, key);
    const c = canvas.getContext('2d');
    c.clearRect(0, 0, w, h);
    c.save();
    if (pose) { c.translate(w / 2, h / 2 + (pose.y / 100) * h); c.rotate((pose.turn * Math.PI) / 180); c.scale(+pose.size, +pose.size); c.translate(-w / 2, -h / 2); }
    c.drawImage(this.images.get(this.now), 0, 0, w, h);
    c.restore();
    return true;
  }

  remove() { this.element.remove(); }
}

/** The viseme a face is told to draw, for callers without a performance. */
export const shapeOf = (face, name) => SETS[face.set][viseme(name)];
