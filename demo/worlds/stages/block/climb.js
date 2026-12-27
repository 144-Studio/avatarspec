// How somebody full-size gets out of a picture frame that is smaller than they are: they come up to it, the hands
// take the bottom rail, the head leans out, the body climbs up behind it, and one foot steps over, then the other. Nothing
// is ever stretched; what is still behind the paper is seen through the frame (opening.js). All of it is a function of k,
// 0 in the picture to 1 standing, so a jump into the middle lands on the same picture. Heights from the ground and depths
// from the paper, in metres.

import { clamp, smoothstep } from '../../runtime/math.js';

/** A smooth curve through [k, value] pairs that never overshoots them. */
function curve(keys) {
  const slope = keys.slice(1).map(([x, y], i) => (y - keys[i][1]) / (x - keys[i][0]));
  const lean = keys.map((_, i) => { const [a, b] = [slope[i - 1], slope[i]]; return a === undefined || b === undefined || a * b <= 0 ? 0 : (2 * a * b) / (a + b); });
  return (x) => {
    if (x <= keys[0][0]) return keys[0][1];
    let i = 0;
    while (i < keys.length - 1 && x > keys[i + 1][0]) i += 1;
    if (i === keys.length - 1) return keys[i][1];
    const [[x0, y0], [x1, y1]] = [keys[i], keys[i + 1]];
    const h = x1 - x0;
    const t = (x - x0) / h;
    return y0 * (1 + 2 * t) * (1 - t) ** 2 + lean[i] * h * t * (1 - t) ** 2 + y1 * t * t * (3 - 2 * t) + lean[i + 1] * h * t * t * (t - 1);
  };
}

export const LANDS = { left: 0.63, right: 0.85 }; // when each foot comes down
export const GRABS = 0.27; // when the hands take the rail

const hips = {
  y: curve([[0, 0.14], [0.2, 0.17], [0.33, 0.24], [0.47, 0.6], [0.56, 0.58], [0.63, 0.41], [0.74, 0.43], [0.85, 0.41], [1, 0.47]]),
  z: curve([[0, -0.62], [0.2, -0.42], [0.34, -0.36], [0.47, -0.2], [0.63, 0.16], [0.74, 0.26], [0.85, 0.42], [0.96, 0.5]]),
};
const bow = curve([[0, 0.06], [0.14, 0.16], [0.34, 1], [0.47, 0.62], [0.63, 0.32], [0.74, 0.26], [0.85, 0.16], [1, 0]]);
const RAIL = 0.42; // high enough for a shoe to clear the rail
const SPLAY = 0.17; // and far enough out for the first one to go round the hem
// Until a foot sets out it hangs behind the paper, lower than the ground: a bent knee would come through the smock.
const feet = {
  left: { y: curve([[0.3, -0.25], [0.46, RAIL], [0.56, RAIL], [0.63, 0]]), z: curve([[0.36, -0.3], [0.46, -0.2], [0.56, 0.2], [0.63, 0.36]]), out: curve([[0.38, 0.05], [0.47, SPLAY], [0.55, SPLAY], [0.63, 0.02]]) },
  // The second one comes over behind the smock and is only seen as it drops below the hem.
  right: { y: curve([[0.3, -0.25], [0.46, 0.05], [0.54, 0.1], [0.62, 0.32], [0.7, RAIL], [0.77, RAIL], [0.82, 0.1], [0.85, 0]]), z: curve([[0.62, -0.25], [0.7, -0.18], [0.77, 0.1], [0.82, 0.34], [0.85, 0.5]]), out: curve([[0.6, 0.03], [0.7, -0.02], [0.78, -0.02], [0.85, 0]]) },
};

/** Where everything is at k. `hold` is how firmly the hands have the rail, `over` how far above and behind it they still are, `spread` how far the arms are out for balance. */
export function climbing(k) {
  const give = (at, much) => (k > at ? Math.exp(-(k - at) * 16) * Math.sin(clamp((k - at) * 30, 0, Math.PI)) * much : 0); // the knees take the landing
  return {
    y: hips.y(k) - give(LANDS.left, 0.05) - give(LANDS.right, 0.07),
    z: hips.z(k),
    bow: bow(k),
    feet: Object.fromEntries(['left', 'right'].map((side) => [side, { y: feet[side].y(k), z: feet[side].z(k), out: feet[side].out(k), down: k >= LANDS[side] }])),
    hold: smoothstep(0.08, 0.17, k) * (1 - smoothstep(0.42, 0.52, k)),
    over: 1 - smoothstep(0.18, GRABS, k), // the hands come up behind the paper and down onto the rail, never through it
    spread: smoothstep(0.46, 0.6, k) * (1 - smoothstep(0.84, 1, k)),
    settle: smoothstep(0, 0.075, k), // the drawing moves until its face is on the head behind it
    loose: smoothstep(0.06, 0.1, k), // the rest of the drawing goes
    flat: 1 - smoothstep(0.08, 0.13, k), // and then its face, which leaves the head there
  };
}

/** How far the frame rocks, radians, `t` seconds after somebody starts to leave it; the whole way out takes `ms`. */
export function rocking(t, ms) {
  let out = 0;
  for (const [k, much] of [[0.19, 0.014], [GRABS, 0.03], [0.44, 0.035], [0.72, -0.03]]) {
    const since = t - (k * ms) / 1000;
    if (since > 0) out += much * Math.exp(-since * 3.2) * Math.sin(since * 13);
  }
  return out;
}
