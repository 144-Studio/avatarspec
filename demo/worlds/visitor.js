// The visitor's own body in a world, and the camera that follows it. The body is not in the recording: it goes where the
// visitor points (../steer.js), on the page's clock, so it walks while the recording plays and while it is paused.
// The people in the recording cannot see it and cannot give way, so they have the right of way: the visitor is moved
// out of theirs, and never into anything solid. No renderer and no DOM; tools/worlds/test/visitor.test.js checks it.

import { angleDelta, clamp, damp } from './runtime/math.js';
import { WALK } from './runtime/world.js';

export const PACE = {
  walk: 1.05, // m/s: a little brisker than the people in the recording, who stroll at 0.95
  run: 1.7, // with Shift, or the stick pushed all the way
  beat: 0.6, // m/s: faster than this, short legs take quicker steps and not longer ones (see quicken)
  accelerate: 5, brake: 7, // m/s²: quick to answer a key, and still never from nothing to full speed
  spin: 18, // rad/s²
  steady: 1.4, least: 0.2, // how much of its speed a turning body keeps: all of it below 0.3 of the fastest turn, a fifth at the fastest
  turn: 3.4, eager: 5, // rad/s at most, and per radian still to go: legs this short cannot follow a sharper turn
  radius: WALK.radius, // as wide as everybody else
  near: WALK.radius * 2 + 0.04, // between the visitor and somebody in the recording, middle to middle
};
const STEP = 1 / 60;
const LONGEST = 0.1; // seconds one call may cover: after a hiccup the visitor does not leap
const SLACK = 1e-4;
const HELD = 0.6; // m/s: how much faster than it really moves a body may be trying to go

/**
 * Which way on the ground the visitor points: { x, z }, never longer than 1. `way` is what steer.js gives, right and
 * down positive; `heading` is the yaw the camera looks along. So up is away from the camera and right is right on the screen.
 */
export function toward(way, heading) {
  const ahead = -way.y;
  return { x: Math.sin(heading) * ahead - Math.cos(heading) * way.x, z: Math.cos(heading) * ahead + Math.sin(heading) * way.x };
}

/** The first of `wishes` ({ x, z }) where a body could stand now, or the free place nearest the first of them; null if the place is full. */
export function findRoom(place, gap, others, wishes, pace = PACE) {
  const { x0, x1, z0, z1 } = place.bounds;
  const ok = (p) => p.x >= x0 && p.x <= x1 && p.z >= z0 && p.z <= z1 && gap(p.x, p.z) >= pace.radius && others.every((o) => Math.hypot(o.x - p.x, o.z - p.z) >= pace.near + 0.3);
  const found = wishes.find(ok);
  if (found) return found;
  let best = null;
  for (let x = x0; x <= x1; x += 0.25) for (let z = z0; z <= z1; z += 0.25) {
    const far = Math.hypot(x - wishes[0].x, z - wishes[0].z);
    if ((!best || far < best.far) && ok({ x, z })) best = { x, z, far };
  }
  return best && { ...wishes[0], x: best.x, z: best.z };
}

/**
 * A visitor standing at `start` ({ x, z, yaw }) in `place`. gap(x, z) is the distance to the nearest solid thing, as
 * runtime/world.js gives it. The body is what a stage draws: { x, z, yaw, vx, vz, yawRate }, with the speed it really has.
 */
