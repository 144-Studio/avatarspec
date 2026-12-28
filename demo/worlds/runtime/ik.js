// Two-bone inverse kinematics on plain { x, y, z } points: where is the knee (or elbow), given both ends?

/**
 * hip and ankle are the ends, upper and lower the bone lengths, bend the direction the joint points toward.
 * Returns the joint and the end actually reached (`end`), which equals `ankle` whenever the leg is long enough.
 */
export function twoBone(hip, ankle, upper, lower, bend) {
  let dx = ankle.x - hip.x;
  let dy = ankle.y - hip.y;
  let dz = ankle.z - hip.z;
  const full = Math.hypot(dx, dy, dz) || 1e-6;
  const d = Math.min(Math.max(full, Math.abs(upper - lower) + 1e-4), (upper + lower) * 0.9995);
  dx /= full; dy /= full; dz /= full;
  const along = (upper * upper - lower * lower + d * d) / (2 * d);
  const out = Math.sqrt(Math.max(upper * upper - along * along, 0));
  const dot = bend.x * dx + bend.y * dy + bend.z * dz; // the bend direction, square to the leg
  let bx = bend.x - dx * dot;
  let by = bend.y - dy * dot;
  let bz = bend.z - dz * dot;
  const n = Math.hypot(bx, by, bz) || 1e-6;
  bx /= n; by /= n; bz /= n;
  return {
    joint: { x: hip.x + dx * along + bx * out, y: hip.y + dy * along + by * out, z: hip.z + dz * along + bz * out },
    end: { x: hip.x + dx * d, y: hip.y + dy * d, z: hip.z + dz * d },
  };
}

/** The highest hips can be so that both ankles stay in reach. */
export function hipHeight(rest, hips, ankles, legLength) {
  let y = rest;
  for (const side of ['left', 'right']) {
    const across = Math.hypot(ankles[side].x - hips[side].x, ankles[side].z - hips[side].z);
    y = Math.min(y, ankles[side].y + Math.sqrt(Math.max(legLength * legLength - across * across, 0.01)));
  }
  return y;
}
