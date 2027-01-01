// The checks every sprite atlas passes before a demo draws it, shared by the sprite demo (sprite.js) and the scene
// demo (../scene/bodies.js) so both accept and refuse the same atlases. No DOM; tested in Node (tools/scene/test/).

// Sizes in bytes and px, counts, and the fastest run threshold in m/s.
export const LIMITS = { json: 256 * 1024, image: 2 * 1024 * 1024, side: 2048, frame: 256, frames: 1024, animation: 256, clips: 24, runThreshold: 10 };

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const keysAre = (o, required, optional = []) => isObj(o) && required.every((k) => Object.hasOwn(o, k)) && Object.keys(o).every((k) => required.includes(k) || optional.includes(k));
export const FRAME_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const IMAGE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/**
 * A TexturePacker atlas, checked by hand against atlas.schema.json: the same members, types and limits, plus what a
 * schema cannot say (frames inside the decoded image, the image named and sized as the manifest and the bitmap say,
 * animations naming only known frames). Throws on any failure; returns { frames, anims } with animations as lists
 * of frame indices.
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

const MIRROR = { w: 'e', e: 'w', nw: 'ne', ne: 'nw', sw: 'se', se: 'sw', n: 'n', s: 's' };
const DIRECTED = /[-_](?:n|ne|e|se|s|sw|w|nw)$/;

/**
 * The frames an animation shows for one direction: { run, flip }, or null if the sheet has none. A `dir` the package
 * can't show, even as a mirror image, becomes the first in its `order`. A sheet says its directions in one of two ways:
 * - by name: `walk-s`, `walk-w` and so on (or `walk_s`), while the manifest lists only `walk`. In such a sheet a plain name
 *   is one drawing for every direction, never cut up and never flipped;
 * - by order, if no name has a direction: an animation is cut into equal runs, one for each direction in `order`.
 */
export function directedRun(anims, name, dir, { order, mirror = false }) {
  const named = (d) => anims.get(`${name}-${d}`) ?? anims.get(`${name}_${d}`);
  if (!order.includes(dir) && !(mirror && order.includes(MIRROR[dir]))) dir = order[0];
  const other = mirror ? MIRROR[dir] : null;
  if (named(dir)) return { run: named(dir), flip: false };
  if (other && named(other)) return { run: named(other), flip: other !== dir };
  const all = anims.get(name);
  if (!all) return null;
  if ([...anims.keys()].some((n) => DIRECTED.test(n))) return { run: all, flip: false };
  const flip = !order.includes(dir) && !!other && order.includes(other);
  const per = Math.floor(all.length / order.length), row = Math.max(0, order.indexOf(flip ? other : dir));
  return { run: per >= 1 ? all.slice(row * per, row * per + per) : all, flip };
}

/** Width and height from a PNG's IHDR, so an oversized atlas is refused before it is decoded; null if not a PNG. */
export function pngSize(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length < 24 || sig.some((v, i) => b[i] !== v) || String.fromCharCode(b[12], b[13], b[14], b[15]) !== 'IHDR') return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { w: dv.getUint32(16), h: dv.getUint32(20) };
}

/**
 * Which frame of a clip shows after `ms`. A clip that loops starts again; any other stays on its last frame.
 * `ms` can be a little below 0: a press is timed when it happens, and the picture being drawn began just before it.
 */
export function frameIndex(ms, fps, count, loops) {
  const i = Math.max(0, Math.floor((ms * fps) / 1000));
  return loops ? i % count : Math.min(i, count - 1);
}
