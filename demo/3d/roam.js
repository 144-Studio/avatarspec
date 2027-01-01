// Where a 3D body stands on its stage, which way it faces, and the camera that watches it. Pure: no library, no page and no
// clock, so it is tested in Node (tools/3d/test/roam.test.js). Whoever draws the body calls step() once a frame.
//
// The floor is x and z in metres, as in three.js: the camera looks toward -z, turned a little to one side. Directions from the
// person are as they see them: right, and toward them.

const TURN = 0.1; // s: it turns to a new direction about this fast
const SPEED = 0.12; // s: speed follows the keys this closely
const VIEW = 0.25; // s: the camera follows this closely
const PACE = 1.4; // how much quicker than its clip it walks; the legs keep up, so the feet still hold the floor
const START = 0.2, STOP = 0.1; // m/s: the walk starts above one and ends below the other, so it can't flicker
const ARRIVED = 0.03; // m
const SLOW = 0.25; // s before a place it was sent to that it starts to slow down
const KEEP = 0.93; // how much of the picture, from the middle, it may walk in
const PITCH = (12 * Math.PI) / 180; // the walking view looks down a little, so near and far show
const STRIDE = 0.3; // of its height: one step under reduced motion
const BEAT = 0.35; // s between those steps

const near = (from, to, dt, time) => from + (to - from) * (1 - Math.exp(-dt / time));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * @param {object} o
 * @param {number} o.tall the body's height in metres
 * @param {number} o.half half its width
 * @param {number} o.speed m/s at which its walk clip's feet hold the floor
 * @param {number} o.fov the camera's, in degrees, top to bottom
 * @param {number} o.yaw how far to the side the camera stands, in radians
 * @param {{ tall: number, y: number, lift?: number }} o.home the view before it has walked: metres from top to bottom, the
 *   height of the middle, and how much higher than that the camera is
 * @param {{ tall: number, y: number, lift?: number }} o.talk the view while it talks, wherever it stands
 */
