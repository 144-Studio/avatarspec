// What the street is made of: brick, stone, paint, glass, wet asphalt and paving, and the damp air between them.

import * as THREE from '../../vendor/three.webgpu.js';
import {
  Fn, abs, atan, attribute, cameraPosition, cameraViewMatrix, clamp, cubeTexture, dot, exp, float, floor, fract, hash, interleavedGradientNoise, max, min, mix, normalMap, normalWorld,
  normalize, output, positionWorld, positionWorldDirection, pow, reflect, screenCoordinate, screenUV, select, sin, smoothstep, sqrt, step, texture, transformNormalByViewMatrix, uniform, uv, vec2, vec3, vec4,
} from '../../vendor/three.tsl.js';
import { KERB } from './place.js';

const loader = new THREE.TextureLoader();
const here = new URL('./textures/', import.meta.url);

/** The scans (see SOURCES.md): colour, and a second picture with the normal in red and green and the height in blue. */
export async function loadTextures(sharp = 8) {
  const one = async (file, colour) => {
    const t = await loader.loadAsync(new URL(file, here).href);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = sharp;
    if (colour) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const names = ['brick', 'asphalt', 'paving', 'plaster'];
  const all = await Promise.all(names.flatMap((n) => [one(`${n}-colour.webp`, true), one(`${n}-surface.jpg`, false)]));
  return { noise: noiseTexture(), ...Object.fromEntries(names.map((n, i) => [n, { colour: all[i * 2], surface: all[i * 2 + 1] }])) };
}

/** Four soft noises that tile, one per channel. Everything uneven on the street comes from here. */
function noiseTexture(size = 256) {
  const data = new Uint8Array(size * size * 4);
  const layers = [[3, 6], [5, 6], [11, 5], [28, 4]]; // [cells across, octaves]
  layers.forEach(([cells, octaves], channel) => {
    const sum = new Float32Array(size * size);
    for (let o = 0, n = cells, weight = 1; o < octaves && n <= size; o += 1, n *= 2, weight *= 0.52) {
      const grid = new Float32Array(n * n);
      let seed = (channel + 1) * 7919 + o * 104729;
      for (let i = 0; i < grid.length; i += 1) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; grid[i] = ((seed >>> 8) & 0xffff) / 0xffff; }
      const ease = (v) => v * v * (3 - 2 * v);
      for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
        const [gx, gy] = [(x / size) * n, (y / size) * n];
        const [ix, iy] = [Math.floor(gx), Math.floor(gy)];
        const [fx, fy] = [ease(gx - ix), ease(gy - iy)];
        const at = (a, b) => grid[((iy + b) % n) * n + ((ix + a) % n)];
        sum[y * size + x] += weight * ((at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy);
      }
    }
    let [lo, hi] = [Infinity, -Infinity];
    for (const v of sum) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    for (let i = 0; i < sum.length; i += 1) data[i * 4 + channel] = Math.round(((sum[i] - lo) / (hi - lo)) * 255);
  });
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// ---------- air ----------

const colour = (hex, k = 1) => { const c = new THREE.Color(hex).multiplyScalar(k); return vec3(c.r, c.g, c.b); };

/** Damp air: things fade with distance, and every lamp has a halo worked out along the line of sight, so it sits in depth. */
export function createAir(lamps) {
  const halo = (direction, distance) => {
    let sum = vec3(0);
    for (const { at, hex, haze } of lamps) {
      const q = cameraPosition.sub(vec3(...at));
      const b = dot(direction, q);
      const c = sqrt(max(dot(q, q).sub(b.mul(b)), 0.012));
      sum = sum.add(colour(hex, haze).mul(atan(distance.add(b).div(c)).sub(atan(b.div(c))).div(c)));
    }
    return sum;
  };
  const far = colour('#21425c', 0.6);
  const sky = (d) => mix(mix(colour('#33505f', 0.75), colour('#15293a', 0.9), smoothstep(0, 0.22, d.y)), colour('#08131f', 0.9), smoothstep(0.12, 0.75, d.y));
  const line = positionWorld.sub(cameraPosition);
  const distance = line.length();
  const fade = float(1).sub(exp(max(distance.sub(6), 0).mul(-0.0125)));
  return {
    sky,
    background: Fn(() => { const d = positionWorldDirection.toVar(); return sky(d).add(halo(d, float(90))); })(),
    fog: Fn(() => vec4(mix(output.rgb, far, fade).add(halo(line.div(distance), distance)), output.a))(),
  };
}

// ---------- walls and things ----------

const decode = (s, strength) => { const n = s.rg.mul(2).sub(1).mul(strength); return vec3(n, sqrt(max(float(1).sub(dot(n, n)), 0.05))).mul(0.5).add(0.5); };

/**
 * Light from the lamps along the side street that are too far from the people to be real lights. They stand in two even
 * rows, so two sums cover them all.
 */
const rows = (n) => {
  let sum = vec3(0);
  for (const [x, z0, hex, k] of [[2.72, -21.6, '#ffc98a', 7], [9.95, -13.6, '#ffc98a', 7]]) {
    const row = clamp(floor(positionWorld.z.sub(z0).negate().div(16).add(0.5)), 0, 2).toVar();
    const to = vec3(float(x).sub(positionWorld.x), float(3.7).sub(positionWorld.y), float(z0).sub(row.mul(16)).sub(positionWorld.z)).toVar();
    const d2 = dot(to, to).add(0.35).toVar();
    sum = sum.add(colour(hex, k).mul(max(dot(n, to).div(sqrt(d2)), 0.04)).div(d2));
  }
  return sum;
};

export function createSurfaces(tex, { glass }) {
  const tint = attribute('color', 'vec3');
  const surf = attribute('surf', 'vec2');
  const noise = (p) => texture(tex.noise, p);
  const at = uv();
  const low = smoothstep(1.1, 0, positionWorld.y); // splashed and dirty near the ground

  const brick = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  {
    const p = at.div(1.06);
    const s = texture(tex.brick.surface, p).toVar();
    const n = noise(at.div(vec2(6.3, 9.1))).toVar();
    const streak = noise(at.mul(vec2(0.9, 0.05))).b;
    const c = texture(tex.brick.colour, p).rgb;
    const even = mix(vec3(dot(c, vec3(0.3, 0.55, 0.15))), c, 0.75).mul(mix(1, 0.72, smoothstep(0.35, 0.8, dot(c, vec3(0.33))))); // the palest bricks would show how often the picture repeats
    const albedo = even.mul(tint).mul(mix(0.5, 1.15, n.g)).mul(mix(0.7, 1.05, streak)).mul(mix(1, 0.5, low));
    brick.colorNode = albedo.mul(mix(0.45, 1, smoothstep(0.1, 0.6, s.b)));
    brick.normalNode = normalMap(decode(s, 1.25));
    brick.roughnessNode = mix(mix(0.92, 0.62, n.r), 0.42, low);
    brick.emissiveNode = albedo.mul(rows(normalWorld)).mul(0.32);
  }

  const stone = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  {
    const s = texture(tex.plaster.surface, at.div(0.8)).toVar();
    const n = noise(at.div(vec2(3.1, 4.3))).toVar();
    const streak = noise(at.mul(vec2(0.31, 0.035)).add(0.37)).b;
    const albedo = texture(tex.plaster.colour, at.div(2)).rgb.mul(2.6).mul(tint).mul(mix(0.55, 1.1, n.g)).mul(mix(0.72, 1.08, streak)).mul(mix(1, 0.55, low));
    stone.colorNode = albedo;
    stone.normalNode = normalMap(decode(s, 1.6));
    stone.roughnessNode = mix(surf.x, surf.x.mul(0.55), max(low, smoothstep(0.55, 0.8, n.b)));
    stone.emissiveNode = albedo.mul(rows(normalWorld)).mul(0.32);
  }

  const paint = new THREE.MeshStandardNodeMaterial(); // woodwork, iron, plastic: colour and shine come with the piece
  {
    const n = noise(at.mul(0.55)).toVar();
    const fine = noise(at.mul(3.1)).a;
    paint.colorNode = tint.mul(mix(0.88, 1.06, n.g)).mul(mix(1, 0.7, low.mul(n.b)));
    paint.roughnessNode = clamp(surf.x.add(n.r.sub(0.5).mul(0.1)).add(fine.sub(0.5).mul(0.05)).add(low.mul(n.b).mul(0.2)), 0.08, 1);
    paint.metalnessNode = surf.y;
    paint.emissiveNode = tint.mul(rows(normalWorld)).mul(0.25);
  }

  const lamp = new THREE.MeshBasicNodeMaterial(); // things that shine
  lamp.colorNode = tint.mul(surf.x);

  const inside = new THREE.MeshBasicNodeMaterial(); // the shop's inside: its light was worked out once, when it was built
  {
    const n = normalWorld;
    const view = positionWorld.sub(cameraPosition).normalize();
    // glazed tiles behind the shelves: each its own tone and tilt, with joints between
    const row = floor(at.y.div(0.075));
    const t = vec2(at.x.div(0.15).add(row.mul(0.5)), at.y.div(0.075));
    const own = hash(floor(t.x).add(row.mul(71)).add(3000)).toVar();
    const wavy = noise(at.mul(2.3)).rg.sub(0.5).mul(vec2(0.05, 0.1)); // cut by hand, so no edge is quite straight
    const j = fract(t).sub(0.5).add(wavy).abs();
    const joint = smoothstep(0.5, 0.465, j.x).mul(smoothstep(0.5, 0.43, j.y)).toVar();
    const tiled = step(0.9, surf.y).toVar();
    const wood = step(0.4, surf.y).mul(tiled.oneMinus());
    const glaze = noise(at.mul(5.3).add(own.mul(7))).g;
    const tiles = mix(vec3(0.62, 0.58, 0.52), mix(vec3(0.86, 0.84, 0.8), vec3(1.03, 1.02, 1.0), own).mul(mix(0.9, 1.06, glaze)), joint);
    // whatever is glazed or glass shows the row of lamps over the counter: follow the reflection to where they hang
    const tilt = vec3(hash(own.mul(911)).sub(0.5).mul(0.09), hash(own.mul(377)).sub(0.5).mul(0.09), 0).add(vec3(wavy.mul(0.5), 0)).mul(tiled);
    const bounce = reflect(view, n.add(tilt).normalize()).toVar();
    const hit = positionWorld.add(bounce.mul(float(-6.6).sub(positionWorld.z).div(max(bounce.z, 0.05)))).toVar();
    const off = vec2(fract(hit.x.add(8.3).div(1.4).add(0.5)).sub(0.5).mul(1.4), hit.y.sub(2.12));
    const lamps = exp(dot(off, off).mul(-26)).mul(step(0.05, bounce.z)).mul(step(hit.x, -3.3));
    const glint = lamps.mul(mix(1.7, 0.42, tiled)).mul(mix(surf.x, joint, tiled));
    // light comes through the thin edges of a bottle and hardly through its middle
    const facing = abs(dot(view, n));
    const through = mix(1, mix(1.9, 0.62, smoothstep(0.1, 0.75, facing)), min(surf.x, 1).mul(tiled.oneMinus()));
    const grain = mix(0.84, 1.08, noise(at.mul(vec2(0.35, 4.5))).a);
    inside.colorNode = tint.mul(through).mul(mix(1, grain, wood)).mul(mix(0.82, 1.1, noise(at.mul(0.7)).g)).mul(mix(vec3(1), tiles, tiled)).add(vec3(1, 0.78, 0.52).mul(glint));
  }

  // ---------- glass ----------

  const wobble = (k) => normalize(normalWorld.add(noise(at.div(1.7)).rgb.sub(0.5).mul(k)));
  const sight = positionWorld.sub(cameraPosition).normalize();
  const shine = (n) => { const facing = abs(dot(sight, n)); return cubeTexture(glass, reflect(sight, n)).rgb.mul(float(0.05).add(pow(float(1).sub(facing), 5).mul(0.95))); };

  /** A room behind each pane: the line of sight is followed to the wall, floor or ceiling it meets. */
  const room = Fn(() => {
    const pane = attribute('pane', 'vec4');
    const [w, h, seed] = [pane.x, pane.y, pane.z];
    const shop = step(5, pane.w);
    const lit = pane.w.sub(shop.mul(10));
    const n = normalWorld.toVar();
    const d = vec3(dot(sight, vec3(n.z, 0, n.x.negate())), sight.y, max(dot(sight, n).negate(), 0.02)).toVar();
    const p = vec3(at, 0).toVar();
    const r1 = fract(seed.mul(17.31)).toVar();
    const r2 = fract(seed.mul(71.7)).toVar();
    const r3 = fract(seed.mul(233.1)).toVar();
    const lo = vec3(float(-0.5).sub(r1), mix(-0.85, 0, shop), 0).toVar();
    const hi = vec3(w.add(0.5).add(r2), h.add(0.4), mix(2.6, 4.2, r3)).toVar();
    const t3 = mix(lo, hi, step(0, d)).sub(p).div(select(abs(d).lessThan(0.0001), vec3(0.0001), d)).toVar();
    const t = min(t3.x, min(t3.y, t3.z)).toVar();
    const q = p.add(d.mul(t)).toVar();
    const back = step(t3.z, t.add(0.0001)).toVar();
    const level = step(t3.y, t.add(0.0001)).mul(back.oneMinus()).toVar();
    // walls, floor, ceiling
    const wall = mix(vec3(0.62, 0.5, 0.36), vec3(0.42, 0.5, 0.46), step(0.6, r1)).mul(mix(0.75, 1.1, r2));
    const skin = mix(wall, mix(vec3(0.2, 0.12, 0.07), vec3(0.78, 0.74, 0.66), step(1, q.y)), level).toVar();
    // on the back wall: a picture, a door, or a shop's shelves
    const f = vec2(q.x.sub(lo.x).div(hi.x.sub(lo.x)), q.y.sub(lo.y).div(hi.y.sub(lo.y))).toVar();
    const frame = max(abs(f.x.sub(mix(0.3, 0.7, r3))).mul(6), abs(f.y.sub(0.62)).mul(5));
    skin.assign(mix(skin, mix(vec3(0.05), vec3(r1, r2, r3).mul(0.4), step(frame, 0.82)), step(frame, 1).mul(back).mul(shop.oneMinus())));
    const door = step(abs(f.x.sub(mix(0.78, 0.22, r3))), 0.13).mul(step(f.y, 0.72)).mul(back).mul(shop.oneMinus());
    skin.assign(mix(skin, vec3(0.16, 0.11, 0.08), door.mul(step(0.35, r2))));
    const wide = select(r1.lessThan(0.4), float(0.13), select(r1.lessThan(0.7), float(0.34), float(0.62))).toVar();
    const tall = select(r1.lessThan(0.4), float(0.38), select(r1.lessThan(0.7), float(0.52), float(0.95))).toVar();
    const along = q.x.add(q.z).div(wide).toVar();
    const up = q.y.div(tall).toVar();
    const cell = vec2(floor(along), floor(up)).toVar();
    const pick = hash(cell.x.add(cell.y.mul(57)).add(seed.mul(900))).toVar();
    const goods = mix(vec3(0.55, 0.2, 0.1), vec3(0.16, 0.34, 0.3), pick).mul(mix(0.4, 1.5, fract(pick.mul(7.7))));
    const filled = smoothstep(0.02, -0.02, fract(up).sub(mix(0.3, 0.85, fract(pick.mul(3.3))))).mul(smoothstep(0.06, 0.12, fract(along))).mul(step(0.18, fract(pick.mul(13.7))));
    skin.assign(mix(skin, mix(wall.mul(0.55), goods, filled), shop.mul(level.oneMinus()).mul(step(q.y, 2.2)).mul(step(0.35, q.y))));
    // one lamp, and corners that get less of it
    const to = q.sub(vec3(w.mul(mix(0.3, 0.7, r2)), h.add(0.05), hi.z.mul(0.5)));
    const light = float(1.5).div(dot(to, to).add(0.55)).add(0.12).toVar();
    light.mulAssign(mix(0.55, 1, smoothstep(0, 0.12, min(min(f.x, f.x.oneMinus()), min(f.y, f.y.oneMinus())))));
    const warm = mix(vec3(1, 0.62, 0.3), vec3(1, 0.86, 0.66), r3);
    const seen = skin.mul(light).mul(warm).toVar();
    // curtains or a blind, just behind the glass, glowing a little with the light behind them
    const c = p.add(d.mul(float(0.09).div(d.z))).toVar();
    const open = mix(0.1, 0.36, r1);
    const cloth = max(step(c.x, w.mul(open)), step(w.mul(open.oneMinus()), c.x)).toVar();
    const fold = sin(c.x.mul(58).add(sin(c.y.mul(2.1).add(seed.mul(40))).mul(0.8))).mul(0.5).add(0.5);
    const blind = step(h.mul(mix(0.3, 0.75, r3)), c.y).mul(step(0.62, r2));
    cloth.assign(mix(cloth, blind, step(0.62, r2)).mul(shop.oneMinus()));
    const hang = mix(vec3(0.75, 0.6, 0.42), vec3(0.6, 0.3, 0.22), step(0.55, r3)).mul(warm).mul(mix(mix(0.22, 0.5, fold), 0.5, step(0.62, r2)));
    seen.assign(mix(seen, hang, cloth));
    // the wall's thickness shades the edges of the pane
    const edge = smoothstep(0, 0.07, min(min(at.x, w.sub(at.x)), min(at.y, h.sub(at.y))));
    return seen.mul(lit).mul(mix(0.6, 1, edge)).mul(1.7).add(vec3(0.0016, 0.002, 0.0028));
  });
  const pane = new THREE.MeshBasicNodeMaterial();
  pane.colorNode = room().add(shine(wobble(0.004)));
  const paneOnly = new THREE.MeshBasicNodeMaterial(); // while the reflections themselves are being photographed
  paneOnly.colorNode = room();

  /** The far side of the front road, which only the glass ever shows: dark houses, a few lit windows, a shop, a lamp. */
  const across = Fn(() => {
    const d = reflect(sight, wobble(0.006)).toVar();
    const p = positionWorld.add(d.mul(float(15).sub(positionWorld.z).div(max(d.z, 0.05)))).toVar();
    const cell = vec2(p.x.div(2.3), p.y.div(3.1)).toVar();
    const id = floor(cell);
    const f = fract(cell).sub(0.5).abs();
    const own = hash(id.x.add(id.y.mul(37)).add(400)).toVar();
    const soft = 0.13;
    const window = smoothstep(0.24 + soft, 0.24 - soft, f.x).mul(smoothstep(0.3 + soft, 0.3 - soft, f.y)).mul(step(3.1, p.y));
    const shop = smoothstep(0.46 + soft, 0.46 - soft, f.x).mul(smoothstep(2.7, 2.4, p.y)).mul(smoothstep(0.4, 0.7, p.y)).mul(step(0.62, hash(id.x.add(90))));
    const warm = mix(vec3(1, 0.6, 0.28), vec3(0.85, 0.86, 0.8), step(0.7, fract(own.mul(9.1))));
    const house = vec3(0.02, 0.024, 0.03).add(warm.mul(window).mul(step(0.66, own)).mul(own.mul(0.5))).add(warm.mul(shop).mul(0.42));
    const roof = float(10.5).add(hash(floor(p.x.div(9.2)).add(60)).mul(4));
    const open = mix(vec3(0.05, 0.085, 0.12), vec3(0.025, 0.045, 0.075), smoothstep(8, 30, p.y));
    const seen = mix(house, open, smoothstep(roof.sub(0.15), roof.add(0.15), p.y)).toVar();
    const lamp = vec2(fract(p.x.sub(4).div(13)).sub(0.5).mul(13), p.y.sub(5.4));
    seen.addAssign(vec3(1, 0.72, 0.42).mul(exp(dot(lamp, lamp).mul(-9)).mul(5).add(float(0.09).div(dot(lamp, lamp).add(0.5)))));
    return mix(vec3(0.035, 0.035, 0.036), seen, smoothstep(0.45, 0.85, d.z)).mul(smoothstep(-0.2, 0.3, p.y)); // at a slant it is too far off to make out
  });

  // The glass takes a little of the light from inside and adds the street: more of both at a slant.
  const shopGlass = new THREE.MeshBasicNodeMaterial({ transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, depthWrite: false, fog: false });
  {
    const smear = noise(at.mul(vec2(0.8, 0.35))).g;
    const mist = smoothstep(0.75, 0.15, at.y).mul(smoothstep(0.35, 0.75, smear)); // breath and rain on the lowest part
    const slant = pow(float(1).sub(abs(dot(sight, normalWorld))), 5).toVar();
    const street = min(shine(wobble(0.0025)).mul(1.6), vec3(0.22)).toVar();
    shopGlass.colorNode = mix(vec3(dot(street, vec3(0.3, 0.55, 0.15))), street, 0.3).add(across().mul(slant.mul(0.9).add(0.13))).add(vec3(0.03, 0.027, 0.024).mul(mist)).add(vec3(0.007, 0.008, 0.009).mul(smear));
    shopGlass.opacityNode = clamp(slant.add(0.1).add(mist.mul(0.16)).add(smear.mul(0.05)), 0, 1);
  }

  return { brick, stone, paint, lamp, inside, pane, paneOnly, shopGlass };
}

// ---------- the wet ground ----------

/**
 * Asphalt and paving share one mirror picture of the street, drawn at a lower resolution. Water film spreads it into
 * upright streaks, as wet roads do; where water stands it stays sharp.
 */
export function createGround(tex, mirror, { taps = 7 } = {}) {
  const clock = uniform(0); // moves only when the stage is updated
  const noise = (p) => texture(tex.noise, p);
  const ground = positionWorld.xz;
  const line = positionWorld.sub(cameraPosition);
  const far = line.length();
  const facing = abs(line.y).div(far);

  const reflection = (normal, water, film) => {
    const rough = mix(film, 0.02, water);
    const push = normal.xz.mul(mix(0.055, 0.004, water)).mul(clamp(float(5).div(far), 0.15, 1));
    const spread = rough.mul(0.17);
    const jitter = interleavedGradientNoise(screenCoordinate.xy).sub(0.5);
    let sum = vec3(0);
    let weight = 0;
    for (let i = 0; i < taps; i += 1) {
      const k = ((i + 0.5) / taps) * 2 - 1;
      const w = Math.exp(-k * k * 2.2);
      const p = vec2(screenUV.x.oneMinus().add(push.x), clamp(screenUV.y.add(push.y).add(spread.mul(jitter.mul(2 / taps).add(k))), 0.002, 0.998));
      const one = mirror.sample(p).level(rough.mul(6.5)).rgb;
      sum = sum.add(min(one, vec3(9)).mul(w));
      weight += w;
    }
    const f = float(0.02).add(pow(float(1).sub(facing), 5).mul(0.98));
    return sum.div(weight).mul(f).mul(mix(1.15, 1.5, water));
  };

  /** Rings where drops still fall from the awning and the lamp. */
  const rings = (drops) => {
    let push = vec2(0);
    for (const [x, z, every, phase] of drops) {
      const d = ground.sub(vec2(x, z));
      const r = d.length().add(0.001);
      const t = fract(clock.div(every).add(phase));
      const e = r.sub(t.mul(0.42));
      push = push.add(d.div(r).mul(sin(e.mul(130))).mul(exp(abs(e).mul(-34))).mul(t.oneMinus()).mul(0.5));
    }
    return push;
  };

  const finish = (material, { albedo, normal, water, film, drops }) => {
    const wetNormal = mix(normal, vec3(0, 1, 0), water).toVar();
    const moved = drops ? wetNormal.add(vec3(rings(drops).x, 0, rings(drops).y).mul(water)) : wetNormal;
    material.colorNode = albedo.mul(mix(1, 0.45, water));
    material.normalNode = transformNormalByViewMatrix(moved.normalize(), cameraViewMatrix);
    material.emissiveNode = reflection(moved, water, film).add(albedo.mul(rows(vec3(0, 1, 0))).mul(0.32));
  };

  // Road
  const road = new THREE.MeshLambertNodeMaterial();
  {
    const p = ground.mul(vec2(1, -1));
    const turned = vec2(p.x.mul(0.8).sub(p.y.mul(0.6)), p.x.mul(0.6).add(p.y.mul(0.8))).toVar();
    const s = texture(tex.asphalt.surface, p.div(2.6)).toVar();
    const s2 = texture(tex.asphalt.surface, turned.div(3.7).add(0.31)).toVar();
    const n = noise(ground.div(11)).toVar();
    const n2 = noise(ground.div(3.3).add(0.4)).toVar();
    const blend = smoothstep(0.42, 0.58, n2.r);
    const both = mix(s, s2, blend);
    const c = mix(texture(tex.asphalt.colour, p.div(2.6)).rgb, texture(tex.asphalt.colour, turned.div(3.7).add(0.31)).rgb, blend);
    // a trench that was dug up and filled again, darker and smoother
    const patch = smoothstep(0.02, 0, max(abs(ground.x.add(2.9)).sub(1.15), abs(ground.y.sub(5.6)).sub(0.75)).add(n2.a.sub(0.5).mul(0.05)));
    const seam = smoothstep(0.045, 0.0, abs(max(abs(ground.x.add(2.9)).sub(1.15), abs(ground.y.sub(5.6)).sub(0.75))).add(n2.a.sub(0.5).mul(0.03)));
    // crossings: across the front road and across the side street
    const bar = (v, size) => { const a = abs(fract(v.div(size)).sub(0.5)).mul(size); return smoothstep(0.012, -0.012, a.sub(size / 4)); };
    const inside = (v, a, b) => smoothstep(a - 0.012, a + 0.012, v).mul(smoothstep(b + 0.012, b - 0.012, v));
    const front = bar(ground.y.sub(2.95), 1.04).mul(inside(ground.x, -1.75, 1.35)).mul(inside(ground.y, 2.95, 9.7));
    const side = bar(ground.x.sub(3.62), 1.04).mul(inside(ground.y, -1.9, 0.7)).mul(inside(ground.x, 3.8, 9.1));
    const stop = inside(ground.y, -2.95, -2.65).mul(inside(ground.x, 3.75, 6.3));
    const wear = smoothstep(0.18, 0.52, both.b.mul(0.55).add(n2.b.mul(0.5)).add(n.a.mul(0.12)));
    const paint = max(max(front, side), stop).mul(wear).mul(patch.oneMinus()).toVar();
    const gutter = max(smoothstep(0.75, 0.05, ground.y.sub(KERB.front)).mul(step(KERB.front, ground.y)), max(smoothstep(0.6, 0.05, ground.x.sub(KERB.side)), smoothstep(0.6, 0.05, float(9.4).sub(ground.x))).mul(step(ground.y, 0.6)));
    const water = smoothstep(0.5, 0.6, n.r.mul(0.62).add(n2.g.mul(0.22)).add(gutter.mul(0.3)).sub(both.b.sub(0.5).mul(0.22)).sub(patch.mul(0.12))).mul(mix(1, 0.75, paint)).toVar();
    const albedo = mix(mix(c.mul(0.5), vec3(0.018), patch.mul(0.75).max(seam.mul(0.9))), vec3(0.52, 0.5, 0.45).mul(mix(0.7, 1, n2.b)), paint).mul(mix(0.6, 1.05, n.g));
    const bump = both.rg.mul(2).sub(1).mul(mix(1.5, 0.6, paint));
    const normal = normalize(vec3(bump.x, 1, bump.y.negate()));
    finish(road, { albedo, normal, water, film: mix(0.5, 0.28, smoothstep(0.35, 0.7, n2.g)), drops: null });
  }

  // Paving
  const paving = new THREE.MeshLambertNodeMaterial();
  {
    const p = ground.mul(vec2(1, -1)).div(1.8);
    const s = texture(tex.paving.surface, p).toVar();
    const n = noise(ground.div(7).add(0.13)).toVar();
    const n2 = noise(ground.div(2.3)).toVar();
    // each slab a little different in tone and in how it lies; the scan has three across and six down
    const row = floor(p.y.mul(6));
    const slab = vec2(floor(p.x.mul(3).add(row.mul(0.5)).add(0.5)), row);
    const own = hash(slab.x.add(slab.y.mul(131)).add(5000)).toVar();
    const c = texture(tex.paving.colour, p).rgb.mul(mix(0.62, 1.08, own)).mul(vec3(0.92, 0.97, 1.02));
    const gum = smoothstep(0.86, 0.9, noise(ground.div(1.9).add(0.7)).b);
    const water = smoothstep(0.53, 0.62, n.r.mul(0.66).add(n2.g.mul(0.22)).add(own.sub(0.5).mul(0.07)).sub(s.b.sub(0.5).mul(0.2))).toVar();
    const albedo = mix(c.mul(0.42), vec3(0.02), gum.mul(0.7)).mul(mix(0.55, 1.05, n.g)).mul(mix(0.5, 1, smoothstep(0.05, 0.4, s.b)));
    const bump = s.rg.mul(2).sub(1).mul(1.5);
    const tilt = vec2(hash(own.mul(911)), hash(own.mul(377))).sub(0.5).mul(0.03);
    const normal = normalize(vec3(bump.x.add(tilt.x), 1, bump.y.negate().add(tilt.y)));
    finish(paving, { albedo, normal, water, film: mix(0.46, 0.24, smoothstep(0.3, 0.7, n2.g.add(own.sub(0.5).mul(0.3)))), drops: [[-2.35, -1.75, 1.9, 0], [-4.1, -1.8, 2.7, 0.4], [2.35, -4.9, 2.3, 0.7]] });
  }
  return { road, paving, clock };
}
