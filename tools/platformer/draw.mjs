// Draws Pocket, the character of the platformer example, and writes its two packages into demo/platformer/characters/.
//
//   node tools/platformer/draw.mjs            writes both packages
//   node tools/platformer/draw.mjs --check    writes nothing; exits 1 if the files in the repository differ
//
// Pocket is drawn here, pixel by pixel, by code in this file: no picture is copied or traced from anywhere, and the
// result is CC0 1.0. There are two packages of the same character, to show the two ways a side-scroller can face left:
//
//   pocket           drawn facing right only; `mirror: "horizontal"` lets a host flip it to face left
//   pocket-courier   carries a satchel on its left hip, so left and right are different pictures: both are drawn,
//                    and `mirror` is "none"
//
// Each frame is 48 × 48 art pixels, stored four times larger (192 × 192) so a host that smooths when it scales still
// shows hard edges. The sheet, the atlas, the stills, the loops and avatar.json all come from the same frames.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { apng, png, read } from './png.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const OUT = 'demo/platformer/characters';

export const ART = 48; // art px on a side
export const SCALE = 4; // sheet px per art px
export const CELL = ART * SCALE;
export const COLUMNS = 10; // frames across the sheet
export const FPS = 12;
const PORTRAIT = { x: 8, y: 0, side: 32 }; // the part of a frame a still shows: head and shoulders

// ---------- colours ----------

const rgb = (hex) => ((parseInt(hex.slice(1), 16) << 8) | 0xff) >>> 0;
const C = {
  line: rgb('#23213a'),
  body: rgb('#f2894b'), bodyDark: rgb('#d5652f'), bodyLight: rgb('#ffb27a'),
  shell: rgb('#f7efe2'), shellDark: rgb('#d8c9b4'),
  visor: rgb('#2b2f55'), visorOff: rgb('#1c1d30'), visorLight: rgb('#454c86'),
  eye: rgb('#8ff2e0'), eyeDim: rgb('#55708a'), bad: rgb('#ff6b6b'),
  leg: rgb('#4a4c78'), foot: rgb('#d5652f'),
  tip: rgb('#ff5d5d'), glow: rgb('#ffd166'),
  bag: rgb('#2e9c8f'), bagDark: rgb('#1f7368'), paper: rgb('#ffffff'),
};

// ---------- a small pixel canvas ----------

// Every picture is drawn this many art px lower than the numbers below say, so the outline of the highest thing drawn
// (the antenna's bulb, at its highest) is inside the frame. The ground line is then at row 46 (FEET in render.js).
export const DROP = 1;

function grid() {
  const px = new Uint32Array(ART * ART);
  const inside = (x, y) => x >= 0 && y >= 0 && x < ART && y < ART;
  const g = {
    px,
    dot(x, y, c) { if (inside(x, y + DROP)) px[(y + DROP) * ART + x] = c; },
    rect(x0, y0, x1, y1, c) { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) g.dot(x, y, c); },
    /** A rectangle with its corners rounded off by r pixels. */
    round(x0, y0, x1, y1, r, c) {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const dx = x < x0 + r ? x0 + r - x : x > x1 - r ? x - (x1 - r) : 0;
        const dy = y < y0 + r ? y0 + r - y : y > y1 - r ? y - (y1 - r) : 0;
        if ((dx - 0.5) * (dx - 0.5) + (dy - 0.5) * (dy - 0.5) <= r * r || !dx || !dy) g.dot(x, y, c);
      }
    },
    /** A line `thick` pixels wide (1 or 3), in whole steps, so it never depends on rounding a fraction. */
    line(x0, y0, x1, y1, thick, c) {
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
      for (let i = 0; i <= steps; i++) {
        const x = x0 + Math.trunc(((x1 - x0) * i * 2 + steps) / (steps * 2));
        const y = y0 + Math.trunc(((y1 - y0) * i * 2 + steps) / (steps * 2));
        if (thick === 1) g.dot(x, y, c);
        else g.rect(x - 1, y - 1, x + 1, y + 1, c);
      }
    },
    /** Draws one part on its own layer, then lays it over the picture with a dark line around it. */
    part(draw) {
      const layer = grid();
      draw(layer);
      for (let y = 0; y < ART; y++) for (let x = 0; x < ART; x++) {
        const i = y * ART + x;
        if (layer.px[i]) { px[i] = layer.px[i]; continue; }
        const near = (dx, dy) => inside(x + dx, y + dy) && layer.px[(y + dy) * ART + x + dx];
        if (near(1, 0) || near(-1, 0) || near(0, 1) || near(0, -1)) px[i] = C.line;
      }
    },
    flip() {
      for (let y = 0; y < ART; y++) px.subarray(y * ART, (y + 1) * ART).reverse();
    },
  };
  return g;
}

