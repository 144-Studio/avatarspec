// Avatar Spec scene demo: replays recording.ndjson in a shared room. Everything drawn is a function of the replay
// time, so play, pause and scrub agree. The rules live in scene-core.js; this file is the DOM and the canvas.
// Strict CSP: no inline script or style, no network beyond same-origin fetches, text set only as text.

import {
  parseRecording, lintRecording, localPackagePath, bodilessOf, MAX_RECORDING_BYTES, buildTracks, motionAt, facingAt, gazeAt, conversationAt, interactionsAt,
  expressionsAt, rosterOf, describe, partOf, roleClip, locomotionClip, rolesFor, at, dist, compassOf, COMPASS, isLive, CONVERSATION_DISTANCE,
} from './scene-core.js';
import { loadBody, spriteFrame, readCapped } from './bodies.js';
import { createWalker } from './walker.js';
import { steer } from '../steer.js';
import { cleanName, labelFor } from '../../component/as-avatar.js';

const COLS = 12; // metres across
const ROWS = 7; // metres deep
const TILT = 0.62; // a metre of depth, as a fraction of a metre across (seen from above-front)
const CARD = 56; // px, a card in a full-width room
const CARD_MIN = 48; // px, in a narrow room: the smallest size every sample package still animates at (display.minPx)
const FULL_ROOM = 720; // px, the room width from which cards have their full size
const MIN_ROOM = 120; // px, the narrowest room worth laying out
const HEADROOM = 28; // px above a name tag for its bubble
const BACK_ROW = 1.5; // metres from the back wall: the row nearest it that anybody stands in
const LABEL = 18; // px, the name tag above a card
const BUBBLE = 30; // px, a bubble's width
const LOG_MAX = 200;
const HOLD = 0.9; // seconds a failed bubble holds before it fades
const FADE_OUT = 0.25; // seconds of fade, ease-in
const CLIP_FADE = 0.15; // seconds of cross-fade between two sprite clips (as the L2 sprite demo)
const WALK_SPEED = 1.2; // m/s the walk cycle is drawn for; the run cycle's is RUN_SPEED
const RUN_SPEED = 3.2;
// The visitor's own body. It is not in the recording, so it has no track: it goes where the visitor steers it.
const YOU = Symbol('you'); // no agent in a stream can have this id
const YOUR_PACKAGE = '../../packages/toon-adventurer/avatar.json';
const YOUR_PLACE = { x: 7.5, z: 2.5 }; // nobody in the recording walks here
const WAVE = 'interact.greet.initiator';
const WAVE_TIME = 1.25; // seconds a wave lasts
const WAVE_BACK = 0.45; // seconds until the one you wave at answers
const WAVE_REACH = 2.5; // metres
/** How much of a failed beat's bubble is left `dt` seconds after it failed (1 → 0), or 1 under reduced motion. */
const failedAlpha = (dt, rm) => (rm ? (dt < HOLD + FADE_OUT ? 1 : 0) : dt < HOLD ? 1 : dt < HOLD + FADE_OUT ? 1 - ((dt - HOLD) / FADE_OUT) ** 2 : 0);

const $ = (id) => document.getElementById(id);
const room = $('room');
const floor = $('floor');
const overlay = $('overlay');
const bodiesLayer = $('bodies');
const playBtn = $('play');
const scrub = $('scrub');
const clock = $('clock');
const statusEl = $('status');
const loadEl = $('load');
const logEl = $('log');

const osReduced = matchMedia('(prefers-reduced-motion: reduce)');
const colorScheme = matchMedia('(prefers-color-scheme: dark)');

const view = { w: 0, h: 0, dpr: 1, cell: 0, depth: 0, tilt: TILT, top: 0, pad: 0, card: CARD };
let rec = null;
let tracks = null;
let roster = [];
const bodies = new Map(); // agent -> { el, avatar, body, ground, applied, clip, clipStart }
let colors = {};
let t = 0;
let prevT = 0;
let playing = false;
let speed = 1;
let lastNow = null;
let dirty = true;
let lastApplyWall = 0;
let logCount = 0;
let lastRenderWall = null;
let announced = '';
let you = null; // the visitor's walker, once its body has loaded
let live = 0; // seconds on the page's own clock: the visitor moves while the recording is paused
let lastTick = null;
let answer = null; // { agent, at }: who waves back, and when

// Every name and line of text from the recording is untrusted: control and bidi characters out, length capped.
const plain = (s) => cleanName(s);
const nameOf = (id) => plain(roster.find((r) => r.agent === id)?.name ?? id);
let bodiless = new Set(); // agents drawn without a body (cards): they skip the anchor step (SCENE §6.3)
const observe = (at) => interactionsAt(rec, at, { bodiless });
const overlayOn = () => $('beats').checked;
const reduced = () => $('reduced').checked || osReduced.matches;

// ---------------------------------------------------------------------------------------------------------
// Geometry

function layout() {
  const rect = room.getBoundingClientRect();
  // Hidden (0 px) or too narrow to draw: keep the last geometry. The ResizeObserver calls again when it's shown.
  if (rect.width < MIN_ROOM) return;
  view.dpr = Math.min(2, window.devicePixelRatio || 1);
  view.w = rect.width;
  view.h = rect.height;
  // A narrow room gets smaller cards and a side inset, so a body in the first or last column stays inside.
  view.card = Math.round(Math.min(CARD, Math.max(CARD_MIN, (view.w / FULL_ROOM) * CARD)));
  view.pad = Math.max(0, view.card / 2 + 4 - (view.w / COLS) / 2);
  view.cell = (view.w - 2 * view.pad) / COLS;
  view.depth = view.cell * TILT;
  const usable = view.h - view.cell * 0.3;
  view.top = usable - ROWS * view.depth;
  // Cards don't shrink as fast as the room, so there the floor tilts up until the back row's tag and bubble fit.
  if (view.w < FULL_ROOM) {
    const head = view.card + LABEL + HEADROOM + 2;
    view.top = Math.max(0, (head - (BACK_ROW / ROWS) * usable) / (1 - BACK_ROW / ROWS));
    view.depth = (usable - view.top) / ROWS;
  }
  view.tilt = view.depth / view.cell;
  for (const b of bodies.values()) b.avatar.setAttribute('size', String(view.card));
  for (const c of [floor, overlay]) {
    c.width = Math.round(view.w * view.dpr);
    c.height = Math.round(view.h * view.dpr);
  }
  dirty = true;
}

