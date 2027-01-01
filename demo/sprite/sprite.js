// A body to walk around: loads an L2 instance package, checks its atlas against the manifest's integrity hashes, and
// draws the body from the atlas on one canvas (SPEC.md §6.1, §7.6, §8.4; SCENE.md §3, §5).
// No inline script or style (strict CSP), no network beyond same-origin package files, no package code.

import { badgeFor, cleanName, substituteName } from '../../component/as-avatar.js';
import { LIMITS, checkTexturePacker, directedRun, frameIndex, pngSize } from './atlas.js';

const TIMEOUT = 10_000; // ms
const TALL = 330; // atlas px: a frame and some room above it
const GROUND = 40; // CSS px below the feet
const METRE = 128; // atlas px per metre on the ground line
const EDGE = 0.6; // m at least between the middle of the body and the side of the stage
const WALK = 1.2; // m/s
const RUN = 3.2; // m/s, above the default run threshold of 2.5
const TAU = 0.08; // s: velocity follows its target critically damped, time constant ~80 ms
const FACING_ON = 0.25; // m/s: facing turns only once velocity passes this the other way (hysteresis)
const FACING_HOLD = 150; // ms between two turns at least
const FADE = 150; // ms cross-fade between clips (SPEC.md §8.2 allows up to 200); none under reduced motion
const STEP_M = 0.5; // m: position steps under reduced motion

// ---------- fetching, same-origin only, every file but the manifest checked against its hash ----------

const RELATIVE = /^(?!\/)(?!(?:.*\/)?\.\.?(?:\/|$))[^\s:\\%]+$/; // schema/0.1 relativePath

function resolve(path, manifest) {
  if (typeof path !== 'string' || !RELATIVE.test(path)) throw new Error(`unsafe path ${JSON.stringify(String(path)).slice(0, 80)}`);
  const url = new URL(path, manifest);
  const root = new URL('./', manifest);
  if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) throw new Error('path leaves the package');
  return url;
}

// A same-origin fetch with a timeout, read as a stream and stopped as soon as it passes `max` bytes.
async function fetchBytes(url, max) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT);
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

function base64(bytes) {
  let s = '';
  const view = new Uint8Array(bytes);
  for (let i = 0; i < view.length; i++) s += String.fromCharCode(view[i]);
  return btoa(s);
}

