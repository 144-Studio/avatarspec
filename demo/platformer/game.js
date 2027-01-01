// The game's rules: a level, one body, and what a held key does to it. No DOM, no clock and no drawing, so the same
// inputs give the same places in a browser and in Node (tools/platformer/test/). One call to step() is one tick.
//
// Nothing here knows about avatars. What the character looks like while it does this is pose.js.

export const TICKS = 60; // per second
export const TILE = 16; // px: the level is a grid of tiles
export const METRE = 48; // px: what the game calls one metre, for speeds in m/s (SCENE.md §4)
export const BODY = { w: 12, h: 26 }; // px: the part of the character that touches things

// Speeds in px per tick and px per tick², counts in ticks.
export const RULES = {
  walk: 1.5, run: 2.6, // 1.9 and 3.25 m/s: either side of the default run threshold, 2.5 m/s
  accel: 0.18, brake: 0.22, air: 0.12,
  gravity: 0.35, jump: 6.1, cut: 2.4, maxFall: 7,
  coyote: 6, // a jump still counts this long after walking off an edge
  buffer: 6, // and this long before touching the ground
  land: 10, // how long a landing shows: the two pictures of the landing clip at 12 a second
  hard: 3, // a landing slower than this shows nothing
};

/**
 * A level from its rows of text. `#` is ground, `B` a block, `=` a ledge you can jump up through, `L` a letter,
 * `M` the mailbox, `S` where the character starts. Anything else is air.
 */
export function parseLevel(rows) {
  const cols = rows[0].length;
  if (!rows.every((r) => r.length === cols)) throw new Error('level: rows differ in length');
  const level = { rows, cols, lines: rows.length, width: cols * TILE, height: rows.length * TILE, letters: [], start: null, goal: null };
  rows.forEach((row, r) => [...row].forEach((ch, c) => {
    if (ch === 'L') level.letters.push({ c, r });
    if (ch === 'S') level.start = { c, r };
    if (ch === 'M') level.goal = { c, r };
  }));
  if (!level.start || !level.goal) throw new Error('level: no start or no mailbox');
  return level;
}

export const tileAt = (level, c, r) => (r < 0 || r >= level.lines || c < 0 || c >= level.cols ? '.' : level.rows[r][c]);
const solid = (level, c, r) => { const t = tileAt(level, c, r); return t === '#' || t === 'B'; };

/** A new game on a level: the character on the ground at the start, nothing collected. */
export function createWorld(level) {
  const x = level.start.c * TILE + TILE / 2;
  const y = (level.start.r + 1) * TILE;
  return {
    level, tick: 0,
    // x is the middle of the body, y its feet. `blocked` is -1 or 1 while it pushes against a wall.
    player: { x, y, vx: 0, vy: 0, facing: 'e', onGround: true, landing: 0, coyote: 0, buffer: 0, jumpHeld: false, blocked: 0, safe: { x, y } },
    got: level.letters.map(() => false), letters: 0, delivered: null, falls: 0,
  };
}

const NO_INPUT = { x: 0, run: false, jump: false };

/**
 * One tick. `input` is what is held: x is -1, 0 or 1; run and jump are true or false.
 * Returns what happened this tick, for sounds and messages: a list of 'jump', 'land', 'letter', 'fell', 'delivered'.
 */
