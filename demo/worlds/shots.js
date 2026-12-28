// Authored cameras: a cut between framings, and inside each one a slow move. Every framing stays on the same side of
// the people who are talking and at their eye level.

import { smooth } from './runtime/math.js';

/**
 * shots: [{ at, across, from: [position, target], to: [position, target] }], by time. `across` metres always fit the width, or
 * [at its start, at its end].
 * `lens`: how wide it sees, in degrees from top to bottom, when a shot needs its own.
 * upright: the same for a tall picture, such as a phone's, when it needs its own.
 */
export function createCamera(flat, duration, upright = null) {
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  return function aim(camera, t, still = false) {
    const own = upright && camera.aspect < 0.8;
    const shots = own ? upright : flat;
    let i = shots.length - 1;
    while (i > 0 && t < shots[i].at) i -= 1;
    const shot = shots[i];
    const end = shots[i + 1]?.at ?? duration;
    const k = still ? 0.5 : (t - shot.at) / (end - shot.at);
    const e = k * 0.5 + smooth(k) * 0.5; // almost even, soft at both ends
    const target = mix(shot.from[1], shot.to[1], e);
    let position = mix(shot.from[0], shot.to[0], e);
    const tall = camera.aspect < 1;
    camera.fov = shot.lens ?? (tall ? 38 : 26);
    // A narrow picture steps back until the same people fit across it.
    const far = Math.hypot(...position.map((v, a) => v - target[a]));
    const wide = Array.isArray(shot.across) ? shot.across[0] + (shot.across[1] - shot.across[0]) * e : shot.across ?? 2.6;
    const fit = wide / (2 * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect);
    const back = Math.max(fit / far, tall && !own ? 0.9 : own ? 0 : 1);
    position = position.map((v, a) => target[a] + (v - target[a]) * back);
    camera.position.fromArray(position);
    camera.lookAt(...target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    return i;
  };
}