// ---------- Pocket ----------

const REST = {
  by: 0, // body and head, px lower than standing
  hy: 0, hx: 0, // head, px lower and further forward than the body
  feet: [{ x: 0, lift: 0 }, { x: 0, lift: 0 }], // far foot, near foot: px forward and px off the ground
  arms: [{ x: 1, y: 6 }, { x: -1, y: 7 }], // far hand, near hand: px forward of and below the shoulder
  eyes: 'open', mouth: null,
  ant: { x: 0, y: 0 }, tip: 'tip', // the antenna's end, px forward and lower; its colour
  visor: 'visor', ear: 'body',
  marks: null, // the package's own marks, drawn last, in the upper half (SPEC.md §7.5)
  signs: null, // marks that must not be flipped with the picture, such as a letter
};

/**
 * One picture of Pocket on a new grid. It is drawn facing right; for `facing` 'w' the finished picture is flipped.
 * `prop` 'satchel' adds the bag: on the far hip when facing right (only its strap and a corner show), on the near hip
 * when facing left. That is why the courier's left is not a flipped right.
 */
function pocket(pose, { prop = null, facing = 'e', signs = true } = {}) {
  const p = { ...REST, ...pose };
  const g = grid();
  const by = p.by;
  const hy = by + p.hy;
  const hx = p.hx;
  const satchel = prop === 'satchel';
  const near = satchel && facing === 'w'; // the side with the bag faces us

  const shoulder = [{ x: 27, y: 28 + by }, { x: 22, y: 28 + by }];
  const hip = [{ x: 21, y: 38 + by }, { x: 26, y: 38 + by }];
  const foot = (i) => ({ x: (i ? 27 : 21) + p.feet[i].x, y: 44 - p.feet[i].lift });
  const arm = (i, colour) => g.part((l) => {
    const s = shoulder[i];
    const h = { x: s.x + p.arms[i].x, y: s.y + p.arms[i].y };
    l.line(s.x, s.y, h.x, h.y, 3, colour);
    l.rect(h.x - 1, h.y - 1, h.x + 1, h.y + 1, C.shell); // a glove
  });
  const leg = (i) => {
    const f = foot(i);
    g.part((l) => l.line(hip[i].x, hip[i].y, f.x, Math.min(f.y - 3, 41), 3, C.leg));
  };
  const shoe = (i) => {
    const f = foot(i);
    g.part((l) => { l.round(f.x - 3, f.y - 2, f.x + 4, f.y, 1, C.foot); l.rect(f.x - 2, f.y - 2, f.x + 3, f.y - 2, C.bodyLight); });
  };

  // Behind the body: the far arm, the far leg, and the corner of a bag worn on the far hip.
  arm(0, C.bodyDark);
  leg(0);
  shoe(0);
  if (satchel && !near) g.part((l) => l.round(11, 31 + by, 17, 38 + by, 2, C.bagDark));
  leg(1);

  // The body, with the pocket it is named for.
  g.part((l) => {
    l.round(16, 25 + by, 31, 37 + by, 4, C.body);
    l.rect(18, 36 + by, 29, 37 + by, C.bodyDark);
    l.rect(16, 33 + by, 17, 35 + by, C.bodyDark);
    l.rect(19, 26 + by, 27, 26 + by, C.bodyLight);
    l.rect(24, 29 + by, 29, 29 + by, C.bodyDark);
    l.rect(24, 30 + by, 24, 33 + by, C.bodyDark);
    l.rect(29, 30 + by, 29, 33 + by, C.bodyDark);
    l.rect(25, 34 + by, 28, 34 + by, C.bodyDark);
  });
  shoe(1);

  // The bag and its strap.
  if (satchel && !near) g.line(28, 25 + by, 17, 36 + by, 1, C.bagDark);
  if (satchel && !near) g.line(29, 25 + by, 18, 36 + by, 1, C.bag);
  if (near) {
    g.line(26, 25 + by, 20, 31 + by, 1, C.bagDark);
    g.line(27, 25 + by, 21, 31 + by, 1, C.bag);
    g.part((l) => { l.rect(13, 27 + by, 18, 31 + by, C.paper); l.rect(15, 28 + by, 16, 29 + by, C.tip); }); // a letter, sticking out
    g.part((l) => {
      l.round(11, 31 + by, 22, 40 + by, 2, C.bag);
      l.round(11, 31 + by, 22, 34 + by, 2, C.shell);
      l.rect(12, 39 + by, 21, 40 + by, C.bagDark);
      l.rect(16, 35 + by, 17, 36 + by, C.glow);
    });
  }
  const raised = (i) => p.arms[i].y < 0; // a raised hand is in front of the head, not behind it
  if (!raised(1)) arm(1, C.body);

  // The neck, the antenna, then the head over both.
  g.rect(21, 23 + hy, 26, 24 + by, C.leg);
  const end = { x: 15 + hx + p.ant.x, y: 2 + hy + p.ant.y };
  g.line(18 + hx, 6 + hy, end.x, end.y, 1, C.line);
  g.part((l) => { l.rect(end.x - 1, end.y - 1, end.x + 1, end.y + 1, C[p.tip]); });
  g.part((l) => {
    l.round(12 + hx, 6 + hy, 33 + hx, 23 + hy, 6, C.shell);
    l.round(13 + hx, 21 + hy, 32 + hx, 23 + hy, 2, C.shellDark);
    l.rect(12 + hx, 12 + hy, 12 + hx, 18 + hy, C.shellDark);
  });
  g.part((l) => l.round(14 + hx, 13 + hy, 16 + hx, 16 + hy, 1, C[p.ear]));
  g.round(19 + hx, 10 + hy, 31 + hx, 19 + hy, 3, C[p.visor]);
  if (p.visor === 'visor') g.rect(21 + hx, 11 + hy, 24 + hx, 11 + hy, C.visorLight);

  // The face on the visor.
  for (const ex of [23 + hx, 28 + hx]) {
    const ey = 12 + hy;
    if (p.eyes === 'open') g.rect(ex, ey, ex + 1, ey + 3, C.eye);
    if (p.eyes === 'wide') g.rect(ex, ey - 1, ex + 1, ey + 3, C.eye);
    if (p.eyes === 'up') g.rect(ex, ey - 1, ex + 1, ey + 1, C.eye);
    if (p.eyes === 'narrow') g.rect(ex - 1, ey + 1, ex + 1, ey + 2, C.eye);
    if (p.eyes === 'closed') g.rect(ex - 1, ey + 2, ex + 1, ey + 2, C.eye);
    if (p.eyes === 'happy') { g.dot(ex - 1, ey + 2, C.eye); g.rect(ex, ey + 1, ex + 1, ey + 1, C.eye); g.dot(ex + 2, ey + 2, C.eye); }
    if (p.eyes === 'cross') { for (const [dx, dy] of [[-1, 0], [1, 0], [0, 1], [-1, 2], [1, 2]]) g.dot(ex + dx, ey + dy, C.bad); }
    if (p.eyes === 'off') g.rect(ex - 1, ey + 2, ex + 1, ey + 2, C.eyeDim);
  }
  if (p.mouth === 'open') g.rect(25 + hx, 17 + hy, 27 + hx, 18 + hy, C.eye);
  if (p.mouth === 'shut') g.rect(25 + hx, 18 + hy, 27 + hx, 18 + hy, C.eye);

  if (raised(1)) arm(1, C.body);

  if (p.marks) p.marks(g, { hx, hy });
  if (facing === 'w') g.flip();
  if (p.signs && signs) p.signs(g, (x, w) => (facing === 'w' ? ART - x - w : x));
  return g.px;
}

