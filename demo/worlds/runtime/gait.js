// Footstep planner. Give it where the body is and how fast it moves, once per drawn frame; it answers where each
// foot is. A foot on the ground keeps its world position until it lifts, so feet cannot slide: the legs follow the
// feet (see ik.js), never the other way round. It works the same for a live body and for a replayed recording,
// because it only reads the root pose. No renderer and no DOM.

import { angleDelta, clamp, lerp, smooth, smoothstep } from './math.js';

export const GAIT = {
  hipWidth: 0.095, // half the distance between the feet
  legLength: 0.46,
  footLift: 0.075,
  swing: 0.27, // seconds a foot is in the air at walking speed
  support: 0.07, // seconds both feet are down between steps
  slowest: 0.12, // below this speed the body is standing, and steps only to fix its stance
  restError: 0.045, // metres a standing foot may be out of place before it steps
  restTurn: 0.3, // radians a standing foot may be turned away from the body before it steps
  toe: 0.12, // ankle to the ball of the foot, the point a lifting heel turns about
  roll: 0.65, // the most a heel lifts before the foot leaves the ground, radians
};

const SIDES = ['left', 'right'];
const SIGN = { left: 1, right: -1 };

export function createGait(options = {}) {
  const g = { ...GAIT, ...options };
  const feet = {
    left: { x: 0, z: 0, yaw: 0, y: 0, pitch: 0, planted: true, plantedFor: 1 },
    right: { x: 0, z: 0, yaw: 0, y: 0, pitch: 0, planted: true, plantedFor: 1 },
  };
  let swing = null; // { side, t, duration, from }
  let last = 'right';
  let down = 1; // seconds since the last landing
  let started = false;
  const landings = []; // feet that touched down in the latest update, for sound

  const home = (side, x, z, yaw) => ({
    x: x + Math.cos(yaw) * g.hipWidth * SIGN[side],
    z: z - Math.sin(yaw) * g.hipWidth * SIGN[side],
  });

  /** 0 while a planted foot is in easy reach of its hip, 1 when the leg is nearly straight out: time to hurry the next step. */
  const strain = (side, root) => {
    const h = home(side, root.x, root.z, root.yaw);
    return feet[side].planted ? smoothstep(0.6, 0.85, Math.hypot(feet[side].x - h.x, feet[side].z - h.z) / g.legLength) : 0;
  };

  /** Puts both feet under the body at once: the first frame, a seek, or a jump. */
  function reset(root) {
    for (const side of SIDES) {
      const h = home(side, root.x, root.z, root.yaw);
      Object.assign(feet[side], { x: h.x, z: h.z, yaw: root.yaw + SIGN[side] * 0.1, y: 0, pitch: 0, planted: true, plantedFor: 1 });
    }
    swing = null;
    down = 1;
    started = true;
  }

  /** root: { x, z, yaw, vx, vz, yawRate } */
  function update(root, dt) {
    landings.length = 0;
    if (!started) reset(root);
    const speed = Math.hypot(root.vx, root.vz);
    const moving = speed > g.slowest;
    // Quicker feet for a faster body; a standing step is gentler.
    const duration = moving ? lerp(0.3, g.swing, clamp(speed / 1.1, 0, 1)) : 0.3;
    const support = moving ? lerp(0.12, g.support, clamp(speed / 1.1, 0, 1)) : 0.09;
    const stance = duration + support * 2; // how long the next planted foot will carry the body

    for (const side of SIDES) if (feet[side].planted) feet[side].plantedFor += dt;
    down += dt;

    if (!swing) {
      const error = {};
      for (const side of SIDES) {
        const h = home(side, root.x, root.z, root.yaw);
        const out = Math.hypot(feet[side].x - h.x, feet[side].z - h.z);
        const turn = Math.abs(angleDelta(feet[side].yaw, root.yaw + SIGN[side] * 0.1));
        error[side] = Math.max(out / g.restError, turn / g.restTurn);
      }
      const worst = error.left > error.right ? 'left' : 'right';
      // Walking alternates. Setting off, or standing, moves the foot that is most out of place.
      const alternate = last === 'left' ? 'right' : 'left';
      let side = null;
      if (moving && down >= support * (1 - strain(alternate, root))) side = down > 0.5 ? worst : alternate;
      else if (!moving && down >= support && error[worst] > 1) side = worst;
      if (side) {
        const f = feet[side];
        swing = { side, t: 0, duration, from: { x: f.x, z: f.z, yaw: f.yaw, pitch: f.pitch, y: f.y } };
        f.planted = false;
        f.plantedFor = 0;
      }
    }

    if (swing) {
      const f = feet[swing.side];
      swing.t += dt * (1 + 1.6 * strain(swing.side === 'left' ? 'right' : 'left', root));
      const p = clamp(swing.t / swing.duration, 0, 1);
      const left = Math.max(swing.duration - swing.t, 0);
      // Where the body will be when this foot lands, plus half the ground it covers while the foot is down.
      const yawThen = root.yaw + clamp((root.yawRate || 0) * (left + stance * 0.35), -0.6, 0.6);
      const ahead = left + (moving ? stance * 0.5 : 0);
      const reach = clamp(speed * ahead, 0, g.legLength * 0.95);
      const dx = speed > 1e-4 ? root.vx / speed : 0;
      const dz = speed > 1e-4 ? root.vz / speed : 0;
      const h = home(swing.side, root.x + dx * reach, root.z + dz * reach, yawThen);
      const target = { x: h.x, z: h.z, yaw: yawThen + SIGN[swing.side] * 0.1 };
      const e = smooth(p);
      const length = Math.hypot(target.x - swing.from.x, target.z - swing.from.z);
      f.x = lerp(swing.from.x, target.x, e);
      f.z = lerp(swing.from.z, target.z, e);
      f.yaw = swing.from.yaw + angleDelta(swing.from.yaw, target.yaw) * e;
      const lift = g.footLift * clamp(0.45 + length * 1.6, 0.45, 1.15);
      f.y = lerp(swing.from.y, 0, e) + Math.sin(Math.PI * Math.pow(p, 0.85)) * lift;
      // The heel leaves first; the toe comes up a little before the foot lands flat.
      f.pitch = lerp(swing.from.pitch, 0, smoothstep(0, 0.5, p)) - Math.sin(Math.PI * smoothstep(0.35, 1, p)) * 0.22 * clamp(speed, 0, 1);
      if (p >= 1) {
        Object.assign(f, { x: target.x, z: target.z, yaw: target.yaw, y: 0, pitch: 0, planted: true, plantedFor: 0 });
        last = swing.side;
        landings.push({ side: swing.side, x: f.x, z: f.z, speed });
        swing = null;
        down = 0;
      }
    }

    // A planted foot that the body has walked past rolls onto its toe. The toe stays where it is.
    for (const side of SIDES) {
      const f = feet[side];
      if (!f.planted) continue;
      const fx = Math.sin(f.yaw);
      const fz = Math.cos(f.yaw);
      const behind = (root.x - f.x) * fx + (root.z - f.z) * fz;
      const want = moving ? smoothstep(0.05, g.legLength * 0.6, behind) * g.roll : 0;
      f.pitch += clamp(want - f.pitch, -6 * dt, 6 * dt);
      f.y = 0;
    }
    return feet;
  }

  /** The ankle's offset from the foot's flat position when it rolls about the ball of the foot. */
  function ankle(side, height) {
    const f = feet[side];
    const s = Math.sin(Math.max(f.pitch, 0));
    const c = Math.cos(Math.max(f.pitch, 0));
    const up = height * c + g.toe * s;
    const forward = g.toe - g.toe * c + height * s;
    return {
      x: f.x + Math.sin(f.yaw) * forward,
      y: f.y + up,
      z: f.z + Math.cos(f.yaw) * forward,
    };
  }

  return { feet, landings, reset, update, ankle, settings: g };
}