export function step(world, input = NO_INPUT) {
  const { level, player: p } = world;
  const did = [];
  world.tick += 1;

  // Sideways: toward the speed the keys ask for, faster on the ground than in the air.
  const want = Math.sign(input.x) * (input.run ? RULES.run : RULES.walk);
  const rate = p.onGround ? (want !== 0 ? RULES.accel : RULES.brake) : RULES.air;
  if (p.vx < want) p.vx = Math.min(want, p.vx + rate);
  else if (p.vx > want) p.vx = Math.max(want, p.vx - rate);

  // A jump starts on the press, not while the key stays down. Letting go early cuts it short.
  if (input.jump && !p.jumpHeld) p.buffer = RULES.buffer;
  else if (p.buffer > 0) p.buffer -= 1;
  p.jumpHeld = input.jump;
  if (p.onGround) p.coyote = RULES.coyote;
  else if (p.coyote > 0) p.coyote -= 1;
  if (p.buffer > 0 && p.coyote > 0) {
    p.vy = -RULES.jump;
    p.buffer = 0;
    p.coyote = 0;
    p.onGround = false;
    p.landing = 0;
    did.push('jump');
  }
  if (!input.jump && p.vy < -RULES.cut) p.vy = -RULES.cut;
  p.vy = Math.min(RULES.maxFall, p.vy + RULES.gravity);

  // Move sideways, and stop at walls and at the ends of the level.
  const half = BODY.w / 2;
  const EDGE = TILE; // px from each end of the level to the middle of the body
  p.blocked = 0;
  p.x += p.vx;
  const top = Math.floor((p.y - BODY.h) / TILE);
  const bottom = Math.floor((p.y - 0.01) / TILE);
  if (p.vx > 0) {
    const c = Math.floor((p.x + half - 0.01) / TILE);
    for (let r = top; r <= bottom; r++) if (solid(level, c, r)) { p.x = c * TILE - half; p.vx = 0; p.blocked = 1; break; }
  } else if (p.vx < 0) {
    const c = Math.floor((p.x - half) / TILE);
    for (let r = top; r <= bottom; r++) if (solid(level, c, r)) { p.x = (c + 1) * TILE + half; p.vx = 0; p.blocked = -1; break; }
  }
  // The ends of the level stop the body a tile short, so its whole picture stays on screen.
  if (p.x < EDGE) { p.x = EDGE; p.vx = 0; p.blocked = -1; }
  if (p.x > level.width - EDGE) { p.x = level.width - EDGE; p.vx = 0; p.blocked = 1; }

  // Move up or down. Ground and blocks stop it both ways; a ledge only catches feet that were above it.
  const before = p.y;
  const speed = p.vy;
  const wasOnGround = p.onGround;
  p.y += p.vy;
  p.onGround = false;
  const left = Math.floor((p.x - half) / TILE);
  const right = Math.floor((p.x + half - 0.01) / TILE);
  if (p.vy >= 0) {
    for (let r = Math.floor(before / TILE); r <= Math.floor(p.y / TILE) && !p.onGround; r++) {
      const line = r * TILE;
      if (line < before - 0.01 || line > p.y) continue;
      for (let c = left; c <= right; c++) {
        const t = tileAt(level, c, r);
        if (t === '#' || t === 'B' || t === '=') { p.y = line; p.vy = 0; p.onGround = true; break; }
      }
    }
  } else {
    const r = Math.floor((p.y - BODY.h) / TILE);
    for (let c = left; c <= right; c++) if (solid(level, c, r)) { p.y = (r + 1) * TILE + BODY.h; p.vy = 0; break; }
  }
  if (p.onGround) {
    p.safe = { x: p.x, y: p.y };
    if (!wasOnGround && speed >= RULES.hard) { p.landing = RULES.land; did.push('land'); }
    else if (p.landing > 0) p.landing -= 1;
  } else p.landing = 0;

  // Off the bottom of the level: back to the last place it stood.
  if (p.y > level.height + 3 * TILE) {
    Object.assign(p, { x: p.safe.x, y: p.safe.y, vx: 0, vy: 0, onGround: true, landing: 0, buffer: 0 });
    world.falls += 1;
    did.push('fell');
  }

  // Facing follows sideways speed and keeps its last value near zero, so going straight up or down never turns the
  // character (SPEC.md §7.6). Pushing against a wall faces the wall.
  const v = p.blocked ? input.x : p.vx;
  if (v > 0.3) p.facing = 'e';
  else if (v < -0.3) p.facing = 'w';

  // Letters and the mailbox.
  const box = { l: p.x - half, r: p.x + half, t: p.y - BODY.h, b: p.y };
  const touches = ({ c, r }) => box.l < (c + 1) * TILE - 2 && box.r > c * TILE + 2 && box.t < (r + 1) * TILE - 2 && box.b > r * TILE + 2;
  level.letters.forEach((letter, i) => {
    if (!world.got[i] && touches(letter)) { world.got[i] = true; world.letters += 1; did.push('letter'); }
  });
  if (world.delivered === null && touches(level.goal)) { world.delivered = world.tick; did.push('delivered'); }
  return did;
}

/**
 * What the body is doing, in the words pose.js takes: in the air going up or down, just landed, and how fast it moves
 * over the ground in m/s.
 */
export function movement(world) {
  const p = world.player;
  return {
    air: p.onGround ? null : p.vy < 0 ? 'up' : 'down',
    landing: p.onGround && p.landing > 0,
    speed: (Math.abs(p.vx) * TICKS) / METRE,
    facing: p.facing,
  };
}