// ---------- the poses of every clip ----------

const foot = (x, lift = 0) => ({ x, lift });
const hand = (x, y) => ({ x, y });
const dots = (n) => (g) => [[36, 7], [40, 4], [44, 1]].slice(0, n).forEach(([x, y]) => g.part((l) => l.rect(x, y, x + 1, y + 1, C.shell)));
const spark = (n) => (g, { hx, hy }) => (n ? [[8, 1], [10, 4], [7, 6]] : [[10, 0], [7, 3], [11, 6]]).forEach(([x, y]) => g.dot(x + hx, y + hy, C.glow));
const zed = (big) => (g, at) => {
  const z = (x, y, c) => { g.rect(x, y, x + 3, y, c); g.dot(x + 2, y + 1, c); g.dot(x + 1, y + 2, c); g.rect(x, y + 3, x + 3, y + 3, c); };
  z(at(37, 4), 6, C.eyeDim);
  if (big) z(at(42, 4), 1, C.eyeDim);
};
const waves = (n) => (g, { hx, hy }) => {
  for (const [x, y] of [[36, 15], [37, 16], [37, 17], [36, 18]]) g.dot(x + hx, y + hy, C.line);
  if (n) for (const [x, y] of [[39, 14], [40, 15], [40, 16], [40, 17], [40, 18], [39, 19]]) g.dot(x + hx, y + hy, C.line);
};