export function createVisitor(place, gap, start, pace = PACE) {
  const { x0, x1, z0, z1 } = place.bounds;
  const self = { x: start.x, z: start.z, yaw: start.yaw ?? Math.PI, vx: 0, vz: 0, yawRate: 0, speed: 0 };
  const inside = (p) => { p.x = clamp(p.x, x0, x1); p.z = clamp(p.z, z0, z1); return p; };
  const ok = (p, others) => p.x >= x0 && p.x <= x1 && p.z >= z0 && p.z <= z1 && gap(p.x, p.z) >= pace.radius - SLACK && others.every((o) => Math.hypot(p.x - o.x, p.z - o.z) >= pace.near - SLACK);

  /** Out of a wall, the way that is shortest. */
  function offWalls(p) {
    const d = gap(p.x, p.z);
    if (d >= pace.radius) return;
    const e = 0.02;
    const gx = gap(p.x + e, p.z) - gap(p.x - e, p.z);
    const gz = gap(p.x, p.z + e) - gap(p.x, p.z - e);
    const n = Math.hypot(gx, gz);
    if (n < 1e-6) return;
    p.x += (gx / n) * (pace.radius - d);
    p.z += (gz / n) * (pace.radius - d);
    inside(p);
  }
  /** Out of everybody's way. Somebody exactly on the same spot goes by the facing, so nobody gets stuck there. */
  function offPeople(p, others) {
    for (const o of others) {
      const d = Math.hypot(p.x - o.x, p.z - o.z);
      if (d >= pace.near) continue;
      const [ux, uz] = d > 1e-6 ? [(p.x - o.x) / d, (p.z - o.z) / d] : [-Math.sin(self.yaw), -Math.cos(self.yaw)];
      p.x = o.x + ux * pace.near;
      p.z = o.z + uz * pace.near;
      inside(p);
    }
  }
  /** Held against a wall by somebody who walks on: round them, to the nearest place that is free. */
  function round(from, others) {
    for (const far of [pace.near, pace.near * 1.5, pace.near * 2.5]) for (const o of others) {
      if (Math.hypot(from.x - o.x, from.z - o.z) >= pace.near * 2.6) continue;
      const first = Math.atan2(from.x - o.x, from.z - o.z);
      for (let k = 0; k < 24; k += 1) {
        const a = first + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 12);
        const p = { x: o.x + Math.sin(a) * far, z: o.z + Math.cos(a) * far };
        if (ok(p, others)) return p;
      }
    }
    return null;
  }
  /** Where the body really gets to when it wants to be at `wish`. */
  function settle(wish, others) {
    const p = inside({ ...wish });
    for (let pass = 0; pass < 4; pass += 1) {
      offWalls(p);
      offPeople(p, others);
      if (ok(p, others)) return p;
    }
    const was = { x: self.x, z: self.z };
    return ok(was, others) ? was : round(was, others) || was;
  }

  function step(dt, way, heading, others) {
    const push = Math.min(Math.hypot(way.x, way.y), 1);
    let wantSpeed = 0;
    let wantYaw = null;
    if (push > 0) {
      const to = toward(way, heading);
      wantYaw = Math.atan2(to.x, to.z);
      const off = Math.abs(angleDelta(self.yaw, wantYaw));
      // Turn first, then walk: feet go where the body faces, and a body that is still coming round takes small steps.
      wantSpeed = (way.run ? pace.run : pace.walk) * push * Math.min(clamp(1.25 - off / 1.1, pace.least, 1), clamp((1 - Math.abs(self.yawRate) / pace.turn) * pace.steady, pace.least, 1));
    }
    const rate = wantSpeed > self.speed ? pace.accelerate : pace.brake;
    self.speed += clamp(wantSpeed - self.speed, -rate * dt, rate * dt);
    const turn = wantYaw === null ? 0 : clamp(angleDelta(self.yaw, wantYaw) * pace.eager, -pace.turn, pace.turn);
    self.yawRate += clamp((turn - self.yawRate) * damp(14, dt), -pace.spin * dt, pace.spin * dt);
    self.yaw = angleDelta(0, self.yaw + self.yawRate * dt);
    const to = settle({ x: self.x + Math.sin(self.yaw) * self.speed * dt, z: self.z + Math.cos(self.yaw) * self.speed * dt }, others);
    // The legs go as fast as the body really does: against a wall it stands, and pushed aside it steps.
    self.vx = (to.x - self.x) / dt;
    self.vz = (to.z - self.z) / dt;
    self.x = to.x;
    self.z = to.z;
    self.speed = Math.min(self.speed, Math.hypot(self.vx, self.vz) + HELD); // held back by a wall, it does not leap when the wall ends
  }

  return Object.assign(self, {
    /**
     * `dt` seconds on. way: { x, y, run } from steer.js; heading: the yaw the camera looks along; others: [{ x, z }],
     * everybody solid in the recording right now.
     */
    update(dt, way, heading, others = []) {
      for (let left = Math.min(dt, LONGEST); left > 1e-6; left -= STEP) step(Math.min(left, STEP), way, heading, others);
      return self;
    },
    /** To a new place, standing. */
    put({ x, z, yaw = self.yaw }) { Object.assign(self, { x, z, yaw, vx: 0, vz: 0, yawRate: 0, speed: 0 }); },
  });
}

