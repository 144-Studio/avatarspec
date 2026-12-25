// Avatar Spec scene demo: one loader for every body. A package with an L2 body block (SPEC §7.6) and a TexturePacker
// or Aseprite atlas becomes a sprite, drawn into the room's shared canvas (SPEC §8.4: one canvas per surface).
// Anything else, or a sprite that fails a check, becomes a card: an <as-avatar> element showing its L0/L1 state loop.
// The pure parts (classifyBody, checkTexturePacker, normaliseAseprite, spriteFrame) have no DOM and are tested in Node.

import { isSafePath, sniff, sriToHex, sha256Hex } from '../../component/as-avatar.js';
import { facingFor, COMPASS } from './scene-core.js';

const MAX_BYTES = 2 * 1024 * 1024; // the component's per-file cap
// The L2 sprite demo's limits (demo/sprite/sprite.js), so both demos accept and refuse the same atlases.
export const LIMITS = { json: 256 * 1024, image: 2 * 1024 * 1024, side: 2048, frame: 256, frames: 1024, animation: 256, clips: 24, runThreshold: 10 };
const FORMATS = ['texturepacker', 'aseprite'];

/** Card or sprite, from a manifest alone. */
export function classifyBody(manifest) {
  const body = manifest && manifest.body;
  const atlas = body && body.atlas;
  const hasL2 = Array.isArray(manifest?.levels) && manifest.levels.includes('L2');
  if (hasL2 && atlas && FORMATS.includes(atlas.format) && isSafePath(atlas.image) && isSafePath(atlas.data)
    && isObj(body.clips) && Object.keys(body.clips).length <= LIMITS.clips && [1, 2, 4, 8].includes(body.directions ?? 1)
    && (body.runThreshold === undefined || (typeof body.runThreshold === 'number' && body.runThreshold > 0 && body.runThreshold <= LIMITS.runThreshold))) {
    return { kind: 'sprite', body };
  }
  return { kind: 'card', reason: hasL2 ? 'unsupported atlas' : 'no L2 body' };
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const keysAre = (o, required, optional = []) => isObj(o) && required.every((k) => Object.hasOwn(o, k)) && Object.keys(o).every((k) => required.includes(k) || optional.includes(k));
const FRAME_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const IMAGE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/**
 * A TexturePacker atlas, checked by hand: the same members, types and limits as the L2 sprite demo's
 * demo/sprite/atlas.schema.json and its checkAtlas() in demo/sprite/sprite.js, rule for rule, so the two demos agree
 * (to become one shared module when both land). Throws on any failure; returns { frames, anims } with animations as
 * lists of frame indices.
 */
export function checkTexturePacker(atlas, bitmap, imagePath) {
  const fail = (why) => { throw new Error(`atlas refused: ${why}`); };
  if (!keysAre(atlas, ['frames', 'animations', 'meta'])) fail('members');
  const meta = atlas.meta;
  if (!isObj(meta) || !['image', 'size', 'scale'].every((k) => Object.hasOwn(meta, k))) fail('meta');
  if (typeof meta.image !== 'string' || !IMAGE_NAME.test(meta.image) || meta.image !== imagePath.split('/').pop()) fail('meta.image');
  if (!keysAre(meta.size, ['w', 'h']) || meta.size.w !== bitmap.width || meta.size.h !== bitmap.height) fail('meta.size');
  if (meta.scale !== '1' || (Object.hasOwn(meta, 'format') && meta.format !== 'RGBA8888')) fail('meta.scale or meta.format');
  for (const [k, cap] of [['app', 200], ['version', 40]]) if (Object.hasOwn(meta, k) && (typeof meta[k] !== 'string' || meta[k].length > cap)) fail(`meta.${k}`);
  if (!Array.isArray(atlas.frames) || atlas.frames.length < 1 || atlas.frames.length > LIMITS.frames) fail('frames');
  const index = new Map();
  const frames = [];
  for (const f of atlas.frames) {
    if (!keysAre(f, ['filename', 'frame', 'rotated', 'trimmed', 'spriteSourceSize', 'sourceSize'])) fail('frame members');
    if (typeof f.filename !== 'string' || !FRAME_NAME.test(f.filename) || index.has(f.filename)) fail('frame name');
    const r = f.frame;
    const s = f.spriteSourceSize;
    const z = f.sourceSize;
    if (f.rotated !== false || f.trimmed !== false || !keysAre(r, ['x', 'y', 'w', 'h']) || !keysAre(s, ['x', 'y', 'w', 'h']) || !keysAre(z, ['w', 'h'])) fail(`frame ${f.filename}`);
    if (!isInt(r.w, 1, LIMITS.frame) || !isInt(r.h, 1, LIMITS.frame) || !isInt(r.x, 0, bitmap.width - r.w) || !isInt(r.y, 0, bitmap.height - r.h)) fail(`frame ${f.filename} bounds`);
    if (s.x !== 0 || s.y !== 0 || s.w !== r.w || s.h !== r.h || z.w !== r.w || z.h !== r.h) fail(`frame ${f.filename} sizes`);
    index.set(f.filename, frames.length);
    frames.push({ frame: { x: r.x, y: r.y, w: r.w, h: r.h }, duration: null });
  }
  const raw = atlas.animations;
  if (!isObj(raw) || Object.keys(raw).length < 1 || Object.keys(raw).length > 64) fail('animations');
  const anims = new Map();
  for (const [name, list] of Object.entries(raw)) {
    if (!FRAME_NAME.test(name) || !Array.isArray(list) || list.length < 1 || list.length > LIMITS.animation) fail(`animation ${name.slice(0, 64)}`);
    if (!list.every((n) => typeof n === 'string' && index.has(n))) fail(`animation ${name} names an unknown frame`);
    anims.set(name, list.map((n) => index.get(n)));
  }
  return { frames, anims };
}

/** Aseprite JSON (array or hash form) to { frames, anims }, each tag a run of frame indices. */
export function normaliseAseprite(data, bitmap = null) {
  const raw = Array.isArray(data?.frames) ? data.frames : Object.values(data?.frames ?? {});
  if (!raw.length || raw.length > LIMITS.frames) throw new Error('atlas refused: frames');
  const frames = raw.map((f) => ({ frame: f?.frame, duration: Number.isFinite(f?.duration) && f.duration > 0 ? f.duration : null }));
  const ok = (r) => r && [r.x, r.y, r.w, r.h].every(Number.isInteger) && r.w > 0 && r.h > 0 && r.w <= LIMITS.frame && r.h <= LIMITS.frame
    && r.x >= 0 && r.y >= 0 && (!bitmap || (r.x + r.w <= bitmap.width && r.y + r.h <= bitmap.height));
  if (!frames.every((f) => ok(f.frame))) throw new Error('atlas refused: frame bounds');
  const anims = new Map();
  const tags = data?.meta?.frameTags;
  for (const t of Array.isArray(tags) ? tags : []) {
    if (typeof t?.name === 'string' && FRAME_NAME.test(t.name) && Number.isInteger(t.from) && Number.isInteger(t.to) && t.from >= 0 && t.to >= t.from && t.to < frames.length) {
      anims.set(t.name, Array.from({ length: t.to - t.from + 1 }, (_, i) => t.from + i));
    }
  }
  return { frames, anims };
}

/** Width and height from a PNG's IHDR, so an oversized atlas is refused before it is decoded; null if not a PNG. */
export function pngSize(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length < 24 || sig.some((v, i) => b[i] !== v) || String.fromCharCode(b[12], b[13], b[14], b[15]) !== 'IHDR') return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { w: dv.getUint32(16), h: dv.getUint32(20) };
}