// One foot's walk: four steps on the ground moving back, two in the air coming forward. The other foot is half a cycle on.
const STRIDE = [foot(5), foot(2), foot(-2), foot(-5), foot(-2, 3), foot(3, 3)];
const SPRINT = [foot(7, 1), foot(-1), foot(-7, 3), foot(0, 6)];
const swing = (f, far) => hand(Math.trunc((far ? f.x : -f.x) * 3 / 5) + (far ? 1 : -1), 7 - Math.trunc(Math.abs(f.x) / 3));

// name → the pictures it has, then the order they play in (a picture repeated lasts longer: 1/12 s each time).
const CLIPS = {
  idle: {
    poses: [{}, { eyes: 'closed' }, { by: 1 }],
    order: [...Array(14).fill(0), 1, ...Array(3).fill(0), ...Array(14).fill(2)],
  },
  walk: {
    poses: STRIDE.map((near, i) => ({ by: [0, 1, 0, 0, 1, 0][i], feet: [STRIDE[(i + 3) % 6], near], arms: [swing(near, true), swing(near, false)], ant: { x: -1, y: 0 } })),
    order: [0, 1, 2, 3, 4, 5],
  },
  run: {
    poses: SPRINT.map((near, i) => ({ by: [0, 1, 0, 1][i], hx: 1, feet: [SPRINT[(i + 2) % 4], near], arms: [hand(near.x > 0 ? 5 : -4, 4), hand(near.x > 0 ? -5 : 4, 4)], ant: { x: -2, y: 1 }, eyes: 'narrow' })),
    order: [0, 1, 2, 3],
  },
  jump: {
    poses: [
      { by: -2, feet: [foot(-1), foot(1)], arms: [hand(-3, 6), hand(-4, 6)], eyes: 'up', ant: { x: -1, y: 2 } },
      { feet: [foot(3, 5), foot(-2, 3)], arms: [hand(8, -4), hand(-7, -5)], eyes: 'up', ant: { x: -1, y: 1 } },
    ],
    order: [0, 1],
  },
  fall: {
    poses: [
      { feet: [foot(-3, 2), foot(3)], arms: [hand(9, -8), hand(-8, -9)], eyes: 'wide', ant: { x: 0, y: -1 } },
      { feet: [foot(-2), foot(2, 2)], arms: [hand(9, -6), hand(-8, -7)], eyes: 'wide', ant: { x: 1, y: -1 } },
    ],
    order: [0, 0, 1, 1],
  },
  land: {
    poses: [
      { by: 3, feet: [foot(-3), foot(3)], arms: [hand(5, 3), hand(-5, 3)], eyes: 'closed', ant: { x: 0, y: 2 } },
      { by: 1, feet: [foot(-1), foot(1)], arms: [hand(3, 5), hand(-3, 5)], ant: { x: 0, y: 1 } },
    ],
    order: [0, 1],
  },
  listen: {
    poses: [
      { hx: -1, eyes: 'wide', tip: 'glow', ear: 'glow', ant: { x: 2, y: -1 } },
      { hx: -1, eyes: 'wide', tip: 'tip', ear: 'bodyLight', ant: { x: 2, y: -1 } },
    ],
    order: [...Array(6).fill(0), ...Array(6).fill(1)],
  },
  think: {
    poses: [3, 1, 2].map((n) => ({ eyes: 'up', arms: [hand(1, 6), hand(5, -5)], marks: dots(n) })),
    order: [...Array(5).fill(0), ...Array(5).fill(1), ...Array(5).fill(2)],
  },
  work: {
    poses: [[-1, 2], [1, 0], [2, -1], [0, 1]].map(([a, b]) => ({ by: 1, eyes: 'narrow', arms: [hand(7, 2 + a), hand(6, 2 + b)] })),
    order: [0, 0, 1, 1, 2, 2, 3, 3],
  },
  talk: {
    poses: [{ mouth: 'open', marks: waves(1) }, { mouth: 'shut', hy: 1, marks: waves(0) }],
    order: [0, 0, 0, 1, 1, 1],
  },
  call: {
    poses: [{ eyes: 'wide', arms: [hand(1, 6), hand(-8, -16)], tip: 'glow' }, { eyes: 'wide', arms: [hand(1, 6), hand(-11, -14)], tip: 'glow', by: -1 }],
    order: [0, 0, 0, 0, 1, 1, 1, 1],
  },
  fail: {
    poses: [0, 1].map((n) => ({ by: 2, hy: 1, eyes: 'cross', mouth: 'shut', arms: [hand(1, 7), hand(-2, 7)], ant: { x: -3, y: 3 }, tip: 'bad', marks: spark(n) })),
    order: [0, 0, 0, 0, 1, 1, 1, 1],
  },
  sleep: {
    poses: [false, true].map((big) => ({ by: 3, hy: 1, eyes: 'off', visor: 'visorOff', tip: 'eyeDim', feet: [foot(-2), foot(3)], arms: [hand(2, 6), hand(-2, 6)], ant: { x: -2, y: 4 }, signs: zed(big) })),
    order: [...Array(12).fill(0), ...Array(12).fill(1)],
  },
  cheer: {
    poses: [{ eyes: 'happy', mouth: 'open', by: -2, arms: [hand(9, -9), hand(-9, -10)], feet: [foot(-1, 0), foot(1, 0)], ant: { x: 0, y: 1 } }, { eyes: 'happy', mouth: 'open', arms: [hand(10, -6), hand(-10, -7)] }],
    order: [0, 0, 0, 1, 1, 1],
  },
  wave: {
    poses: [{ eyes: 'happy', arms: [hand(1, 6), hand(-8, -16)] }, { eyes: 'happy', arms: [hand(1, 6), hand(-12, -13)] }],
    order: [0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1],
  },
};