/**
 * Sets how quickly a body's feet go for the speed it has, on its own footstep planner (runtime/gait.js). The planner is
 * tuned for a stroll; a leg of 21 cm cannot cover more ground than that in one step, so a faster body steps more often.
 * Without this a planted foot is dragged along. `gait` may be missing: a body without a planner keeps its own time.
 */
export function quicken(gait, speed, pace = PACE) {
  if (!gait) return;
  gait.stroll ||= { swing: gait.settings.swing, support: gait.settings.support };
  const k = Math.min(1, pace.beat / Math.max(speed, 1e-3));
  gait.settings.swing = gait.stroll.swing * k;
  gait.settings.support = gait.stroll.support * k;
}

/** The nearest of `others` ({ id, x, z }) within `reach` metres of the body, or null. */
export function nearest(body, others, reach = 3) {
  let best = null;
  for (const o of others) {
    const far = Math.hypot(o.x - body.x, o.z - body.z);
    if (far <= reach && (!best || far < best.far)) best = { ...o, far };
  }
  return best;
}

export const CHASE = {
  back: 5.6, up: 2.3, // metres behind the body and above the ground
  look: 0.55, // the height it looks at: low, so the body stands above the buttons and the words
  lens: [34, 46], // degrees from top to bottom: a wide picture, a tall one
  drift: 0.45, // rad/s: how fast it comes round behind somebody who walks across the picture
  most: 0.9, // radians it may turn from the audience's side: the places are built to be seen from there
  lag: 7, // how closely it keeps up, per second
  still: [2.4, 1.6], // with reduced motion it stands, and cuts once the body is this far to the side, or this far off in depth,
  within: 0.9, // or sooner: before its side passes this much of the way from the middle of the picture to the edge
  wide: 0.35, // metres from the middle of the body to its side
};

/**
 * A camera behind the visitor. `front` is the yaw the audience looks along (into the place). update() gives
 * { position, target, fov, heading }; `heading` is what toward() and createVisitor().update() take.
 * With `calm` (reduced motion) it never moves: it stands behind where the body was, and cuts when the body walks off.
 */
export function createChase(body, { front = Math.PI, ...more } = {}) {
  const c = { ...CHASE, ...more };
  let heading = front;
  let at = { x: body.x, z: body.z };
  let was = null; // calm or not, the last time

  function update(dt, { calm = false, aspect = 16 / 9 } = {}) {
    const fov = aspect < 1 ? c.lens[1] : c.lens[0];
    if (calm !== was) { was = calm; heading = calm ? front : heading; at = { x: body.x, z: body.z }; }
    if (calm) {
      const dx = body.x - at.x;
      const dz = body.z - at.z;
      const side = Math.abs(-Math.cos(heading) * dx + Math.sin(heading) * dz);
      const ahead = Math.sin(heading) * dx + Math.cos(heading) * dz;
      const half = Math.tan((fov * Math.PI) / 360) * aspect * (c.back + ahead); // of the picture, as far off as the body is
      if (side > Math.min(c.still[0], c.within * half - c.wide) || Math.abs(ahead) > c.still[1]) at = { x: body.x, z: body.z };
    } else {
      // Round behind somebody who walks across the picture; somebody who walks toward it is left to come.
      const going = clamp(Math.hypot(body.vx, body.vz) / PACE.walk, 0, 1);
      heading += Math.sin(angleDelta(heading, body.yaw)) * c.drift * going * dt;
      heading = front + clamp(angleDelta(front, heading), -c.most, c.most);
      const k = damp(c.lag, dt);
      at.x += (body.x - at.x) * k;
      at.z += (body.z - at.z) * k;
    }
    return {
      heading,
      position: [at.x - Math.sin(heading) * c.back, c.up, at.z - Math.cos(heading) * c.back],
      target: [at.x, c.look, at.z],
      fov,
    };
  }
  return { update, get heading() { return heading; }, cut() { at = { x: body.x, z: body.z }; } };
}
