// Avatar Spec L2 sprite demo: loads an L2 instance package, checks its atlas against the manifest's integrity
// hashes, and draws the body from the atlas on one canvas (SPEC.md §6.1, §7.6, §8.4; SCENE.md §3, §5).
// No inline script or style (strict CSP), no network beyond same-origin package files, no package code.

import { cleanName, substituteName } from '../../component/as-avatar.js';

const PACKAGE = new URL('../../packages/toon-adventurer/avatar.json', import.meta.url);
const NAME = 'Wren'; // a made-up agent name for the demo
const STATES = ['idle', 'listening', 'thinking', 'working', 'speaking', 'needs-you', 'error', 'offline'];
const MOODS = ['glad'];
const LIMITS = { json: 256 * 1024, image: 2 * 1024 * 1024, side: 2048, frame: 256, frames: 1024, animation: 256, clips: 24, runThreshold: 10, timeout: 10_000 };
const SCALE = 0.5; // atlas px → CSS px: the 192×256 frames draw at 96×128
const PX_PER_M = 64; // CSS px per metre on the ground line
const WALK = 1.2; // m/s
const RUN = 3.2; // m/s, above the default run threshold of 2.5
const TAU = 0.08; // s: velocity follows its target critically damped, time constant ~80 ms
const FACING_ON = 0.25; // m/s: facing turns only once velocity passes this the other way (hysteresis)
const FACING_HOLD = 150; // ms between two turns at least
const FADE = 150; // ms cross-fade between clips (SPEC.md §8.2 allows up to 200); none under reduced motion
const STEP_M = 0.5; // m: position steps under reduced motion
const BAD = new Error('package refused');

// ---------- fetching, same-origin only, every file but the manifest checked against its hash ----------

const RELATIVE = /^(?!\/)(?!(?:.*\/)?\.\.?(?:\/|$))[^\s:\\%]+$/; // schema/0.1 relativePath

function resolve(path) {
  if (typeof path !== 'string' || !RELATIVE.test(path)) throw new Error(`unsafe path ${JSON.stringify(String(path)).slice(0, 80)}`);
  const url = new URL(path, PACKAGE);
  const root = new URL('./', PACKAGE);
  if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) throw new Error('path leaves the package');
  return url;
}

// A same-origin fetch with a timeout, read as a stream and stopped as soon as it passes `max` bytes.
async function fetchBytes(url, max) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), LIMITS.timeout);
  try {
    const res = await fetch(url, { credentials: 'same-origin', mode: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-cache', signal: abort.signal });
    if (!res.ok || !res.body) throw new Error(`${url.pathname}: HTTP ${res.status}`);
    if (Number(res.headers.get('content-length')) > max) throw new Error(`${url.pathname}: larger than ${max} bytes`);
    const reader = res.body.getReader();
    const out = new Uint8Array(max);
    let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (n + value.byteLength > max) { abort.abort(); throw new Error(`${url.pathname}: larger than ${max} bytes`); }
      out.set(value, n);
      n += value.byteLength;
    }
    return out.slice(0, n).buffer;
  } finally {
    clearTimeout(timer);
  }
}

// Width and height from a PNG's IHDR, so an oversized image is refused before it is decoded.
function pngSize(bytes) {
  const b = new Uint8Array(bytes);
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length < 24 || sig.some((v, i) => b[i] !== v) || String.fromCharCode(b[12], b[13], b[14], b[15]) !== 'IHDR') throw new Error('atlas image is not a PNG');
  const dv = new DataView(bytes);
  return { w: dv.getUint32(16), h: dv.getUint32(20) };
}

function base64(bytes) {
  let s = '';
  const view = new Uint8Array(bytes);
  for (let i = 0; i < view.length; i++) s += String.fromCharCode(view[i]);
  return btoa(s);
}

