// How a flat face looks around and seems to have depth. Draft. No dependencies, and nothing here touches the page.
//
// One rule moves everything. A face looks at a point in front of it; the direction to that point is a place on a ball.
// Seen from the front, a straight sweep across the ball bows away from its middle: over the top half of the face the eyes
// travel in an arch, over the bottom half in a cup. Each feature then goes its own share of that way, by how far it stands
// out from the head. So always ease where the face is looking, and never where a feature is: eased positions go straight.

const D = 0.6; // how far in front of the face the point is, against the farthest it can be to a side; less bows more
/** The direction to a point (x and y from -1 to 1, right and down) as a place on the ball, seen from the front. */
export function aim(x, y) {
  const far = Math.max(1, Math.hypot(x, y)), a = x / far, b = y / far, long = Math.hypot(a, b, D);
  return [a / long, b / long];
}

// How far each feature stands out, against the eyes. Measured on MediaPipe's average face, from the side of the face, which
// is what a head seems to turn around. What is not listed stays put: hair, ears and the outline.
export const DEPTH = { white: 1, eye: 1, pupil: 1, lid: 1, lash: 1, cheek: 1, brow: 1.1, glasses: 1.1, muzzle: 1.2, mouth: 1.3, nose: 1.7 };
/** Shares of the width of the face: how far the eyes go when it turns all the way, and what the pupils add to that. */
export const TURN = 0.035, GAZE = 0.06;
const NARROW = 0.14; // how much the eye on the far side closes up

// Eases into a limit instead of stopping at it. Each way has its own: a shared one makes the pupil jump sideways as the look
// crosses the middle of an eye with no room up or down. It is never steeper than 1, so a limit never makes a step longer.
const within = (v, less, more) => { const most = v < 0 ? less : more; return most > 0 ? v / (1 + (v / most) ** 4) ** 0.25 : 0; };

/**
 * Where a part goes, in hundredths of the drawing: { x, y, wide }.
 * part: { kind, box, depth?, room?, home? }; face: { at: [x, y], width, reach?, gaze?, grid? }; eyes and head: two places on the ball.
 * reach is less than 1 where the drawing has little room: one share, or four for left, right, up and down.
 * room is how far a pupil can go in its white, left, right, up and down, and home is the middle of that white, across.
 * gaze is the share of the pupils' own look, less than 1 where eyes with no whites would leave their brows behind.
 */
export function place(part, face, eyes, head) {
  const looks = part.kind === 'pupil' || part.kind === 'eye', { grid, width, reach = 1, gaze = 1 } = face;
  const far = (v, i) => v * width * (Array.isArray(reach) ? reach[i * 2 + (v > 0)] : reach);
  if (grid) { // pixel art moves whole pixels, and only its eyes do
    const step = (v) => (looks && Math.abs(v) > 0.45 ? Math.sign(v) * grid : 0), [l, r, u, d] = part.room ?? [grid, grid, grid, grid], x = step(eyes[0]), y = step(eyes[1]);
    return { x: Math.max(-l, Math.min(r, x)), y: Math.max(-u, Math.min(d, y)), wide: 1 };
  }
  const depth = (part.depth ?? DEPTH[part.kind] ?? 0) * TURN;
  if (!depth || !width) return { x: 0, y: 0, wide: 1 };
  let x = far(head[0], 0) * depth, y = far(head[1], 1) * depth;
  if (looks) {
    let gx = far(eyes[0], 0) * GAZE * gaze, gy = far(eyes[1], 1) * GAZE * gaze;
    if (part.room) { // a pupil stays inside the white of its eye, wherever in it the artist put it
      const [l, r, u, d] = part.room;
      gx = within(gx, l, r); gy = within(gy, u, d);
    }
    x += gx; y += gy;
  }
  const own = part.box[0] + part.box[2] / 2, middle = part.home ?? own, side = Math.max(-1, Math.min(1, (middle - face.at[0]) / (width * 0.2)));
  const wide = ['mouth', 'nose', 'muzzle', 'glasses'].includes(part.kind) ? 1 : 1 - NARROW * Math.max(0, side * head[0]);
  return { x: x + (own - middle) * (wide - 1), y, wide }; // a pupil closes up together with its white
}

const hash = (seed) => { let h = 2166136261; for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return () => { h = (Math.imul(h, 1664525) + 1013904223) >>> 0; return h / 4294967296; }; };

/**
 * Where an avatar looks when nobody has its attention, at `t` ms: a point, or null when it looks at you. The same every time
 * for one seed. Two times in three something goes by, and its eyes follow it from one side to the other.
 */
export function glanceAt(seed, t) {
  const rnd = hash(`${seed} glances`), time = t % 600000; // the same ten minutes again, so that finding the place never gets slow
  for (let at = 800 + rnd() * 2500; at <= time;) {
    const passes = rnd() < 0.67, long = passes ? 1700 + rnd() * 900 : 700 + rnd() * 1300, side = rnd() < 0.5 ? -1 : 1;
    // Above or below the middle of the face and never level with it, where the way across is a straight line.
    const y = (rnd() < 0.5 ? -1 : 1) * (0.4 + rnd() * 0.4), from = side * (0.6 + rnd() * 0.35), to = -side * (0.6 + rnd() * 0.35), gap = 1500 + rnd() * 3500;
    if (time < at + long) {
      const k = passes ? Math.max(0, Math.min(1, (time - at - 350) / (long - 700))) : 0;
      return [from + (to - from) * k * k * (3 - 2 * k), y];
    }
    at += long + gap;
  }
  return null;
}

/** What one face is looking at, eased: the eyes go first and the head follows. Give it the point on every frame. */
export class Look {
  constructor() { this.reset(); }

  reset() { this.eyes = [0, 0]; this.head = [0, 0]; this.goal = [0, 0]; this.speed = [0, 0]; this.target = [0, 0]; this.moved = 0; this.late = null; this.follows = false; this.now = null; }

  /** @param {number} now ms @param {[number, number] | null} point -1 to 1 each way from the middle of the face, or null: straight at you */
  at(now, point) {
    const to = point ?? [0, 0], dt = this.now === null ? 0 : Math.min(100, now - this.now) / 1000;
    this.now = now;
    if (Math.hypot(to[0] - this.target[0], to[1] - this.target[1]) > 0.04) { this.target = [...to]; this.moved = now; }
    // Small moves are for the eyes alone. The head comes along for a big one, a tenth of a second later, or once the eyes have stayed.
    const waited = now - this.moved, apart = Math.hypot(to[0] - this.goal[0], to[1] - this.goal[1]);
    if (apart > 0.33) { if ((this.late ??= now + 100) <= now) this.follows = true; } else this.late = null;
    if (this.follows || waited > 400) this.goal = [...to];
    if (waited > 100) this.follows = false; // what it followed has stopped
    for (const i of [0, 1]) {
      this.eyes[i] += (to[i] - this.eyes[i]) * (1 - Math.exp(-dt / 0.045));
      // A critically damped spring, solved exactly for this frame: it starts softly, never overshoots, and any frame rate gives the same path.
      const w = 14, off = this.head[i] - this.goal[i], k = this.speed[i] + w * off, e = Math.exp(-w * dt);
      this.head[i] = this.goal[i] + (off + k * dt) * e;
      this.speed[i] = (this.speed[i] - w * k * dt) * e;
    }
    return { eyes: aim(...this.eyes), head: aim(...this.head) };
  }
}