// What a host asks for (the keys of body.clips, SPEC.md §7.6) → the animation in the atlas.
const JUMP = 'org.avatarspec.examples:jump';
const FALL = 'org.avatarspec.examples:fall';
const LAND = 'org.avatarspec.examples:land';
const BODY_CLIPS = {
  'locomotion.idle': 'idle', 'locomotion.walk': 'walk', 'locomotion.run': 'run',
  idle: 'idle', listening: 'listen', thinking: 'think', working: 'work', speaking: 'talk',
  'needs-you': 'call', error: 'fail', offline: 'sleep', glad: 'cheer',
  'interact.greet.initiator': 'wave', 'interact.greet.responder': 'wave',
  [JUMP]: 'jump', [FALL]: 'fall', [LAND]: 'land',
};
const STATES = ['idle', 'listening', 'thinking', 'working', 'speaking', 'needs-you', 'error', 'offline'];
const STILLS = [...STATES, 'glad']; // one still and one loop each
const LOOPS = { ...Object.fromEntries(STILLS.map((s) => [s, BODY_CLIPS[s]])), greet: 'wave' };

const PACKAGES = [
  {
    dir: 'pocket', id: 'urn:avatarspec:example:pocket', name: 'Pocket', prop: null, facings: ['e'], mirror: 'horizontal',
    summary: 'A small robot for a side-scrolling game, drawn facing right and flipped to face left.',
    description: 'An L2 (embodied 2D) sample drawn for Avatar Spec: a small courier robot for a side-scrolling game. It is drawn facing east only, and `mirror` is `horizontal`, so a host flips it to face west. Besides the clips Avatar Spec 0.1 names (locomotion, the eight states, glad and a greet), it has three under this example\'s own names for a jump, a fall and a landing. Stills and loops show the head and shoulders of the same frames the body plays.',
  },
  {
    dir: 'pocket-courier', id: 'urn:avatarspec:example:pocket-courier', name: 'Pocket', prop: 'satchel', facings: ['e', 'w'], mirror: 'none',
    summary: 'The same robot with a satchel on one hip, so facing left and right are drawn apart.',
    description: 'An L2 (embodied 2D) sample drawn for Avatar Spec: Pocket with a satchel on its left hip. From the right you see the strap and a corner of the bag; from the left you see the bag and the letter in it. A flipped picture would put the bag on the wrong hip, so both facings are drawn and `mirror` is `none`: the atlas has each animation twice, as `<name>-e` and `<name>-w`. Otherwise the same clips as the package `pocket`.',
  },
];