const toScreen = (p) => [view.pad + p[0] * view.cell, view.top + p[2] * view.depth];
const snapCell = (p) => [Math.floor(p[0]) + 0.5, p[1], Math.floor(p[2]) + 0.5];
/**
 * In a narrow room a metre is less than a card's width, so two bodies in neighbouring cells would hide each other.
 * Draw them side by side: push such a pair apart, less the further apart their rows are. Drawing only.
 */
function spread(list) {
  if (view.cell >= view.card) return;
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const [a, b] = list[i].xy[0] <= list[j].xy[0] ? [list[i], list[j]] : [list[j], list[i]];
      const near = 1 - Math.abs(a.p[2] - b.p[2]);
      const push = ((view.card - (b.xy[0] - a.xy[0])) / 2) * near;
      if (near <= 0 || push <= 0) continue;
      a.xy[0] = Math.max(view.card / 2 + 2, a.xy[0] - push);
      b.xy[0] = Math.min(view.w - view.card / 2 - 2, b.xy[0] + push);
    }
  }
}
const angleOf = (facing) => COMPASS.indexOf(facing) * 45;
const unit = (deg) => {
  const a = (deg * Math.PI) / 180;
  return [Math.cos(a), Math.sin(a) * view.tilt];
};
const TICK_TURN = 150; // ms for the facing tick to turn to a new direction; snapped under reduced motion

function readColors() {
  const cs = getComputedStyle(document.documentElement);
  const v = (name) => cs.getPropertyValue(name).trim();
  colors = { page: v('--page'), ink: v('--ink'), soft: v('--soft'), line: v('--line'), tint: v('--tint'), accent: v('--accent') };
  dirty = true;
}

// ---------------------------------------------------------------------------------------------------------
// Bodies

function makeBody(entry, body) {
  const el = document.createElement('div');
  el.className = body.kind === 'sprite' ? 'body sprite' : 'body';
  // Art with dark marks and no background of its own: the line-art faces, and Disc, whose offline z is dark.
  const ground = /lorelei|open-peeps|minimal-l0/.test(entry.package?.id ?? '');
  if (ground) el.classList.add('ground');
  const avatar = document.createElement('as-avatar');
  avatar.setAttribute('src', body.src);
  avatar.setAttribute('name', plain(entry.name));
  avatar.setAttribute('seed', plain(entry.name));
  avatar.setAttribute('size', String(view.card));
  // The cards come same-origin, from this repository's own packages/ (localPackagePath allows nothing else), so the
  // page trusts them (SPEC §8.2): the component draws its badge only for states the package has no art for, and a
  // package's own ?, ! or z mark is not doubled.
  avatar.setAttribute('trusted', '');
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = plain(entry.name);
  el.append(name, avatar);
  // A card labels itself. A sprite is drawn in the room's canvas, so its label needs an element of its own.
  let image = null;
  if (body.kind === 'sprite') {
    image = document.createElement('span');
    image.className = 'visually-hidden';
    image.setAttribute('role', 'img');
    el.append(image);
  }
  bodiesLayer.append(el);
  return { el, avatar, name, image, body, applied: null, clip: null, clipStart: 0 };
}

/** The expression with its `since` moved onto this page's clock, so TTLs count from where the replay is. */
function localExpression(expression, extra = {}) {
  const e = { ...expression, ...extra };
  if (typeof e.since === 'string') e.since = new Date(Date.now() - (t - at(rec, e.since)) * 1000).toISOString();
  return e;
}

function applyExpressions(exprs, force = false) {
  for (const [id, b] of bodies) {
    const entry = exprs.get(id);
    if (!entry) continue;
    const key = `${entry.t}`;
    if (!force && b.applied === key) continue;
    b.applied = key;
    b.avatar.setExpression(localExpression(entry.expression));
    const state = entry.expression.state;
    b.image?.setAttribute('aria-label', labelFor(b.body.manifest, state, state, b.name.textContent));
  }
  lastApplyWall = Date.now();
}

/**
 * The host's rendering of the semantic `greet` on a card: the component's standard host move (one bob, SPEC §8.2),
 * which it skips under reduced motion or motion="off". This is what SCENE §6.3 asks of a participant without a body.
 */
function greet(b, entry) {
  b.avatar.setExpression(localExpression(entry.expression, { event: 'greet' }));
}

/** One-shot moments while playing forwards: semantic events, and role clips at t0 (with the card fallback). */
function fireMoments(from, to, ixs, exprs) {
  if (!(to > from) || to - from > 1) return;
  for (const f of rec.frames) {
    if (f.t <= from) continue;
    if (f.t > to) break;
    if (f.type === 'org.avatarspec.event') {
      const b = bodies.get(f.agent);
      const entry = exprs.get(f.agent);
      if (!b || !entry || b.body.kind !== 'card') continue;
      b.avatar.setExpression(localExpression(entry.expression, { event: f.data.event }));
    }
  }
  for (const ix of ixs.values()) {
    if (ix.t0 === null || !(ix.t0 > from && ix.t0 <= to)) continue;
    const [first, second] = rolesFor(ix.verb);
    for (const [agent, role] of [[ix.from, first], [ix.to, second]]) {
      const b = bodies.get(agent);
      const entry = exprs.get(agent);
      if (!b || !entry) continue;
      const clip = b.body.kind === 'sprite' ? roleClip(b.body.body.clips, ix.verb, role) : null;
      // No body, or no role clip: the semantic greet at t0 instead (SCENE §5, §6.3).
      if (!clip) greet(b, entry);
    }
  }
}

