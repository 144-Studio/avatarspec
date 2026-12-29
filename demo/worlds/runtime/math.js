// Small shared maths. Metres, seconds, radians. A yaw of 0 faces +z (the glTF and VRM 1.0 convention);
// forward is (sin yaw, cos yaw) and the body's left is (cos yaw, -sin yaw), both as (x, z).

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
/** A plain number from the page's address, held between lo and hi; null for anything else, so a link cannot ask for a picture too big to draw. */
export const asked = (text, lo, hi) => (/^\d+(\.\d+)?$/.test(text ?? '') ? clamp(Number(text), lo, hi) : null);
/** Whatever `promise` gives, or null once `ms` have passed without it. */
export const within = (promise, ms) => new Promise((done, fail) => { const late = setTimeout(done, ms, null); promise.then(done, fail).finally(() => clearTimeout(late)); });
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
export const smoothstep = (a, b, v) => smooth((v - a) / (b - a));

/** The signed difference `to - from`, wrapped to [-PI, PI]. */
export const angleDelta = (from, to) => {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/** Frame-rate independent approach: the share of the gap closed in `dt` at `rate` per second. */
export const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

/** A critically damped spring on a number: `s.v` value, `s.d` velocity. */
export function spring(s, target, omega, dt) {
  const x = s.v - target;
  const e = Math.exp(-omega * dt);
  const k = (s.d + omega * x) * dt;
  s.v = target + (x + k) * e;
  s.d = (s.d - omega * k) * e;
  return s.v;
}

/** A small seeded generator (mulberry32), so a recording is the same every time it is made. */
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A stable 32-bit number from a string, for seeding. */
export function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** How a head shares a look with the eyes: it does `share` of a turn of at most `most` radians, and none past `behind`. */
export const HEAD = { share: 0.55, most: 1.15, behind: 2.3 };