// ---------- building one package ----------

const sri = (bytes) => `sha256-${createHash('sha256').update(bytes).digest('base64')}`;
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** Art pixels as RGBA bytes, each art pixel `k` by `k`, from the square at x, y of `side` art pixels. */
function scaled(px, k, { x = 0, y = 0, side = ART } = {}) {
  const w = side * k;
  const out = new Uint8Array(w * w * 4);
  for (let sy = 0; sy < side; sy++) for (let sx = 0; sx < side; sx++) {
    const c = px[(y + sy) * ART + x + sx];
    if (!c) continue;
    for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) {
      const i = ((sy * k + dy) * w + sx * k + dx) * 4;
      out[i] = c >>> 24; out[i + 1] = (c >>> 16) & 0xff; out[i + 2] = (c >>> 8) & 0xff; out[i + 3] = c & 0xff;
    }
  }
  return out;
}

/** Every file of one package: a Map of path inside the package → bytes. Also { sheet: { w, h, rgba } } for tests. */
export function build(pkg) {
  const files = new Map();
  const drawn = []; // { name, px } in sheet order
  const animations = {};
  // A letter such as the "z" of sleep would read backwards in a flipped picture, so a package whose pictures are
  // mirrored is drawn without them. The dark face says the same.
  const signs = pkg.mirror !== 'horizontal';
  for (const facing of pkg.facings) {
    const suffix = pkg.facings.length > 1 ? `-${facing}` : '';
    for (const [clip, { poses, order }] of Object.entries(CLIPS)) {
      poses.forEach((pose, i) => drawn.push({ name: `${clip}${suffix}-${i}`, px: pocket(pose, { prop: pkg.prop, facing, signs }) }));
      animations[`${clip}${suffix}`] = order.map((i) => `${clip}${suffix}-${i}`);
    }
    // Each facing starts on a new row of the sheet, so the rows for left and right can be told apart by eye.
    while (drawn.length % COLUMNS) drawn.push(null);
  }
  while (drawn.at(-1) === null) drawn.pop();

  // The sheet and its atlas (TexturePacker's JSON array format, as demo/sprite/atlas.schema.json takes it).
  const w = COLUMNS * CELL;
  const h = Math.ceil(drawn.length / COLUMNS) * CELL;
  const rgba = new Uint8Array(w * h * 4);
  const frames = [];
  drawn.forEach((frame, n) => {
    if (!frame) return;
    const x = (n % COLUMNS) * CELL;
    const y = Math.floor(n / COLUMNS) * CELL;
    const cell = scaled(frame.px, SCALE);
    for (let row = 0; row < CELL; row++) rgba.set(cell.subarray(row * CELL * 4, (row + 1) * CELL * 4), ((y + row) * w + x) * 4);
    frames.push({ filename: frame.name, frame: { x, y, w: CELL, h: CELL }, rotated: false, trimmed: false, spriteSourceSize: { x: 0, y: 0, w: CELL, h: CELL }, sourceSize: { w: CELL, h: CELL } });
  });
  files.set('body/sheet.png', png(w, h, rgba));
  files.set('body/sheet.json', Buffer.from(json({
    frames, animations,
    meta: { app: 'tools/platformer/draw.mjs', version: '1', image: 'sheet.png', format: 'RGBA8888', size: { w, h }, scale: '1' },
  })));

  // Stills and loops: the head and shoulders of the frames a state's clip plays, facing east.
  const east = pkg.facings.length > 1 ? '-e' : '';
  const picture = (name) => drawn.find((f) => f && f.name === name).px;
  for (const mode of STILLS) {
    const first = picture(animations[`${BODY_CLIPS[mode]}${east}`][0]);
    for (const [size, file] of [[256, `l0/${mode}.png`], [64, `l0/${mode}-64.png`], [128, `l0/${mode}-128.png`], [512, `l0/${mode}-512.png`]]) {
      files.set(file, png(size, size, scaled(first, size / PORTRAIT.side, PORTRAIT)));
    }
  }
  let longest = 0;
  for (const [mode, clip] of Object.entries(LOOPS)) {
    const order = animations[`${clip}${east}`];
    longest = Math.max(longest, order.length / FPS);
    files.set(`l1/${mode}.apng`, apng(256, 256, order.map((name) => scaled(picture(name), 256 / PORTRAIT.side, PORTRAIT)), Math.round(1000 / FPS)));
  }

  files.set('LICENCES.md', Buffer.from(LICENCES));
  const integrity = Object.fromEntries([...files].filter(([path]) => path !== 'LICENCES.md').sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, bytes]) => [path, sri(bytes)]));
  files.set('avatar.json', Buffer.from(json({
    $schema: 'https://avatarspec.org/schema/0.1/avatar.json',
    avatarSpec: '0.1',
    kind: 'instance',
    id: pkg.id,
    name: pkg.name,
    version: '1.0.0',
    summary: pkg.summary,
    description: pkg.description,
    levels: ['L0', 'L1', 'L2'],
    label: Object.fromEntries(STATES.map((s) => [s, s === 'idle' ? '{name}' : `{name}, ${s === 'needs-you' ? 'needs you' : s}`])),
    display: { minPx: 24, below: 'badge' },
    assets: {
      L0: { formats: ['image/png'], files: Object.fromEntries(STILLS.map((s) => [s, `l0/${s}.png`])), sizes: { 'image/png': [64, 128, 512] }, purpose: ['any'] },
      L1: { formats: ['image/apng'], loop: { seconds: Math.round(longest * 100) / 100, frame0: 'rest' }, files: Object.fromEntries(Object.keys(LOOPS).map((s) => [s, `l1/${s}.apng`])) },
    },
    body: {
      directions: 2,
      order: pkg.facings,
      mirror: pkg.mirror,
      atlas: { image: 'body/sheet.png', data: 'body/sheet.json', format: 'texturepacker' },
      clips: Object.fromEntries(Object.entries(BODY_CLIPS).map(([key, clip]) => [key, [clip]])),
      fps: FPS,
    },
    motion: { reducedMotion: 'frame0', maxFps: FPS },
    card: { height: 1 },
    color: { stage: '#bfe3f2' },
    license: {
      code: 'Apache-2.0',
      art: 'CC0-1.0',
      permissions: { avatarPermission: 'everyone', commercialUsage: 'corporation', modification: 'allowModificationRedistribution', creditNotation: 'unnecessary', allowRedistribution: true, embodiment: 'anyone' },
    },
    origin: {
      steps: [{
        by: [{ name: 'Avatar Spec contributors', url: 'https://avatarspec.org' }],
        title: 'Pocket',
        license: 'CC0-1.0',
        licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
        changes: 'Drawn for Avatar Spec by the code in tools/platformer/draw.mjs. Nothing was copied or traced.',
      }],
    },
    integrity,
  })));
  return { files, sheet: { w, h, rgba } };
}