async function verified(manifest, path, max) {
  const sri = manifest.integrity && Object.hasOwn(manifest.integrity, path) ? manifest.integrity[path] : null;
  const m = typeof sri === 'string' ? /^sha(256|384|512)-([A-Za-z0-9+/]+={0,2})$/.exec(sri) : null;
  if (!m) throw new Error(`${path}: no integrity hash in the manifest`);
  const bytes = await fetchBytes(resolve(path), max);
  const digest = base64(await crypto.subtle.digest(`SHA-${m[1]}`, bytes));
  if (digest.replace(/=+$/, '') !== m[2].replace(/=+$/, '')) throw new Error(`${path}: hash does not match`);
  return bytes;
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

// ---------- loading and checking the package ----------

async function load() {
  const manifest = JSON.parse(new TextDecoder().decode(await fetchBytes(PACKAGE, LIMITS.json)));
  if (!isObj(manifest) || !Array.isArray(manifest.levels) || !manifest.levels.includes('L2')) throw new Error('not an L2 package');
  const body = manifest.body;
  if (!isObj(body) || !isObj(body.atlas) || body.atlas.format !== 'texturepacker' || !isObj(body.clips)) throw new Error('no TexturePacker body');
  if (![1, 2, 4, 8].includes(body.directions)) throw new Error('bad body.directions');

  const atlas = JSON.parse(new TextDecoder().decode(await verified(manifest, body.atlas.data, LIMITS.json)));
  const imageBytes = await verified(manifest, body.atlas.image, LIMITS.image);
  const declared = pngSize(imageBytes);
  if (declared.w < 1 || declared.h < 1 || declared.w > LIMITS.side || declared.h > LIMITS.side) throw new Error('atlas larger than 2048²');
  const bitmap = await createImageBitmap(new Blob([imageBytes], { type: 'image/png' }));
  if (bitmap.width !== declared.w || bitmap.height !== declared.h) throw new Error('atlas image size changed on decode');

  const frames = checkAtlas(atlas, bitmap, body.atlas.image);
  const anims = atlas.animations;
  if (Object.keys(body.clips).length > LIMITS.clips) throw new Error('more than 24 clips');
  const clips = new Map();
  for (const [clip, candidates] of Object.entries(body.clips)) {
    const name = Array.isArray(candidates) ? candidates[0] : candidates;
    const list = typeof name === 'string' && Object.hasOwn(anims, name) ? anims[name] : null;
    if (!Array.isArray(list) || !list.length || list.length > LIMITS.animation || !list.every((n) => frames.has(n))) throw new Error(`clip ${clip.slice(0, 64)} has no usable animation`);
    clips.set(clip, list.map((n) => frames.get(n)));
  }
  if (!clips.has('locomotion.idle') || !clips.has('locomotion.walk')) throw new Error('no locomotion clips');

  const fps = typeof body.fps === 'number' && body.fps > 0 && body.fps <= 60 ? body.fps : 8;
  const runThreshold = typeof body.runThreshold === 'number' && body.runThreshold > 0 && body.runThreshold <= LIMITS.runThreshold ? body.runThreshold : 2.5;
  return { manifest, bitmap, clips, fps, runThreshold, mirror: body.mirror === 'horizontal' };
}

// The atlas, checked by hand against demo/sprite/atlas.schema.json before anything is drawn: the same members,
// types and limits, plus what a schema cannot say (frames inside the decoded image, the image named and sized
// as the manifest and the bitmap say, animations naming only known frames). Any failure refuses the package.
const FRAME_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const IMAGE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const keysAre = (o, required, optional = []) => isObj(o) && required.every((k) => Object.hasOwn(o, k)) && Object.keys(o).every((k) => required.includes(k) || optional.includes(k));
function checkAtlas(atlas, bitmap, imagePath) {
  const fail = (why) => { throw new Error(`atlas refused: ${why}`); };
  if (!keysAre(atlas, ['frames', 'animations', 'meta'])) fail('members');
  const meta = atlas.meta;
  if (!isObj(meta) || !['image', 'size', 'scale'].every((k) => Object.hasOwn(meta, k))) fail('meta');
  if (typeof meta.image !== 'string' || !IMAGE_NAME.test(meta.image) || meta.image !== imagePath.split('/').pop()) fail('meta.image');
  if (!keysAre(meta.size, ['w', 'h']) || meta.size.w !== bitmap.width || meta.size.h !== bitmap.height) fail('meta.size');
  if (meta.scale !== '1' || (Object.hasOwn(meta, 'format') && meta.format !== 'RGBA8888')) fail('meta.scale or meta.format');
  for (const [k, cap] of [['app', 200], ['version', 40]]) if (Object.hasOwn(meta, k) && (typeof meta[k] !== 'string' || meta[k].length > cap)) fail(`meta.${k}`);
  if (!Array.isArray(atlas.frames) || atlas.frames.length < 1 || atlas.frames.length > LIMITS.frames) fail('frames');
  const frames = new Map();
  for (const f of atlas.frames) {
    if (!keysAre(f, ['filename', 'frame', 'rotated', 'trimmed', 'spriteSourceSize', 'sourceSize'])) fail('frame members');
    if (typeof f.filename !== 'string' || !FRAME_NAME.test(f.filename) || frames.has(f.filename)) fail('frame name');
    const r = f.frame;
    const s = f.spriteSourceSize;
    const z = f.sourceSize;
    if (f.rotated !== false || f.trimmed !== false || !keysAre(r, ['x', 'y', 'w', 'h']) || !keysAre(s, ['x', 'y', 'w', 'h']) || !keysAre(z, ['w', 'h'])) fail(`frame ${f.filename}`);
    if (!isInt(r.w, 1, LIMITS.frame) || !isInt(r.h, 1, LIMITS.frame) || !isInt(r.x, 0, bitmap.width - r.w) || !isInt(r.y, 0, bitmap.height - r.h)) fail(`frame ${f.filename} bounds`);
    if (s.x !== 0 || s.y !== 0 || s.w !== r.w || s.h !== r.h || z.w !== r.w || z.h !== r.h) fail(`frame ${f.filename} sizes`);
    frames.set(f.filename, { x: r.x, y: r.y, w: r.w, h: r.h });
  }
  const anims = atlas.animations;
  if (!isObj(anims) || Object.keys(anims).length < 1 || Object.keys(anims).length > 64) fail('animations');
  for (const [name, list] of Object.entries(anims)) {
    if (!FRAME_NAME.test(name) || !Array.isArray(list) || list.length < 1 || list.length > LIMITS.animation) fail(`animation ${name.slice(0, 64)}`);
    if (!list.every((n) => typeof n === 'string' && frames.has(n))) fail(`animation ${name} names an unknown frame`);
  }
  return frames;
}

// A label as plain text (SPEC.md §8.2): {name} replaced once, literally; control and bidi characters and
// the BOM removed (zero-width joiners stay, emoji need them) and the length cut by code point, by the
// reference component's own helpers.
function labelFor(manifest, mode) {
  const labels = isObj(manifest.label) ? manifest.label : {};
  const own = Object.hasOwn(labels, mode) && typeof labels[mode] === 'string';
  const raw = own ? labels[mode] : typeof labels.idle === 'string' ? labels.idle : '{name}';
  return cleanName(substituteName(raw, NAME)) + (own ? '' : `, ${mode}`);
}

// ---------- the page ----------

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const ctx = canvas.getContext('2d');
const badge = $('badge');
const osReduced = matchMedia('(prefers-reduced-motion: reduce)');

const sim = {
  x: 2, v: 0, target: 0, facing: 'e', turnedAt: -Infinity,
  mode: 'idle', modeAt: 0, greetAt: null,
  clip: null, clipAt: 0, prev: null, prevAt: 0,
  wander: false, run: false, attention: 'approval', a: 0,
};
let pkg = null;
let colors = {};
let width = 0;
let height = 0;
let visible = true;
let raf = 0;
let last = 0;

const reduced = () => osReduced.matches || $('reduced').checked;
const speed = () => (sim.run ? RUN : WALK);
const worldWidth = () => width / PX_PER_M;

function readColors() {
  const cs = getComputedStyle(document.documentElement);
  colors = { tint: cs.getPropertyValue('--tint').trim() || '#f1efea', ink: cs.getPropertyValue('--ink').trim() || '#1c1c1e' };
}

function resize() {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  width = r.width;
  height = r.height;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  sim.x = Math.min(Math.max(sim.x, margin()), worldWidth() - margin());
  draw(performance.now());
}

const margin = () => 1;

// Which clip the body plays now (SCENE.md §5): a greet, else locomotion while moving, else the mode's clip.
function clipNow(now) {
  if (sim.greetAt !== null) {
    const greet = pkg.clips.get('interact.greet.initiator');
    if (greet && now - sim.greetAt < (greet.length * 1000) / pkg.fps) return 'interact.greet.initiator';
    sim.greetAt = null;
  }
  // Under reduced motion there is no walk cycle: the state's pose steps along, as an L1 card would (SCENE.md §5).
  const moving = Math.abs(sim.v) > 0.05 && !reduced();
  if (moving) return Math.abs(sim.v) > pkg.runThreshold && pkg.clips.has('locomotion.run') ? 'locomotion.run' : 'locomotion.walk';
  if (pkg.clips.has(sim.mode)) return sim.mode;
  return pkg.clips.has('idle') ? 'idle' : 'locomotion.idle';
}

function frameOf(clip, since, now) {
  const list = pkg.clips.get(clip);
  if (reduced()) return list[0];
  const i = Math.floor(((now - since) * pkg.fps) / 1000);
  return clip === 'interact.greet.initiator' ? list[Math.min(i, list.length - 1)] : list[i % list.length];
}

function step(now, dt) {
  // Wander turns at the edges; plain walking stops there.
  const lo = margin();
  const hi = worldWidth() - margin();
  if (sim.wander && sim.target === 0) sim.target = sim.facing === 'w' ? -speed() : speed();
  if (sim.x <= lo && sim.target < 0) sim.target = sim.wander ? speed() : 0;
  if (sim.x >= hi && sim.target > 0) sim.target = sim.wander ? -speed() : 0;
  // Critically damped approach of velocity to its target: v'' = ω²(target − v) − 2ω v', ω = 1/τ,
  // integrated in small sub-steps so it stays stable at any frame rate.
  const w = 1 / TAU;
  for (let left = dt; left > 0; left -= 1 / 240) {
    const h = Math.min(left, 1 / 240);
    sim.a += (w * w * (sim.target - sim.v) - 2 * w * sim.a) * h;
    sim.v += sim.a * h;
  }
  if (Math.abs(sim.target - sim.v) < 1e-3 && Math.abs(sim.a) < 1e-2) { sim.v = sim.target; sim.a = 0; }
  sim.x = Math.min(Math.max(sim.x + sim.v * dt, lo), hi);
  if ((sim.x === lo && sim.v < 0) || (sim.x === hi && sim.v > 0)) { sim.v = 0; sim.a = 0; }

  // Facing from velocity, with hysteresis (SCENE.md §3): keep the last facing near zero.
  const want = sim.v > FACING_ON ? 'e' : sim.v < -FACING_ON ? 'w' : sim.facing;
  if (want !== sim.facing && now - sim.turnedAt >= FACING_HOLD) { sim.facing = want; sim.turnedAt = now; }

  const clip = clipNow(now);
  if (clip !== sim.clip) {
    if (sim.clip) { sim.prev = { frame: frameOf(sim.clip, sim.clipAt, now), facing: sim.facing }; sim.prevAt = now; }
    sim.clip = clip;
    sim.clipAt = clip === 'interact.greet.initiator' ? sim.greetAt : now;
  }
}

// Host moves (SPEC.md §7.3): a held 3° tilt on thinking, one 4 % hop on glad and on greet.
function hostMove(now, h) {
  if (reduced()) return { tilt: 0, lift: 0 };
  let tilt = 0;
  let lift = 0;
  if (sim.mode === 'thinking' && sim.clip === 'thinking') tilt = (Math.min(1, (now - sim.modeAt) / 200) * 3 * Math.PI) / 180;
  const hopFrom = sim.clip === 'interact.greet.initiator' ? sim.greetAt : sim.mode === 'glad' && sim.clip === 'glad' ? sim.modeAt : null;
  if (hopFrom !== null && now - hopFrom < 500) lift = Math.sin(((now - hopFrom) / 500) * Math.PI) * 0.04 * h;
  return { tilt, lift };
}

function drawFrame(f, facing, x, ground, alpha, move) {
  const w = f.w * SCALE;
  const h = f.h * SCALE;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, ground - move.lift);
  if (move.tilt) { ctx.translate(0, -h / 2); ctx.rotate(facing === 'w' && pkg.mirror ? -move.tilt : move.tilt); ctx.translate(0, h / 2); }
  if (facing === 'w' && pkg.mirror) ctx.scale(-1, 1);
  ctx.drawImage(pkg.bitmap, f.x, f.y, f.w, f.h, -w / 2, -h, w, h);
  ctx.restore();
  return { w, h };
}

