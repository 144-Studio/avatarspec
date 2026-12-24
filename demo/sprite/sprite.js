// Avatar Spec L2 sprite demo: loads an L2 instance package, checks its atlas against the manifest's integrity
// hashes, and draws the body from the atlas on one canvas (SPEC.md §6.1, §7.6, §8.4; SCENE.md §3, §5).
// No inline script or style (strict CSP), no network beyond same-origin package files, no package code.

const PACKAGE = new URL('../../packages/toon-adventurer/avatar.json', import.meta.url);
const NAME = 'Wren'; // a made-up agent name for the demo
const STATES = ['idle', 'listening', 'thinking', 'working', 'speaking', 'needs-you', 'error', 'offline'];
const MOODS = ['glad'];
const LIMITS = { json: 256 * 1024, image: 2 * 1024 * 1024, side: 2048, frame: 256, frames: 1024, animation: 256, label: 200 };
const SCALE = 0.5; // atlas px → CSS px: the 192×256 frames draw at 96×128
const PX_PER_M = 64; // CSS px per metre on the ground line
const WALK = 1.2; // m/s
const RUN = 3.2; // m/s, above the default run threshold of 2.5
const ACCEL = 5; // m/s²
const FACING_ON = 0.25; // m/s: facing turns only once velocity passes this the other way (hysteresis)
const FACING_HOLD = 150; // ms between two turns at least
const FADE = 150; // ms cross-fade between clips (SPEC.md §8.2 allows up to 200, 150 under reduced motion)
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

async function fetchBytes(url, max) {
  const res = await fetch(url, { credentials: 'omit', mode: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url.pathname}: HTTP ${res.status}`);
  const declared = Number(res.headers.get('content-length'));
  if (declared > max) throw new Error(`${url.pathname}: larger than ${max} bytes`);
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength > max) throw new Error(`${url.pathname}: larger than ${max} bytes`);
  return bytes;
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
  const bitmap = await createImageBitmap(new Blob([imageBytes], { type: 'image/png' }));
  if (bitmap.width > LIMITS.side || bitmap.height > LIMITS.side) throw new Error('atlas larger than 2048²');

  // Frames: TexturePacker JSON (array), untrimmed and unrotated, inside the image and ≤ 256².
  if (!isObj(atlas) || !Array.isArray(atlas.frames) || atlas.frames.length > LIMITS.frames) throw new Error('bad atlas frames');
  const frames = new Map();
  for (const f of atlas.frames) {
    const r = isObj(f) ? f.frame : null;
    if (typeof f.filename !== 'string' || f.filename.length > 64 || !isObj(r) || f.rotated === true || f.trimmed === true) throw new Error('bad atlas frame');
    if (!isInt(r.w, 1, LIMITS.frame) || !isInt(r.h, 1, LIMITS.frame) || !isInt(r.x, 0, bitmap.width - r.w) || !isInt(r.y, 0, bitmap.height - r.h)) throw new Error(`frame ${f.filename.slice(0, 64)} is out of bounds`);
    frames.set(f.filename, { x: r.x, y: r.y, w: r.w, h: r.h });
  }

  // Animations named by the clips (PixiJS/TexturePacker `animations`), each a list of known frames.
  const anims = isObj(atlas.animations) ? atlas.animations : {};
  const clips = new Map();
  for (const [clip, candidates] of Object.entries(body.clips)) {
    const name = Array.isArray(candidates) ? candidates[0] : candidates;
    const list = typeof name === 'string' && Object.hasOwn(anims, name) ? anims[name] : null;
    if (!Array.isArray(list) || !list.length || list.length > LIMITS.animation || !list.every((n) => frames.has(n))) throw new Error(`clip ${clip.slice(0, 64)} has no usable animation`);
    clips.set(clip, list.map((n) => frames.get(n)));
  }
  if (!clips.has('locomotion.idle') || !clips.has('locomotion.walk')) throw new Error('no locomotion clips');

  const fps = typeof body.fps === 'number' && body.fps > 0 && body.fps <= 60 ? body.fps : 8;
  const runThreshold = typeof body.runThreshold === 'number' && body.runThreshold > 0 ? body.runThreshold : 2.5;
  return { manifest, bitmap, clips, fps, runThreshold, mirror: body.mirror === 'horizontal' };
}

// A label as text: {name} replaced once, cut to its declared length (SPEC.md §8.2).
function labelFor(manifest, mode) {
  const labels = isObj(manifest.label) ? manifest.label : {};
  const raw = typeof labels[mode] === 'string' ? labels[mode] : typeof labels.idle === 'string' ? labels.idle : '{name}';
  return raw.replace('{name}', NAME).slice(0, LIMITS.label) + (mode in labels ? '' : `, ${mode}`);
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
  wander: false, run: false, attention: 'approval',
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
  colors = { line: cs.getPropertyValue('--line').trim() || '#e4e1da', soft: cs.getPropertyValue('--soft').trim() || '#5d5f66' };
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
  const moving = Math.abs(sim.v) > 0.05;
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
  const dv = sim.target - sim.v;
  sim.v += Math.sign(dv) * Math.min(Math.abs(dv), ACCEL * dt);
  sim.x = Math.min(Math.max(sim.x + sim.v * dt, lo), hi);
  if ((sim.x === lo && sim.v < 0) || (sim.x === hi && sim.v > 0)) sim.v = 0;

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

function draw(now) {
  if (!pkg || !width) return;
  if (!sim.clip) step(now, 0);
  ctx.clearRect(0, 0, width, height);
  const ground = height - 40;
  ctx.fillStyle = colors.line;
  ctx.fillRect(0, ground, width, 2);
  const x = sim.x * PX_PER_M;
  const move = hostMove(now, pkg.clips.get('idle')?.[0]?.h * SCALE || 128);
  const fade = reduced() ? Math.min(FADE, 150) : FADE;
  const t = sim.prev ? Math.min(1, (now - sim.prevAt) / fade) : 1;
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
  $('dark').addEventListener('change', (e) => { document.documentElement.dataset.theme = e.target.checked ? 'dark' : 'light'; readColors(); });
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