/**
 * The clip a sprite plays now (SCENE §5): its role clip from t0 (or the greet pair it falls back to), else
 * locomotion while it moves, else its state's clip (a mood's while idle). Under reduced motion there is no walk
 * cycle: a moving body shows its state's pose and steps cell by cell, as a card does.
 */
function spriteClip(b, id, m, part, exprs, rm) {
  const body = b.body.body;
  const clips = body.clips ?? {};
  if (part && part.ix.phase === 'playing') return roleClip(clips, part.ix.verb, part.role) ?? 'locomotion.idle';
  if (m.moving && !rm) return locomotionClip(m.speed, clips, typeof body.runThreshold === 'number' && body.runThreshold > 0 ? body.runThreshold : undefined);
  const e = exprs.get(id)?.expression;
  if (e?.state === 'idle' && e.mood && clips[e.mood]) return e.mood;
  if (e?.state && clips[e.state]) return e.state;
  return clips.idle ? 'idle' : 'locomotion.idle';
}

/** The visitor waves, and the nearest agent close enough waves back. */
function wave() {
  if (!you) return;
  you.stop();
  bodies.get(YOU).waveAt = live;
  const exprs = expressionsAt(rec, t);
  const near = [...bodies.keys()].filter((id) => tracks.has(id) && exprs.get(id)?.expression.state !== 'offline')
    .map((id) => ({ id, p: motionAt(tracks.get(id), t).position })).map((o) => ({ ...o, d: dist(you.position, o.p) }))
    .filter((o) => o.d <= WAVE_REACH).sort((a, b) => a.d - b.d)[0];
  answer = near ? { agent: near.id, at: live + WAVE_BACK } : null;
  if (near) you.face(compassOf(near.p[0] - you.position[0], near.p[2] - you.position[2]));
  $('announce').textContent = near ? `You wave at ${nameOf(near.id)}.` : 'You wave. Nobody is near.';
  dirty = true;
}

function waveBack() {
  const b = bodies.get(answer.agent);
  const entry = expressionsAt(rec, t).get(answer.agent);
  if (b.body.kind === 'sprite') b.waveAt = live;
  else if (entry) greet(b, entry);
  $('announce').textContent = `${nameOf(answer.agent)} waves back.`;
  answer = null;
}

const waving = (b) => b.waveAt !== undefined && live - b.waveAt < WAVE_TIME && Boolean(b.body.body.clips?.[WAVE]);

// The host's attention badge for a sprite (SPEC §8.2): drawn by the page over any package it has not reviewed.
const BADGE = { input: '?', select: '?', approval: '!', auth: '!', alert: '!' };
function badgeText(e) {
  if (!e) return null;
  if (e.state === 'needs-you') return `${BADGE[e.attention] ?? '!'} needs you`;
  if (e.state === 'error') return '! error';
  if (e.state === 'offline') return 'z offline';
  return e.state === 'idle' ? null : e.state;
}

// ---------------------------------------------------------------------------------------------------------
// Drawing

function ctxFor(c) {
  const ctx = c.getContext('2d');
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.clearRect(0, 0, view.w, view.h);
  return ctx;
}