// A soft contact ellipse under the feet, in the page's ink at low alpha; it shrinks while the body is lifted.
function shadow(x, ground, lift) {
  const k = Math.max(0.6, 1 - lift / 40);
  ctx.save();
  ctx.globalAlpha = 0.14 * k;
  ctx.fillStyle = colors.ink;
  ctx.beginPath();
  ctx.ellipse(x, ground, 30 * k, 6 * k, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function draw(now) {
  if (!pkg || !width) return;
  if (!sim.clip) step(now, 0);
  ctx.clearRect(0, 0, width, height);
  const ground = height - 40;
  ctx.fillStyle = colors.tint;
  ctx.fillRect(0, ground, width, height - ground);
  // Under reduced motion the body steps between positions half a metre apart and poses swap without a fade.
  const x = (reduced() ? Math.round(sim.x / STEP_M) * STEP_M : sim.x) * PX_PER_M;
  const move = hostMove(now, pkg.clips.get('idle')?.[0]?.h * SCALE || 128);
  const t = sim.prev && !reduced() ? Math.min(1, (now - sim.prevAt) / FADE) : 1;
  shadow(x, ground, move.lift);
  if (sim.prev && t < 1) drawFrame(sim.prev.frame, sim.prev.facing, x, ground, 1 - t, move);
  else sim.prev = null;
  const box = drawFrame(frameOf(sim.clip, sim.clipAt, now), sim.facing, x, ground, t, move);
  placeBadge(x + box.w / 2, ground);
}

// The standard attention badge at the bottom-right of the avatar's box (SPEC.md §8.2), drawn by the page.
const GLYPH = { approval: '?', input: '?', select: '?', auth: '!', alert: '!' };
function badgeState() {
  if (sim.mode === 'needs-you') return { glyph: GLYPH[sim.attention] || '?', kind: 'attention' };
  if (sim.mode === 'error') return { glyph: '!', kind: 'error' };
  if (sim.mode === 'offline') return { glyph: 'z', kind: 'offline' };
  return null;
}
function placeBadge(right, bottom) {
  const b = badgeState();
  badge.hidden = !b;
  if (!b) return;
  if (badge.textContent !== b.glyph) badge.textContent = b.glyph;
  badge.className = `badge ${b.kind}`;
  badge.style.transform = `translate(${Math.round(right - 18)}px, ${Math.round(bottom - 18)}px)`;
}

function status() {
  const label = labelFor(pkg.manifest, sim.mode);
  canvas.setAttribute('aria-label', label);
  const motion = Math.abs(sim.target) > 0 ? (sim.run ? ', running' : ', walking') : '';
  $('status').textContent = `${label} · facing ${sim.facing === 'e' ? 'east' : 'west'}${motion}`;
}

function loop(now) {
  raf = 0;
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const before = `${sim.facing}${sim.target}`;
  step(now, dt);
  draw(now);
  if (`${sim.facing}${sim.target}` !== before) status();
  schedule();
}

function schedule() {
  if (!raf && visible && !document.hidden && pkg) { last = performance.now(); raf = requestAnimationFrame(loop); }
}

function setMode(mode) {
  sim.mode = mode;
  sim.modeAt = performance.now();
  for (const b of $('states').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  status();
}

function setTarget(v) {
  sim.wander = false;
  $('wander').checked = false;
  sim.target = v;
  status();
}

function wire() {
  for (const mode of [...STATES, ...MOODS]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.mode = mode;
    b.textContent = mode;
    b.setAttribute('aria-pressed', String(mode === sim.mode));
    b.addEventListener('click', () => setMode(mode));
    $('states').append(b);
  }
  $('walk-w').addEventListener('click', () => setTarget(-speed()));
  $('walk-e').addEventListener('click', () => setTarget(speed()));
  $('stop').addEventListener('click', () => setTarget(0));
  $('wander').addEventListener('change', (e) => { sim.wander = e.target.checked; if (!sim.wander) sim.target = 0; status(); });
  $('run').addEventListener('change', (e) => { sim.run = e.target.checked; if (sim.target) sim.target = Math.sign(sim.target) * speed(); status(); });
  $('greet').addEventListener('click', () => { if (pkg.clips.has('interact.greet.initiator')) { sim.target = 0; sim.wander = false; $('wander').checked = false; sim.greetAt = performance.now(); status(); } });
  $('attention').addEventListener('change', (e) => { sim.attention = e.target.value; });
  // The theme belongs to the page around the demo: follow [data-theme] on the document and the system
  // colour scheme, and redraw with the new tokens when either changes.
  const retheme = () => { readColors(); draw(performance.now()); };
  new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', retheme);
  $('reduced').addEventListener('change', () => draw(performance.now()));
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver((entries) => { visible = entries.some((e) => e.isIntersecting); schedule(); }).observe(canvas);
  document.addEventListener('visibilitychange', schedule);
}

try {
  pkg = await load();
  readColors();
  wire();
  resize();
  status();
  schedule();
} catch (e) {
  const out = $('error');
  out.hidden = false;
  out.textContent = `The package could not be shown: ${e && e.message ? e.message : BAD.message}`;
  $('status').textContent = '';
  canvas.setAttribute('aria-label', 'The sprite could not be loaded');
}