export function createRoamer({ tall, half, speed, fov, yaw, home, talk }) {
  const t = Math.tan((fov * Math.PI) / 360);
  const wide = { tall: tall * 1.75, y: tall * 0.5 };
  wide.lift = (wide.tall / (2 * t)) * Math.tan(PITCH);
  const pace = speed * PACE;
  const back = tall * 1.3; // m it may go away from the viewer
  // Between the floor and what the viewer sees: r to the right, d toward them.
  const seen = (x, z) => [x * Math.cos(yaw) - z * Math.sin(yaw), x * Math.sin(yaw) + z * Math.cos(yaw)];
  const floor = (r, d) => [r * Math.cos(yaw) + d * Math.sin(yaw), d * Math.cos(yaw) - r * Math.sin(yaw)];

  let aspect = 1;
  let way = null; // [right, toward], while somebody points
  let goal = null; // [r, d]
  let lap = null; // the angle on its round, while it walks by itself
  let aim = null; // a direction to turn to on the spot
  let v = 0;
  let wait = 0;
  let out = 0, close = 0; // how far the view has gone from home to the walking view, and from there to talking
  let roams = false, talks = false;

  /** A view's numbers: its middle [r, d], the height of the middle and of the camera, and the distance over the floor. */
  const framed = (shot, r = 0, d = 0) => ({ r, d, y: shot.y, eye: shot.y + (shot.lift ?? 0) * Math.max(1, 1 / aspect), far: Math.max(shot.tall, shot.tall / aspect) / (2 * t) });
  const mix = (a, b, k) => Object.fromEntries(Object.keys(a).map((n) => [n, a[n] + (b[n] - a[n]) * k]));
  const view = () => mix(mix(framed(home), framed(wide), out), framed(talk, ...seen(self.x, self.z)), close);

  /** Where a point shows in a view: [x, y], each -1 to 1 inside the picture. */
  function project(w, r, y, d) {
    const p = Math.atan2(w.eye - w.y, w.far), D = w.far + w.d - d, drop = w.eye - y;
    const depth = D * Math.cos(p) + drop * Math.sin(p);
    return [(r - w.r) / (depth * t * aspect), (D * Math.sin(p) - drop * Math.cos(p)) / (depth * t)];
  }

  /** The nearest place to r, d where the whole body shows in the walking view. */
  function inside(r, d) {
    const w = framed(wide), p = Math.atan2(w.eye - w.y, w.far);
    const toes = w.eye / Math.tan(p + Math.atan(t * KEEP)); // the floor at the bottom of the picture is this far away
    const at = clamp(d, -back, Math.max(-back, w.far - toes - half));
    const depth = (w.far - at - half) * Math.cos(p) + (w.eye - tall) * Math.sin(p);
    const side = Math.max(0, depth * t * aspect * KEEP - half);
    return [clamp(r, -side, side), at];
  }

  /** The next place on its round: an oval in the middle of the floor. */
  function round(r, d) {
    const front = inside(0, Infinity)[1], rim = (a) => inside(Infinity, front * 0.25)[0] * 0.65 * Math.sin(a);
    const place = (a) => [rim(a), (front - back) / 2 + ((front + back) / 2) * 0.55 * Math.cos(a)];
    const off = (a) => { const [x, y] = place(a); return Math.hypot(x - r, y - d); };
    if (lap === null) { lap = 0; for (let a = 0; a < 6.28; a += 0.1) if (off(a) < off(lap)) lap = a; }
    for (let i = 0; i < 63 && off(lap) < tall * 0.25; i++) lap += 0.1;
    return place(lap);
  }

  const self = {
    x: 0, z: 0,
    /** Radians, 0 toward +z; more is to the viewer's right. */
    facing: 0,
    /** m/s over the floor, and whether the walk shows. Under reduced motion it never does. */
    speed: 0, moving: false,
    /** True once it has walked and nobody has turned it since. */
    strayed: false,

    /** The way a person points, as steer.js says it: x right, y toward them. */
    point({ x, y }) {
      if (way === null && (x || y)) wait = 0;
      way = x || y ? [x, y] : null;
      if (way) { goal = aim = null; self.strolling = false; roams = true; }
    },
    /** To the floor under a point of the picture, each -1 to 1 and up positive. Above the floor means as far as it may go. */
    go(nx, ny) {
      const w = view(), p = Math.atan2(w.eye - w.y, w.far);
      const ahead = Math.cos(p) + ny * t * Math.sin(p), down = Math.sin(p) - ny * t * Math.cos(p);
      const most = w.far + w.d + back, D = down > 1e-3 ? Math.min(most, (w.eye / down) * ahead) : most;
      goal = inside(w.r + (nx * t * aspect * D) / ahead, w.far + w.d - D);
      way = aim = null;
      self.strolling = false;
      wait = 0;
      roams = true;
    },
    /** Whether the body is under that point of the picture. */
    covers(nx, ny) {
      const w = view(), [r, d] = seen(self.x, self.z), [cx, top] = project(w, r, tall, d), [, feet] = project(w, r, 0, d);
      return Math.abs(nx - cx) < project(w, r + half, tall / 2, d)[0] - project(w, r, tall / 2, d)[0] && ny < top && ny > feet;
    },
    /** Round and round by itself, until stop() or anything else. */
    stroll() { way = goal = aim = lap = null; self.strolling = roams = true; },
    strolling: false,
    /** Stands still at once. */
    stop() { way = goal = null; v = self.speed = 0; self.moving = self.strolling = false; },
    /** Turns on the spot: now, as a hand on it does, or smoothly. */
    turn(angle, smooth = false) {
      if (way) return;
      goal = null;
      self.strolling = self.strayed = false;
      if (smooth) aim = wrap(angle);
      else { aim = null; self.facing = wrap(angle); }
    },
    /** The direction it is turning to, or has. */
    get heading() { return aim ?? self.facing; },
    /** Turns to the viewer after a walk. Somebody who turned it by hand wants it that way. */
    attend() { if (self.strayed && !way && !goal && !self.strolling) self.turn(0, true); },
    /** A closer view while it talks. */
    talk(on) { talks = on; },

    /** One step of dt seconds in a picture this much wider than high. Under reduced motion it goes in steps, with no walk. */
    step(dt, shape, reduced = false) {
      aspect = shape > 0 ? shape : 1;
      const [r, d] = seen(self.x, self.z);
      if (reduced) self.strolling = false;
      const to = way ? [r + way[0], d + way[1]] : goal ? (goal = inside(...goal)) : self.strolling ? round(r, d) : null;
      let [dr, dd] = to ? [to[0] - r, to[1] - d] : [0, 0];
      const left = Math.hypot(dr, dd);
      if (goal && left < ARRIVED) goal = null;

      let next = [r, d];
      if (reduced) {
        wait -= dt;
        if (left >= ARRIVED && wait <= 0) {
          const k = way ? 1 : Math.min(1, (tall * STRIDE) / left);
          next = way ? [r + (dr / left) * tall * STRIDE, d + (dd / left) * tall * STRIDE] : [r + dr * k, d + dd * k];
          self.facing = Math.atan2(...floor(dr, dd));
          self.strayed = true;
          wait = BEAT;
        }
        if (aim !== null) { self.facing = aim; aim = null; }
        v = 0;
      } else {
        let want = 0;
        if (left >= ARRIVED) {
          // At the edge it goes along the edge, and faces that way. Straight against it, it stands.
          const probe = 0.05, [pr, pd] = inside(r + (dr / left) * probe, d + (dd / left) * probe);
          const free = Math.hypot(pr - r, pd - d) / probe;
          if (free > 0.35) { [dr, dd] = [pr - r, pd - d]; want = pace * Math.min(1, free) * (way ? Math.min(1, left) : 1); }
          if (goal) want = Math.min(want, left / SLOW);
          aim = Math.atan2(...floor(dr, dd));
          self.strayed = true;
        }
        if (aim !== null) {
          const off = wrap(aim - self.facing);
          self.facing = wrap(self.facing + off * (1 - Math.exp(-dt / TURN)));
          want *= Math.max(0, Math.cos(off)); // it turns first, then walks: it only ever goes the way it faces
          if (!want && Math.abs(off) < 0.005) { self.facing = aim; aim = null; }
        }
        v = near(v, want, dt, SPEED);
        if (!want && v < 0.01) v = 0;
        const [sr, sd] = seen(Math.sin(self.facing) * v * dt, Math.cos(self.facing) * v * dt);
        next = [r + sr, d + sd];
      }
      next = inside(...next);
      const gone = Math.hypot(next[0] - r, next[1] - d);
      [self.x, self.z] = floor(...next);
      // The legs go as fast as the body really does, so against the edge it stands.
      self.speed = reduced || !dt ? 0 : Math.min(v, gone / dt);
      if (!reduced) v = self.speed;
      self.moving = self.speed > (self.moving ? STOP : START);
      out = reduced ? Number(roams) : near(out, Number(roams), dt, VIEW);
      close = reduced ? Number(talks) : near(close, Number(talks), dt, VIEW);
      return self;
    },

    /** The camera now: where it is and what it looks at. */
    get camera() {
      const w = view(), [ex, ez] = floor(w.r, w.d + w.far), [tx, tz] = floor(w.r, w.d);
      return { eye: [ex, w.eye, ez], target: [tx, w.y, tz] };
    },
    /** Where the body shows in the picture now: its middle, head and feet, each -1 to 1. */
    get shown() {
      const w = view(), [r, d] = seen(self.x, self.z), [x, feet] = project(w, r, 0, d);
      const side = (s) => project(w, r + s * half, tall / 2, d)[0];
      return { x, feet, head: project(w, r, tall, d)[1], left: side(-1), right: side(1) };
    },
  };
  return self;
}