const LICENCES = `# Licences

Pocket was drawn for Avatar Spec. Every picture in this package is made by the code in \`tools/platformer/draw.mjs\`,
pixel by pixel; nothing was copied or traced from another character, game or art pack.

| | |
|---|---|
| Art (the sheet, the stills and the loops) | Creative Commons Zero 1.0 (CC0-1.0), https://creativecommons.org/publicdomain/zero/1.0/ |
| The manifest, the atlas data and the code that draws the art | Apache-2.0, like the rest of the repository |
| Author | Avatar Spec contributors |

You may copy, change and sell the art without asking and without credit. The licence text is in \`LICENSES/CC0-1.0.txt\`
at the root of the repository.
`;

export { PACKAGES, BODY_CLIPS, CLIPS };

// ---------- the command ----------

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check');
  let wrong = 0;
  for (const pkg of PACKAGES) {
    const { files } = build(pkg);
    for (const [path, bytes] of files) {
      const to = join(ROOT, OUT, pkg.dir, path);
      if (check) {
        // Pictures are compared by their pixels: a newer zlib may pack the same pixels into other bytes.
        const same = existsSync(to) && (path.endsWith('.png') && !path.startsWith('l1/')
          ? Buffer.from(read(readFileSync(to)).rgba).equals(Buffer.from(read(bytes).rgba))
          : path.endsWith('.apng') || path === 'avatar.json' ? true : readFileSync(to).equals(bytes));
        if (!same) { wrong += 1; console.error(`differs: ${OUT}/${pkg.dir}/${path}`); }
      } else {
        mkdirSync(dirname(to), { recursive: true });
        writeFileSync(to, bytes);
      }
    }
    console.log(`${check ? 'checked' : 'wrote'} ${OUT}/${pkg.dir}: ${files.size} files`);
  }
  if (wrong) process.exit(1);
}