function drawFloor(ctx) {
  const { cell, depth, top } = view;
  // The back wall: a band darker than the floor, no drawn edge.
  ctx.fillStyle = colors.tint;
  ctx.fillRect(0, 0, view.w, top);
  ctx.save();
  ctx.globalAlpha = 0.05;
  ctx.fillStyle = colors.ink;
  ctx.fillRect(0, 0, view.w, top);
  ctx.restore();
  ctx.fillStyle = colors.tint;
  ctx.fillRect(0, top, view.w, ROWS * depth);
  // Dots at the cell corners.
  ctx.fillStyle = colors.line;
  for (let i = 1; i < COLS; i++) {
    for (let j = 1; j < ROWS; j++) {
      ctx.beginPath();
      ctx.arc(view.pad + i * cell, top + j * depth, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function cellOutline(ctx, p) {
  const x = view.pad + Math.floor(p[0]) * view.cell;
  const y = view.top + Math.floor(p[2]) * view.depth;
  ctx.save();
  ctx.strokeStyle = colors.accent;
  ctx.globalAlpha = 0.55;
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + 3, y + 2, view.cell - 6, view.depth - 4);
  ctx.restore();
}

function shadow(ctx, tctx, xy, deg) {
  const rx = view.cell * 0.34;
  const ry = rx * 0.42;
  const [ux, uy] = unit(deg);
  ctx.save();
  ctx.fillStyle = colors.ink;
  ctx.globalAlpha = 0.13;
  ctx.beginPath();
  ctx.ellipse(xy[0] + ux * 3, xy[1] + uy * 3, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // The facing tick: a 7 px triangle inside the shadow, its tip on the rim, so it reads as part of the footprint.
  const a = (deg * Math.PI) / 180;
  const cx = xy[0] + ux * 3;
  const cy = xy[1] + uy * 3;
  const rim = [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  const n = Math.hypot(rim[0] - cx, rim[1] - cy) || 1;
  const dx = (rim[0] - cx) / n;
  const dy = (rim[1] - cy) / n;
  const base = [rim[0] - dx * 7, rim[1] - dy * 7];
  // Drawn on the top layer so a card never hides its own tick.
  tctx.save();
  tctx.fillStyle = colors.soft;
  tctx.beginPath();
  tctx.moveTo(rim[0], rim[1]);
  tctx.lineTo(base[0] - dy * 3.5, base[1] + dx * 3.5);
  tctx.lineTo(base[0] + dy * 3.5, base[1] - dx * 3.5);
  tctx.closePath();
  tctx.fill();
  tctx.restore();
}

/** A line between two cards, from the edge of one to the edge of the other, at the middle of the card. */
function link(ctx, a, b, phase, alpha = 1) {
  const mid = (w) => [w[0], w[1] - view.card / 2 - 2];
  const p = mid(a);
  const q = mid(b);
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const n = Math.hypot(dx, dy);
  const edge = view.card / 2 + 4;
  if (n <= edge * 2) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  // Thin and soft: dotted until both are anchored, solid after.
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = colors.soft;
  if (phase === 'proposed' || phase === 'accepted') ctx.setLineDash([2, 4]);
  ctx.beginPath();
  ctx.moveTo(p[0] + (dx / n) * edge, p[1] + (dy / n) * edge);
  ctx.lineTo(q[0] - (dx / n) * edge, q[1] - (dy / n) * edge);
  ctx.stroke();
  ctx.restore();
}

function ring(ctx, a, b) {
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const half = Math.hypot(b[0] - a[0], (b[1] - a[1]) / view.tilt) / 2;
  const rx = half + view.cell * 0.65;
  // A faint filled ellipse under the pair, a shade darker than the floor.
  ctx.save();
  ctx.fillStyle = colors.line;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.ellipse(mid[0], mid[1], rx, rx * view.tilt, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function glyph(ctx, kind, x, y, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  if (kind === 'greet') {
    // A raised hand: palm, three fingers, thumb.
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.roundRect(x - 3.5, y - 1, 7, 6, 2.5);
    for (const fx of [-2.2, 0, 2.2]) { ctx.moveTo(x + fx, y - 1); ctx.lineTo(x + fx, y - 6); }
    ctx.moveTo(x - 3.5, y + 2);
    ctx.lineTo(x - 6, y - 1);
    ctx.stroke();
  } else if (kind === 'handoff') {
    ctx.strokeRect(x - 6, y - 5, 12, 10);
    ctx.beginPath();
    ctx.moveTo(x, y - 5);
    ctx.lineTo(x, y + 5);
    ctx.moveTo(x - 6, y - 1);
    ctx.lineTo(x + 6, y - 1);
    ctx.stroke();
  } else if (kind === 'celebrate-with') {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 2.6 : 6.5;
      const a = (Math.PI / 5) * i - Math.PI / 2;
      ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'no') {
    ctx.beginPath();
    ctx.moveTo(x - 4, y - 4);
    ctx.lineTo(x + 4, y + 4);
    ctx.moveTo(x + 4, y - 4);
    ctx.lineTo(x - 4, y + 4);
    ctx.stroke();
  }
  ctx.restore();
}

/** A bubble over the point x, y. `aside` moves its box to one side, and the tail then leans back towards the point. */
function bubble(ctx, x, y, aside, kind, { alpha = 1, muted = false } = {}) {
  // A failed beat changes shape as well as colour: an outline bubble with a strike through it.
  const w = BUBBLE;
  const h = 20;
  x += aside;
  const back = (most) => x - Math.max(-most, Math.min(most, aside));
  const tail = back(8), tip = back(16);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = colors.page;
  ctx.strokeStyle = muted ? colors.soft : colors.accent;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h, w, h, 7);
  ctx.moveTo(tail - 4, y);
  ctx.lineTo(tip, y + 6);
  ctx.lineTo(tail + 4, y);
  ctx.fill();
  ctx.stroke();
  // Cover the seam between the box and the tail.
  ctx.fillRect(tail - 3, y - 1.5, 6, 2.5);
  glyph(ctx, kind, x, y - h / 2, muted ? colors.soft : colors.ink);
  if (muted) {
    ctx.strokeStyle = colors.soft;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x - w / 2 + 4, y - 3);
    ctx.lineTo(x + w / 2 - 4, y - h + 3);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * A state chip with its bottom edge at y, centred on x. With `beside`, it goes next to a name tag of that width
 * instead: on the left, on the right when the room's edge or one of the `others` (screen positions) is there, or
 * above the tag when both sides are taken, or below the `feet`. Returns how far up it went, so a bubble can clear it.
 */
function chip(ctx, x, y, state, beside = null, others = [], feet = y) {
  const text = state;
  let up = 0;
  ctx.save();
  ctx.font = '500 12px system-ui, sans-serif';
  const w = ctx.measureText(text).width + 12;
  if (beside !== null) {
    const off = beside / 2 + 3 + w / 2;
    const free = (cx, cy = y) => cx - w / 2 >= 2 && cx + w / 2 <= view.w - 2 && !others.some(([ox, oy]) =>
      Math.abs(ox - cx) < (view.card + w) / 2 && cy > oy - view.card - LABEL - 2 && cy - 16 < oy);
    if (free(x - off)) x -= off;
    else if (free(x + off)) x += off;
    else {
      const aside = [0, 4, -4, 8, -8, 12, -12, 16, -16, 20, -20, 24, -24], clear = (cy) => aside.find((d) => free(x + d, cy)); // clear of a neighbour
      const over = clear(y - LABEL), under = feet + 28;
      if (over === undefined && under <= view.h && clear(under) !== undefined) { x += clear(under); y = under; } else { up = LABEL; y -= up; x += over ?? 0; }
    }
  }
  x = Math.min(view.w - w / 2 - 2, Math.max(w / 2 + 2, x));
  ctx.fillStyle = colors.page;
  ctx.strokeStyle = colors.line;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - 16, w, 16, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = colors.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y - 8);
  ctx.restore();
  return up;
}

// ---------------------------------------------------------------------------------------------------------
// The frame

function render() {
  const ixs = observe(t);
  const exprs = expressionsAt(rec, t);
  const rm = reduced();
  const going = playing && t > prevT;
  const nowWall = performance.now();
  const dtWall = lastRenderWall === null ? 1000 : nowWall - lastRenderWall;
  lastRenderWall = nowWall;
  let turning = false;
  if (going) fireMoments(prevT, t, ixs, exprs);
  applyExpressions(exprs, !playing && Date.now() - lastApplyWall > 5000);

  const fctx = ctxFor(floor);
  const octx = ctxFor(overlay);
  drawFloor(fctx);

  const where = new Map();
  for (const [id, b] of bodies) {
    const tr = tracks.get(id);
    if (!tr) continue;
    const m = motionAt(tr, t);
    const p = rm ? snapCell(m.position) : m.position;
    const xy = toScreen(p);
    where.set(id, { id, xy, m, p, facing: facingAt(tr, t) });
  }
  if (you) {
    const p = rm ? snapCell(you.position) : you.position;
    where.set(YOU, { id: YOU, xy: toScreen(p), m: you, p, facing: you.facing, side: you.side });
  }

  spread([...where.values()]);

  // Destination cells while a pair walks over, links, conversation rings.
  for (const ix of ixs.values()) {
    const a = where.get(ix.from);
    const b = where.get(ix.to);
    if (!a || !b) continue;
    if (overlayOn() && ix.phase === 'accepted') for (const w of [a, b]) if (w.m.path && !w.m.arrived) cellOutline(fctx, w.m.path.waypoints[w.m.path.waypoints.length - 1]);
    if (overlayOn()) {
      if (isLive(ix)) link(octx, a.xy, b.xy, ix.phase === 'scheduled' || ix.phase === 'playing' ? 'anchored' : ix.phase);
      else if (ix.phase === 'timed-out' || ix.phase === 'declined') {
        const left = failedAlpha(t - ix.beats[ix.beats.length - 1].t, rm);
        if (left > 0) link(octx, a.xy, b.xy, 'proposed', left);
      }
    }
    const ca = conversationAt(tracks.get(ix.from), t);
    const cb = conversationAt(tracks.get(ix.to), t);
    if (ca?.status === 'participating' && cb?.status === 'participating' && ca.id === cb.id && dist(a.p, b.p) <= CONVERSATION_DISTANCE + 1e-6) ring(fctx, a.xy, b.xy);
  }

  // From the back of the room to the front, so a sprite further back is drawn first.
  for (const w of [...where.values()].sort((a, b) => a.p[2] - b.p[2])) {
    const { id } = w;
    const b = bodies.get(id);
    const goal = angleOf(w.facing);
    if (rm || b.tickAngle === undefined) b.tickAngle = goal;
    else {
      const diff = ((goal - b.tickAngle + 540) % 360) - 180;
      const step = dtWall >= TICK_TURN ? diff : diff * Math.min(1, (dtWall / TICK_TURN) * 3);
      b.tickAngle = Math.abs(diff) < 0.5 ? goal : b.tickAngle + step;
      if (b.tickAngle !== goal) turning = true;
    }
    shadow(fctx, octx, w.xy, b.tickAngle);
    // Gaze: a short dotted ray toward the agent this body looks at.
    const gaze = tracks.has(id) ? gazeAt(tracks.get(id), t) : null;
    const target = typeof gaze?.target === 'string' && gaze.target.startsWith('agent:') ? where.get(gaze.target.slice(6)) : null;
    if (target && !(overlayOn() && partOf(ixs, id))) {
      const head = [w.xy[0], w.xy[1] - view.card * 0.55];
      const dx = target.xy[0] - w.xy[0];
      const dy = target.xy[1] - w.xy[1];
      const n = Math.hypot(dx, dy) || 1;
      octx.save();
      octx.strokeStyle = colors.soft;
      octx.setLineDash([2, 3]);
      octx.lineWidth = 1.5;
      octx.beginPath();
      octx.moveTo(head[0] + (dx / n) * 30, head[1] + (dy / n) * 30);
      octx.lineTo(head[0] + (dx / n) * 48, head[1] + (dy / n) * 48);
      octx.stroke();
      octx.restore();
    }
    if (b.body.kind === 'card') {
      b.el.style.transform = `translate(${(w.xy[0] - 36).toFixed(1)}px, ${(w.xy[1] - view.card - LABEL - 2).toFixed(1)}px)`;
      b.el.style.zIndex = String(Math.round(w.p[2] * 100));
    } else {
      const part = partOf(ixs, id);
      const waves = waving(b) && part?.ix.phase !== 'playing';
      const clip = waves ? WAVE : spriteClip(b, id, w.m, part, exprs, rm);
      // A wave of the visitor's making, like everything the visitor does, runs on the page's clock.
      const now = waves || id === YOU ? live : t;
      // The clip's own clock. A walk or run cycle advances with the body's speed over the speed it was drawn for
      // (clamped), so feet don't slide; other clips run in replay time. A jump in the replay restarts it.
      const dt = now - (b.lastT ?? now);
      b.lastT = now;
      if (clip !== b.clip) {
        if (b.clip && b.lastFr && !rm) b.prev = { fr: b.lastFr, at: now };
        b.clip = clip;
        b.clipStart = now;
        b.phase = 0;
      } else if (dt < 0 || dt > 0.5) b.phase = now - b.clipStart;
      else {
        const nominal = clip === 'locomotion.run' ? RUN_SPEED : clip === 'locomotion.walk' ? WALK_SPEED : 0;
        b.phase += nominal ? dt * Math.min(2, Math.max(0.5, w.m.speed / nominal)) : dt;
      }
      const loop = !clip.startsWith('interact.');
      // A body drawn from the side alone keeps the side it last faced while it walks up or down the room.
      const facing = b.body.body.directions === 2 && w.side ? w.side : w.facing;
      const fr = spriteFrame(b.body.atlas, b.body.body, clip, facing, rm ? 0 : b.phase, { loop })
        ?? spriteFrame(b.body.atlas, b.body.body, 'locomotion.idle', facing, 0);
      const tall = Math.max(CARD_MIN, view.cell * 1.3);
      let top = w.xy[1] - tall;
      // The cards lie over the floor's canvas. In front of one, and behind none, a sprite goes on the canvas above them.
      const beside = [...where.values()].filter((o) => bodies.get(o.id).body.kind === 'card' && Math.abs(o.xy[0] - w.xy[0]) < view.card && Math.abs(o.xy[1] - w.xy[1]) < tall + LABEL);
      const ctx = beside.length && beside.every((o) => o.p[2] < w.p[2]) ? octx : fctx;
      const draw = (f, alpha) => {
        const scale = tall / f.frame.h;
        const dw = f.frame.w * scale;
        const dh = f.frame.h * scale;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.imageSmoothingEnabled = false;
        ctx.translate(w.xy[0], w.xy[1] + 2);
        if (f.flip) ctx.scale(-1, 1);
        ctx.drawImage(b.body.image, f.frame.x, f.frame.y, f.frame.w, f.frame.h, -dw / 2, -dh, dw, dh);
        ctx.restore();
        return dh;
      };
      // A clip change cross-fades over CLIP_FADE (none under reduced motion).
      const k = b.prev && !rm ? (now - b.prev.at) / CLIP_FADE : 1;
      if (b.prev && k >= 0 && k < 1) { draw(b.prev.fr, 1 - k); turning = true; } else b.prev = null;
      if (fr) {
        top = w.xy[1] + 2 - draw(fr, Math.min(1, Math.max(0, k)));
        b.lastFr = fr;
      }
      const label = badgeText(exprs.get(id)?.expression);
      // In a narrow room a chip at the sprite's shoulder would cover its face, so it goes up beside the name tag.
      b.up = 0;
      if (label && view.w < FULL_ROOM) {
        const others = [...where.values()].filter((o) => o.id !== id).map((o) => o.xy);
        b.up = chip(octx, w.xy[0], top - 5, label, b.name.offsetWidth, others, w.xy[1]);
      } else if (label) chip(octx, w.xy[0] + view.cell * 0.55, top + 18, label);
      b.el.style.transform = `translate(${(w.xy[0] - 36).toFixed(1)}px, ${Math.max(2, top - LABEL - 2).toFixed(1)}px)`; // at the back wall the tag stays in the room
      b.el.style.zIndex = String(Math.round(w.p[2] * 100));
      b.top = top;
    }
  }

  // The beats as visible moments (SCENE §6.2). This is the demo's annotation of the protocol; a host's observers
  // draw only the bodies (and, for bodiless participants, nothing beyond the greet), so it can be switched off.
  for (const ix of overlayOn() ? ixs.values() : []) {
    const a = where.get(ix.from);
    const b = where.get(ix.to);
    if (!a || !b) continue;
    const headOf = (id, w) => (bodies.get(id)?.body.kind === 'sprite' && bodies.get(id).top !== undefined ? bodies.get(id).top : w.xy[1] - view.card);
    const above = (w) => {
      const [x, y] = [w.xy[0], headOf(w.id, w) - LABEL - 8 - (bodies.get(w.id)?.up ?? 0)];
      // Beside another body the bubble moves just far enough to the free side to leave that body's face clear.
      const reach = (view.card + BUBBLE) / 2;
      // Just above or below a face it needs less room the further off it is, so it glides back instead of jumping.
      const near = (o) => 1 - Math.max(0, headOf(o.id, o) - y - 6, y - 20 - o.xy[1]) / 8;
      const faces = [...where.values()].filter((o) => o.id !== w.id && near(o) > 0).map((o) => [o.xy[0] - x, reach * near(o)]);
      const free = (d) => x + d - BUBBLE / 2 >= 2 && x + d + BUBBLE / 2 <= view.w - 2 && faces.every(([f, room]) => Math.abs(f - d) >= room - 1e-6);
      const moves = [0, ...faces.flatMap(([f, room]) => [f - room, f + room])].filter((d) => Math.abs(d) <= reach && free(d));
      return [x, y, moves.sort((p, q) => Math.abs(p) - Math.abs(q))[0] ?? 0];
    };
    if (ix.phase === 'proposed' || ix.phase === 'accepted' || ix.phase === 'anchored' || ix.phase === 'scheduled') {
      bubble(octx, ...above(a), ix.verb);
    } else if (ix.phase === 'playing') {
      const k = Math.min(1, Math.max(0, (t - ix.t0) / ix.duration));
      if (ix.verb === 'handoff') {
        const from = above(a);
        const to = above(b);
        // The parcel slides along the line in 300 ms, ease-in-out, then rests over the receiver.
        const s3 = Math.min(1, Math.max(0, (t - ix.t0) / 0.3));
        const e = rm ? 1 : s3 < 0.5 ? 2 * s3 * s3 : 1 - (-2 * s3 + 2) ** 2 / 2;
        bubble(octx, ...from.map((v, i) => v + (to[i] - v) * e), 'handoff');
      } else {
        bubble(octx, ...above(a), ix.verb);
        bubble(octx, ...above(b), ix.verb);
      }
    } else if (ix.phase === 'timed-out' || ix.phase === 'declined') {
      const end = ix.beats[ix.beats.length - 1].t;
      const left = failedAlpha(t - end, rm);
      if (left > 0) bubble(octx, ...above(a), ix.verb, { alpha: left, muted: true });
    } else if (ix.phase === 'aborted') {
      const left = failedAlpha(t - ix.abortedAt, rm);
      const who = where.get(ix.beats[ix.beats.length - 1].agent) ?? a;
      if (left > 0) bubble(octx, ...above(who), 'no', { alpha: left, muted: true });
    }
  }

  updateLog();
  scrub.value = String(t);
  clock.value = `${t.toFixed(1)} / ${rec.duration.toFixed(1)} s`;
  const running = [...ixs.values()].filter(isLive);
  say(running.length
    ? running.map((ix) => `${nameOf(ix.from)} → ${nameOf(ix.to)}: ${plain(ix.verb)}, ${ix.phase}`).join(' · ')
    : playing ? 'Playing.' : 'Paused.');
  prevT = t;
  dirty = turning || [...bodies.values()].some((b) => waving(b));
}

/** The playback line, written only when it changes: render() runs every frame. */
function say(text) {
  if (statusEl.textContent !== text) statusEl.textContent = text;
}

// ---------------------------------------------------------------------------------------------------------
// The event log

// Log items: every frame, plus the beats an observer derives from the clock (a timed-out proposal, a body
// anchored where it stands), which arrive as no frame.
let logItems = [];
const OBSERVED = {
  'timed-out': 'no answer by the deadline: declined',
  'anchor-timeout': 'not anchored after 5 s: runs where it stands',
  'skips-anchor': 'no body, greet at t0',
  refused: 'message out of order: interaction refused',
};

function buildLogItems() {
  const items = rec.frames.map((f, i) => ({ t: f.t, order: i, kind: f.type.replace('org.avatarspec.', ''), text: describe(f, nameOf), ix: f.type.includes('.interaction.'), pose: f.type.endsWith('.scene.pose') }));
  for (const ix of observe(rec.duration + 1).values()) {
    // One line per derived beat and moment: two participants that skip the anchor together read as one line.
    const groups = new Map();
    for (const b of ix.beats) {
      if (!OBSERVED[b.beat]) continue;
      const key = `${b.beat}@${b.t}`;
      if (!groups.has(key)) groups.set(key, { t: b.t, beat: b.beat, who: [] });
      groups.get(key).who.push(b.agent ? nameOf(b.agent) : 'host');
    }
    for (const g of groups.values()) {
      items.push({ t: g.t, order: rec.frames.length, kind: 'observer', text: `${g.who.join(' + ')}: ${OBSERVED[g.beat]} (${plain(ix.verb)})`, ix: true, pose: false });
    }
  }
  logItems = items.sort((a, b) => a.t - b.t || a.order - b.order);
}

function entry(item) {
  const li = document.createElement('li');
  if (item.ix) li.className = 'ix';
  const time = document.createElement('time');
  time.textContent = `${item.t.toFixed(1)} s`;
  const text = document.createElement('span');
  text.textContent = plain(item.text);
  const type = document.createElement('span');
  type.className = 'type';
  type.textContent = item.kind;
  text.append(type);
  li.append(time, text);
  return li;
}

function updateLog() {
  const shown = (item) => $('poses').checked || !item.pose;
  let upTo = 0;
  while (upTo < logItems.length && logItems[upTo].t <= t) upTo++;
  if (upTo === logCount) return;
  if (upTo < logCount) { logEl.replaceChildren(); logCount = Math.max(0, upTo - LOG_MAX * 3); }
  const frag = document.createDocumentFragment();
  let beat = null;
  for (let i = logCount; i < upTo; i++) {
    if (shown(logItems[i])) frag.append(entry(logItems[i]));
    if (logItems[i].ix) beat = logItems[i];
  }
  // The live region speaks beats only, and only while playing forwards; never every frame.
  if (beat && playing && upTo > logCount && upTo - logCount < 20 && beat.text !== announced) {
    announced = beat.text;
    $('announce').textContent = beat.text;
  }
  logEl.querySelector('.now')?.classList.remove('now');
  logEl.append(frag);
  while (logEl.children.length > LOG_MAX) logEl.firstElementChild.remove();
  logEl.lastElementChild?.classList.add('now');
  logEl.scrollTop = logEl.scrollHeight;
  logCount = upTo;
}

function rebuildLog() {
  logEl.replaceChildren();
  logCount = 0;
  dirty = true;
}

// ---------------------------------------------------------------------------------------------------------
// Controls and clock

function setPlaying(on) {
  if (on && t >= rec.duration) { t = 0; rebuildLog(); }
  playing = on;
  lastNow = null;
  playBtn.textContent = on ? 'Pause' : 'Play';
  dirty = true;
}

function seek(to) {
  const next = Math.min(rec.duration, Math.max(0, to));
  if (next < t) rebuildLog();
  t = next;
  prevT = next; // a seek fires no one-shots
  for (const b of bodies.values()) b.applied = null;
  dirty = true;
}

/** The visitor's body, and whoever waves back: on the page's clock, whether or not the recording plays. */
function tickLive(now) {
  const dt = lastTick === null ? 0 : Math.min(0.05, (now - lastTick) / 1000);
  lastTick = now;
  live += dt;
  if (!you || !dt) return;
  const [x, , z] = you.position;
  const others = [...bodies.keys()].filter((id) => tracks.has(id)).map((id) => motionAt(tracks.get(id), t).position);
  const wasMoving = you.moving;
  if (you.step(dt, others) || wasMoving || you.position[0] !== x || you.position[2] !== z) dirty = true;
  if (you.moving) bodies.get(YOU).waveAt = undefined;
  if (answer && live >= answer.at) { waveBack(); dirty = true; }
}

function tick(now) {
  tickLive(now);
  if (playing) {
    if (lastNow !== null) t = Math.min(rec.duration, t + ((now - lastNow) / 1000) * speed);
    lastNow = now;
    if (t >= rec.duration) setPlaying(false);
    dirty = true;
  }
  if (dirty) render();
  requestAnimationFrame(tick);
}

function addTicks() {
  const ticks = $('ticks');
  const all = observe(rec.duration + 1);
  for (const ix of all.values()) {
    for (const beat of ix.beats) {
      if (!['proposed', 'started', 'timed-out', 'aborted', 'declined'].includes(beat.beat)) continue;
      const s = document.createElement('span');
      s.className = beat.beat === 'started' ? 'tick start' : beat.beat === 'proposed' ? 'tick' : 'tick fail';
      s.style.left = `${(beat.t / rec.duration) * 100}%`;
      s.title = `${beat.t.toFixed(1)} s: ${ix.verb} ${beat.beat}`;
      ticks.append(s);
    }
  }
}

function syncMotion() {
  const rm = reduced();
  for (const b of bodies.values()) b.avatar.setAttribute('motion', rm ? 'off' : 'on');
  dirty = true;
}

function wire() {
  playBtn.addEventListener('click', () => setPlaying(!playing));
  scrub.addEventListener('input', () => seek(Number(scrub.value)));
  $('speed').addEventListener('change', (e) => { speed = Number(e.target.value) || 1; });
  $('reduced').addEventListener('change', syncMotion);
  osReduced.addEventListener('change', () => { $('reduced').disabled = osReduced.matches; if (osReduced.matches) $('reduced').checked = true; syncMotion(); });
  // The theme belongs to the page around the demo, or to the system: this script never sets it. It only reads the
  // colours again when [data-theme] or the system's colour scheme changes.
  new MutationObserver(readColors).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  colorScheme.addEventListener('change', readColors);
  $('poses').addEventListener('change', rebuildLog);
  $('beats').addEventListener('change', () => { dirty = true; });
  // In the room the keys steer the visitor, and Space plays and pauses. On the controls Space does the same, and arrows
  // scrub 1 s, with Shift 5 s. Everywhere else the page keeps its own keys, and controls that own those keys keep them.
  steer(room, { onchange: (way) => you?.point(way), actions: { Space: () => setPlaying(!playing), KeyE: wave } });
  room.addEventListener('click', (e) => {
    const r = floor.getBoundingClientRect();
    you?.go((e.clientX - r.left - view.pad) / view.cell, (e.clientY - r.top - view.top) / view.depth);
  });
  $('wave').addEventListener('click', wave);
  const onKey = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const el = e.target;
    const tag = el && el.tagName;
    if (e.key === ' ' && !['BUTTON', 'SELECT', 'A', 'TEXTAREA'].includes(tag) && !(tag === 'INPUT' && el.type === 'checkbox')) {
      e.preventDefault();
      setPlaying(!playing);
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && tag !== 'SELECT') {
      e.preventDefault();
      seek(t + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 5 : 1));
    }
  };
  $('controls').addEventListener('keydown', onKey);
  new ResizeObserver(layout).observe(room);
  document.addEventListener('as-error', (e) => console.warn('as-error', e.target.getAttribute('src'), e.detail), true);
}

function fail(text) {
  loadEl.classList.add('failed');
  loadEl.textContent = text;
}

async function init() {
  if (osReduced.matches) { $('reduced').checked = true; $('reduced').disabled = true; }
  readColors();
  const recordingUrl = new URL('recording.ndjson', location.href);
  try {
    const res = await fetch(recordingUrl, { credentials: 'same-origin', mode: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error(`${res.status}`);
    rec = parseRecording(new TextDecoder().decode(await readCapped(res, MAX_RECORDING_BYTES)));
  } catch (err) {
    console.error('Scene demo: the recording did not load.', err);
    fail('The recording didn’t load. Reload the page to try again.');
    return;
  }
  // A recording with any invalid frame, or one that breaks the timing rules, is refused whole.
  const problems = [...rec.dropped, ...lintRecording(rec)];
  if (problems.length) {
    console.warn('recording refused', problems);
    fail('This recording is broken and can’t play. The browser console has details.');
    return;
  }
  tracks = buildTracks(rec).agents;
  roster = rosterOf(rec);
  // Only the site's own sample packages are fetched; any other package URL leaves that agent out.
  const [yours, ...loaded] = await Promise.all([loadBody(YOUR_PACKAGE), ...roster.map((r) => {
    const path = localPackagePath(r.package?.url);
    if (!path) { console.warn('package not loaded', r.agent); return null; }
    return loadBody(path);
  })]);
  roster.forEach((r, i) => { if (loaded[i]) bodies.set(r.agent, makeBody(r, loaded[i])); });
  if (yours?.kind === 'sprite') {
    const b = makeBody({ name: 'You' }, yours);
    b.el.classList.add('you');
    b.image.setAttribute('aria-label', 'You');
    bodies.set(YOU, b);
    you = createWalker({ ...YOUR_PLACE, cols: COLS, rows: ROWS });
  } else $('steer').hidden = true; // the recording still plays
  // Whether a participant has a body is the stream's fact (the package level its snapshot declares), not what this page
  // managed to draw: a sprite that fell back to a card still anchors, because its host anchors it.
  bodiless = bodilessOf(rec);
  scrub.max = String(rec.duration);
  buildLogItems();
  addTicks();
  wire();
  layout();
  syncMotion();
  loadEl.textContent = '';
  // Not a live region: the button's name says whether it plays, and #announce speaks each beat once.
  say('Paused.');
  $('controls').disabled = false;
  $('poses').disabled = false;
  $('wave').disabled = false;
  requestAnimationFrame(tick);
}

init();