const MIRROR = { w: 'e', e: 'w', nw: 'ne', ne: 'nw', sw: 'se', se: 'sw', n: 'n', s: 's' };

/**
 * The atlas frame a sprite shows for a clip, a facing and a time in seconds since the clip started, or null when
 * the package has no frames for the clip (the caller then falls back, SCENE §5, §6.3).
 * Direction rows: an animation named `<name>-<dir>` or `<name>_<dir>` if the atlas has one; otherwise the clip's
 * frames are split into equal runs, one per facing in the body's `order`. `mirror: "horizontal"` lets a missing side
 * reuse its mirror image, with `flip: true`. One-shot clips (`loop: false`) hold their last frame.
 */
export function spriteFrame(atlas, body, clip, facing, seconds, { loop = true } = {}) {
  const candidates = body.clips?.[clip];
  const names = Array.isArray(candidates) ? candidates : typeof candidates === 'string' ? [candidates] : [];
  if (!names.length) return null;
  const directions = body.directions ?? 1;
  const order = Array.isArray(body.order) && body.order.length ? body.order : COMPASS.slice(0, directions);
  let dir = facingFor(facing, { directions, order });
  let flip = false;
  if (!order.includes(dir) && body.mirror === 'horizontal' && order.includes(MIRROR[dir])) { dir = MIRROR[dir]; flip = true; }
  if (!order.includes(dir)) dir = order[0];
  for (const name of names) {
    let run = atlas.anims.get(`${name}-${dir}`) ?? atlas.anims.get(`${name}_${dir}`);
    if (!run) {
      const all = atlas.anims.get(name);
      if (!all) continue;
      const per = Math.floor(all.length / order.length);
      const row = Math.max(0, order.indexOf(dir));
      run = per >= 1 ? all.slice(row * per, row * per + per) : all;
    }
    if (!run.length) continue;
    const fallbackMs = 1000 / (body.fps > 0 && body.fps <= 60 ? body.fps : 8);
    const durations = run.map((i) => atlas.frames[i].duration ?? fallbackMs);
    const total = durations.reduce((a, b) => a + b, 0);
    let ms = Math.max(0, seconds) * 1000;
    ms = loop ? ms % total : Math.min(ms, total - 1);
    let k = 0;
    while (k < run.length - 1 && ms >= durations[k]) { ms -= durations[k]; k++; }
    return { frame: atlas.frames[run[k]].frame, flip, anim: name, index: run[k] };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------
// Loading (browser)

/** A response body, refused as soon as it passes `max` bytes (before reading the rest). */
export async function readCapped(res, max = MAX_BYTES) {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) throw new Error('over the size cap');
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { await reader.cancel(); throw new Error('over the size cap'); }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

async function fetchBytes(url, expectHex, max = MAX_BYTES) {
  const res = await fetch(url, { credentials: 'same-origin', mode: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer' });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  const bytes = await readCapped(res, max);
  if (expectHex && (await sha256Hex(bytes)) !== expectHex) throw new Error(`hash mismatch for ${url}`);
  return bytes;
}

const sameOrigin = (href, base) => {
  const u = new URL(href, base);
  if (u.origin !== location.origin) throw new Error(`${href} is not same-origin`);
  return u;
};

/**
 * Loads the body for a package URL. A card when the package is not a usable sprite; null when the URL itself is
 * refused. { kind: 'card', src } or { kind: 'sprite', src, manifest, body, atlas, image }.
 * Atlas files must carry an integrity hash in the manifest, as the L2 sprite demo requires.
 */
export async function loadBody(src, base = location.href) {
  let url;
  let manifest;
  try {
    url = sameOrigin(src, base);
    manifest = JSON.parse(new TextDecoder().decode(await fetchBytes(url.href, null, LIMITS.json)));
  } catch (err) {
    return url ? { kind: 'card', src: url.href, reason: String(err.message || err) } : null;
  }
  const kind = classifyBody(manifest);
  if (kind.kind !== 'sprite') return { kind: 'card', src: url.href, reason: kind.reason };
  try {
    const { atlas } = kind.body;
    const expect = (p) => {
      const hex = sriToHex(manifest.integrity && Object.hasOwn(manifest.integrity, p) ? manifest.integrity[p] : null);
      if (!hex) throw new Error(`${p}: no sha256 integrity hash in the manifest`);
      return hex;
    };
    const dataBytes = await fetchBytes(new URL(atlas.data, url).href, expect(atlas.data), LIMITS.json);
    const imgBytes = await fetchBytes(new URL(atlas.image, url).href, expect(atlas.image), LIMITS.image);
    // Every atlas is a PNG, so its size is known from the header before anything is decoded.
    const declared = sniff(imgBytes, atlas.image) === 'image/png' ? pngSize(imgBytes) : null;
    if (!declared) throw new Error(`${atlas.image} is not a PNG atlas`);
    if (declared.w < 1 || declared.h < 1 || declared.w > LIMITS.side || declared.h > LIMITS.side) throw new Error('atlas over 2048 px');
    const image = await createImageBitmap(new Blob([imgBytes], { type: 'image/png' }));
    if (image.width !== declared.w || image.height !== declared.h) throw new Error('atlas image size changed on decode');
    const data = JSON.parse(new TextDecoder().decode(dataBytes));
    const model = atlas.format === 'texturepacker' ? checkTexturePacker(data, image, atlas.image) : normaliseAseprite(data, image);
    for (const clip of ['locomotion.idle', 'locomotion.walk']) if (!spriteFrame(model, kind.body, clip, 'e', 0)) throw new Error(`no ${clip} clip`);
    return { kind: 'sprite', src: url.href, manifest, body: kind.body, atlas: model, image };
  } catch (err) {
    console.warn('sprite refused, showing a card', url.href, err);
    return { kind: 'card', src: url.href, reason: String(err.message || err) };
  }
}
