// The visitor's own body in the shared space: where it is, from the way the visitor points. No DOM; tested in Node.
// It lives on the page's clock, not the recording's, so it walks while the recording is paused.
import { facingFromVelocity } from './scene-core.js';

export const WALK = 1.8; // m/s: brisk, because the room is 12 m wide
export const RUN = 3.4; // m/s, above the run threshold of 2.5 (SCENE §4)
const TAU = 0.08; // s: speed follows the keys this closely
const NEAR = 0.9; // m between two bodies at least
const EDGE = 0.5; // m from a wall
const ARRIVED = 0.06; // m
const STUCK = 0.6; // s without getting nearer: somebody stands there, so stop trying

/** A visitor standing at x, z in a room this wide and deep, in metres. */
export function createWalker({ x, z, cols, rows }) {
  const clampX = (v) => Math.min(cols - EDGE, Math.max(EDGE, v));
  const clampZ = (v) => Math.min(rows - EDGE, Math.max(EDGE, v));
  let way = { x: 0, y: 0, run: false };
  let goal = null;
  let best = Infinity; // the nearest it has been to its goal
  let since = 0;
  const self = { position: [x, 0, z], velocity: [0, 0, 0], facing: 's', side: 'e', speed: 0, moving: false };

  /** Out of everybody else's way. Somebody exactly on the same spot goes by the facing, so it can't get stuck there. */
  function clear(others) {
    for (let pass = 0; pass < 3; pass++) {
      let touched = false;
      for (const o of others) {
        const dx = self.position[0] - o[0];
        const dz = self.position[2] - o[2];
        const d = Math.hypot(dx, dz);
        if (d >= NEAR - 1e-6) continue;
        const [ux, uz] = d > 1e-6 ? [dx / d, dz / d] : [0, -1];
        self.position[0] = clampX(o[0] + ux * NEAR);
        self.position[2] = clampZ(o[2] + uz * NEAR);
        // Held against a wall by somebody: go along the wall instead of through them.
        if (Math.hypot(self.position[0] - o[0], self.position[2] - o[2]) < NEAR - 1e-6) {
          const along = Math.sqrt(Math.max(0, NEAR ** 2 - (self.position[2] - o[2]) ** 2));
          const side = self.position[0] >= o[0] ? 1 : -1;
          const fits = (s) => o[0] + s * along >= EDGE && o[0] + s * along <= cols - EDGE;
          self.position[0] = clampX(o[0] + (fits(side) ? side : -side) * along);
        }
        touched = true;
      }
      if (!touched) return;
    }
  }

  function face(facing) {
    self.facing = facing;
    if (/e$/.test(facing)) self.side = 'e';
    else if (/w$/.test(facing)) self.side = 'w';
  }

  return Object.assign(self, {
    face,
    /** The way the keys point. Pointing anywhere forgets a place it was sent to. */
    point(next) { way = next; if (next.x || next.y) goal = null; },
    /** To a place in the room. */
    go(gx, gz) { goal = [clampX(gx), clampZ(gz)]; best = Infinity; since = 0; },
    stop() { goal = null; way = { x: 0, y: 0, run: false }; },
    /** One step of dt seconds, with everybody else's positions. */
    step(dt, others = []) {
      let want = [0, 0];
      if (way.x || way.y) want = [way.x, way.y].map((v) => v * (way.run ? RUN : WALK));
      else if (goal) {
        const dx = goal[0] - self.position[0];
        const dz = goal[1] - self.position[2];
        const d = Math.hypot(dx, dz);
        if (d < best - 0.01) { best = d; since = 0; } else since += dt;
        if (d < ARRIVED || since > STUCK) goal = null;
        else { const v = Math.min(d > 3 ? RUN : WALK, d / 0.12); want = [(dx / d) * v, (dz / d) * v]; }
      }
      const from = [self.position[0], self.position[2]];
      const k = 1 - Math.exp(-dt / TAU);
      self.velocity[0] += (want[0] - self.velocity[0]) * k;
      self.velocity[2] += (want[1] - self.velocity[2]) * k;
      if (!want[0] && !want[1] && Math.hypot(self.velocity[0], self.velocity[2]) < 0.05) self.velocity = [0, 0, 0];
      self.position = [clampX(from[0] + self.velocity[0] * dt), 0, clampZ(from[1] + self.velocity[2] * dt)];
      clear(others);
      // The legs go as fast as the body really does: against a wall it stands. Somebody walking into it only moves it.
      const real = dt > 0 ? Math.hypot(self.position[0] - from[0], self.position[2] - from[1]) / dt : 0;
      self.speed = Math.min(real, Math.hypot(self.velocity[0], self.velocity[2]));
      self.moving = self.speed >= 0.05;
      face(facingFromVelocity(self.velocity[0], self.velocity[2], self.facing));
      return self.moving || goal !== null || Boolean(way.x || way.y);
    },
  });
}