async function verified(manifest, path, max, from) {
  const sri = manifest.integrity && Object.hasOwn(manifest.integrity, path) ? manifest.integrity[path] : null;
  const m = typeof sri === 'string' ? /^sha(256|384|512)-([A-Za-z0-9+/]+={0,2})$/.exec(sri) : null;
  if (!m) throw new Error(`${path}: no integrity hash in the manifest`);
  const bytes = await fetchBytes(resolve(path, from), max);
  const digest = base64(await crypto.subtle.digest(`SHA-${m[1]}`, bytes));
  if (digest.replace(/=+$/, '') !== m[2].replace(/=+$/, '')) throw new Error(`${path}: hash does not match`);
  return bytes;
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// ---------- loading and checking the package ----------

async function load(from) {
  const manifest = JSON.parse(new TextDecoder().decode(await fetchBytes(from, LIMITS.json)));
  if (!isObj(manifest) || !Array.isArray(manifest.levels) || !manifest.levels.includes('L2')) throw new Error('not an L2 package');
  const body = manifest.body;
  if (!isObj(body) || !isObj(body.atlas) || body.atlas.format !== 'texturepacker' || !isObj(body.clips)) throw new Error('no TexturePacker body');
  if (![1, 2, 4, 8].includes(body.directions)) throw new Error('bad body.directions');

  const atlas = JSON.parse(new TextDecoder().decode(await verified(manifest, body.atlas.data, LIMITS.json, from)));
  const imageBytes = await verified(manifest, body.atlas.image, LIMITS.image, from);
  const declared = pngSize(imageBytes);
  if (!declared) throw new Error('atlas image is not a PNG');
  if (declared.w < 1 || declared.h < 1 || declared.w > LIMITS.side || declared.h > LIMITS.side) throw new Error('atlas larger than 2048²');
  const bitmap = await createImageBitmap(new Blob([imageBytes], { type: 'image/png' }));
  if (bitmap.width !== declared.w || bitmap.height !== declared.h) throw new Error('atlas image size changed on decode');

  const { frames, anims } = checkTexturePacker(atlas, bitmap, body.atlas.image);
  if (Object.keys(body.clips).length > LIMITS.clips) throw new Error('more than 24 clips');
  const clips = new Map(); // clip → the frames to the right (e) and to the left (w), each { list, flip }
  const order = Array.isArray(body.order) && body.order.length ? body.order : ['e'], mirror = body.mirror === 'horizontal';
  for (const [clip, candidates] of Object.entries(body.clips)) {
    const name = Array.isArray(candidates) ? candidates[0] : candidates;
    const side = (dir) => {
      const found = directedRun(anims, name, body.directions === 1 ? order[0] : dir, { order, mirror });
      if (!found) throw new Error(`clip ${clip.slice(0, 64)} has no usable animation`);
      return { list: found.run.map((i) => frames[i].frame), flip: found.flip };
    };
    clips.set(clip, { e: side('e'), w: side('w') });
  }
  if (!clips.has('locomotion.idle') || !clips.has('locomotion.walk')) throw new Error('no locomotion clips');

  const fps = typeof body.fps === 'number' && body.fps > 0 && body.fps <= 60 ? body.fps : 8;
  const runThreshold = typeof body.runThreshold === 'number' && body.runThreshold > 0 && body.runThreshold <= LIMITS.runThreshold ? body.runThreshold : 2.5;
  return { manifest, bitmap, clips, fps, runThreshold };
}

// A label as plain text (SPEC.md §8.2): {name} replaced once, literally; control and bidi characters and
// the BOM removed (zero-width joiners stay, emoji need them) and the length cut by code point, by the
// reference component's own helpers.
function labelFor(manifest, mode, name) {
  const labels = isObj(manifest.label) ? manifest.label : {};
  const own = Object.hasOwn(labels, mode) && typeof labels[mode] === 'string';
  const raw = own ? labels[mode] : typeof labels.idle === 'string' ? labels.idle : '{name}';
  return cleanName(substituteName(raw, name)) + (own ? '' : `, ${mode}`);
}

// ---------- the body ----------

const osReduced = matchMedia('(prefers-reduced-motion: reduce)');
const GREET = 'interact.greet.initiator';

/**
 * Draws a package's body on a canvas and lets the page move it. Its colours are the canvas's own --tint (the ground) and
 * --ink (its shadow). Rejects if the package can't be used.
 * @param {HTMLCanvasElement} canvas
 * @param {{ manifest: string, badge: HTMLElement, name: string }} options the address of avatar.json, the element that
 *   shows the attention badge, and what to call the avatar
 */
export async function createBody(canvas, { manifest, badge, name }) {
  const pkg = await load(new URL(manifest, location.href));
  const ctx = canvas.getContext('2d');
  const sim = {
    x: 0, v: 0, a: 0, target: 0, goal: null, facing: 'e', turnedAt: -Infinity,
    mode: 'idle', modeAt: 0, greetAt: null,
    clip: null, clipAt: 0, prev: null, prevAt: 0,
  };
  let colors = {};
  let width = 0;
  let height = 0;
  let scale = 1; // atlas px → CSS px
  let metre = METRE; // CSS px
  let visible = true;
  let raf = 0;
  let last = 0;

  const reduced = () => osReduced.matches;
  const worldWidth = () => width / metre;
  // Half its widest frame, so a raised arm isn't cut off; less on a narrow stage, where it needs the room to walk.
  const half = Math.max(...[...pkg.clips.values()].flatMap(({ e, w }) => [...e.list, ...w.list]).map((f) => f.w)) / 2 / METRE;
  const edge = () => Math.max(EDGE, Math.min(half, worldWidth() / 4));
  const inside = (x) => Math.max(edge(), Math.min(x, worldWidth() - edge()));

  function readColors() {
    const cs = getComputedStyle(canvas);
    colors = { tint: cs.getPropertyValue('--tint').trim() || '#f1efea', ink: cs.getPropertyValue('--ink').trim() || '#1c1c1e' };
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    // In the middle at first, and in the same part of the stage when its size changes.
    const share = width ? sim.x / worldWidth() : 0.5;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    width = r.width;
    height = r.height;
    scale = Math.min(1.35, (height - GROUND) / TALL);
    metre = METRE * scale;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sim.x = inside(share * worldWidth());
    draw(performance.now());
  }

  // Which clip the body plays now (SCENE.md §5): a greet, else locomotion while moving, else the mode's clip.
  function clipNow(now) {
    if (sim.greetAt !== null) {
      const greet = pkg.clips.get(GREET);
      if (greet && now - sim.greetAt < (greet.e.list.length * 1000) / pkg.fps) return GREET;
      sim.greetAt = null;
    }
    // Under reduced motion there is no walk cycle: the state's pose steps along, as an L1 card would (SCENE.md §5).
    const moving = Math.abs(sim.v) > 0.05 && !reduced();
    if (moving) return Math.abs(sim.v) > pkg.runThreshold && pkg.clips.has('locomotion.run') ? 'locomotion.run' : 'locomotion.walk';
    if (pkg.clips.has(sim.mode)) return sim.mode;
    return pkg.clips.has('idle') ? 'idle' : 'locomotion.idle';
  }

  function frameOf(clip, since, now) {
    const { list, flip } = pkg.clips.get(clip)[sim.facing];
    return { ...list[reduced() ? 0 : frameIndex(now - since, pkg.fps, list.length, clip !== GREET)], flip };
  }

  function step(now, dt) {
    const lo = edge();
    const hi = worldWidth() - lo;
    if (sim.goal !== null) { // slow down in time to stop at the place it was sent to, and run if that is far
      const far = inside(sim.goal) - sim.x;
      if (Math.abs(far) < Math.max(0.03, Math.abs(sim.v) * 0.16)) { sim.goal = null; sim.target = 0; }
      else sim.target = Math.sign(far) * (Math.abs(far) > 2.2 ? RUN : Math.max(WALK, Math.abs(sim.target)));
    }
    if ((sim.x <= lo && sim.target < 0) || (sim.x >= hi && sim.target > 0)) sim.target = 0; // it stops at the sides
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
      if (sim.clip) { sim.prev = frameOf(sim.clip, sim.clipAt, now); sim.prevAt = now; }
      sim.clip = clip;
      sim.clipAt = clip === GREET ? sim.greetAt : now;
    }
  }

  // Host moves (SPEC.md §7.3): a held 3° tilt on thinking, one 4 % hop on glad and on greet.
  function hostMove(now, h) {
    if (reduced()) return { tilt: 0, lift: 0 };
    let tilt = 0;
    let lift = 0;
    if (sim.mode === 'thinking' && sim.clip === 'thinking') tilt = (Math.min(1, (now - sim.modeAt) / 200) * 3 * Math.PI) / 180;
    const hopFrom = sim.clip === GREET ? sim.greetAt : sim.mode === 'glad' && sim.clip === 'glad' ? sim.modeAt : null;
    if (hopFrom !== null && now - hopFrom < 500) lift = Math.sin(((now - hopFrom) / 500) * Math.PI) * 0.04 * h;
    return { tilt, lift };
  }

  function drawFrame(f, x, ground, alpha, move) {
    const w = f.w * scale;
    const h = f.h * scale;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, ground - move.lift);
    if (move.tilt) { ctx.translate(0, -h / 2); ctx.rotate(f.flip ? -move.tilt : move.tilt); ctx.translate(0, h / 2); }
    if (f.flip) ctx.scale(-1, 1);
    // One pixel in from the frame's edge, or a line of the next frame on the sheet shows at in-between sizes.
    ctx.drawImage(pkg.bitmap, f.x + 1, f.y + 1, f.w - 2, f.h - 2, -w / 2 + scale, -h + scale, w - 2 * scale, h - 2 * scale);
    ctx.restore();
    return { w, h };
  }

  // A soft contact ellipse under the feet, in the page's ink at low alpha; it shrinks while the body is lifted.
  function shadow(x, ground, lift) {
    const k = Math.max(0.6, 1 - lift / (80 * scale));
    ctx.save();
    ctx.globalAlpha = 0.14 * k;
    ctx.fillStyle = colors.ink;
    ctx.beginPath();
    ctx.ellipse(x, ground, 60 * k * scale, 11 * k * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function draw(now) {
    if (!width) return;
    if (!sim.clip) step(now, 0);
    ctx.clearRect(0, 0, width, height);
    const ground = height - GROUND;
    ctx.fillStyle = colors.tint;
    ctx.fillRect(0, ground, width, height - ground);
    // Under reduced motion the body steps between positions half a metre apart and poses swap without a fade.
    const x = (reduced() ? Math.round(sim.x / STEP_M) * STEP_M : sim.x) * metre;
    const move = hostMove(now, pkg.clips.get('idle')?.e.list[0]?.h * scale || 256 * scale);
    const t = sim.prev && !reduced() ? Math.min(1, (now - sim.prevAt) / FADE) : 1;
    shadow(x, ground, move.lift);
    if (sim.prev && t < 1) drawFrame(sim.prev, x, ground, 1 - t, move);
    else sim.prev = null;
    const box = drawFrame(frameOf(sim.clip, sim.clipAt, now), x, ground, t, move);
    placeBadge(x + box.w / 2, ground);
  }

  // The standard attention badge at the bottom-right of the avatar's box (SPEC.md §8.2), drawn by the page.
  function placeBadge(right, bottom) {
    const b = badgeFor({ attention: 'approval' }, sim.mode);
    badge.hidden = !b;
    if (!b) return;
    if (badge.textContent !== b.glyph) badge.textContent = b.glyph;
    badge.className = `badge ${b.kind}`;
    const left = Math.min(right - 18, width - badge.offsetWidth - 4); // all of it on the stage
    badge.style.transform = `translate(${Math.round(left)}px, ${Math.round(bottom - 18)}px)`;
  }

  function status() {
    const label = labelFor(pkg.manifest, sim.mode, name);
    if (canvas.getAttribute('aria-label') !== label) canvas.setAttribute('aria-label', label);
  }

  function loop(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    step(now, dt);
    draw(now);
    schedule();
  }
  function schedule() {
    if (!raf && visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(loop); }
  }

  // The theme belongs to the page: redraw with its new colours when it changes.
  const retheme = () => { readColors(); draw(performance.now()); };
  new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', retheme);
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver((entries) => { visible = entries.at(-1).isIntersecting; schedule(); }).observe(canvas);
  document.addEventListener('visibilitychange', schedule);
  readColors();
  resize();
  status();
  schedule();

  const head = (target, goal = null) => { sim.goal = goal; sim.target = target; };
  return {
    /** To a place on the stage, in CSS px from its left side. */
    go(x) { head(0, x / metre); },
    /** One way (-1 or 1) until stop(). */
    walk(way, fast) { head(way * (fast ? RUN : WALK)); },
    /** All the way to one side. */
    edge(way) { head(0, way < 0 ? 0 : worldWidth()); },
    stop() { head(0); },
    greet() { if (pkg.clips.has(GREET)) { head(0); sim.greetAt = performance.now(); } },
    /** What it does: a core state, or a mood the package draws. */
    mode(mode) { sim.mode = mode; sim.modeAt = performance.now(); status(); },
    /** Where it is, as a share of the stage's width: for checks. */
    get place() { return (sim.x * metre) / width; },
  };
}
