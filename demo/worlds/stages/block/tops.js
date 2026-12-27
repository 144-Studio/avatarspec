// What a gallery avatar wears on its head, made solid: the one thing that says who it is once it has left its picture.
// Shapes are drawn in metres around the head bone of the arch-headed body and given the same soft edge as everything else.

import * as THREE from '../../vendor/three.webgpu.js';
import { attribute } from '../../vendor/three.tsl.js';
import { mergeGeometries } from '../../vendor/BufferGeometryUtils.js';

const ARCH = { y: 0.24, r: 0.232 }; // the round top of the head: its middle above the bone, and its radius

/** A flat shape with a soft edge, `deep` thick, its front facing the way the head does. */
function cut(points, deep, { round = true, at = [0, 0, 0], tilt = 0, hue }) {
  const shape = new THREE.Shape();
  const p = points.map(([x, y]) => new THREE.Vector2(x, y));
  if (round) { // corners pulled in: from the middle of one side to the middle of the next
    const mid = (a, b, k) => a.clone().lerp(b, k);
    const n = p.length;
    shape.moveTo(...mid(p[n - 1], p[0], 0.75).toArray());
    for (let i = 0; i < n; i += 1) { const next = p[(i + 1) % n]; shape.quadraticCurveTo(p[i].x, p[i].y, ...mid(p[i], next, 0.25).toArray()); shape.lineTo(...mid(p[i], next, 0.75).toArray()); }
  } else shape.setFromPoints(p);
  const bevel = Math.min(0.014, deep / 3);
  const g = new THREE.ExtrudeGeometry(shape, { depth: deep - bevel * 2, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 10 });
  g.translate(0, 0, -deep / 2 + bevel);
  g.rotateZ(tilt);
  g.translate(...at);
  g.deleteAttribute('uv');
  const c = new THREE.Color(hue);
  g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: g.attributes.position.count * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
  return g;
}
const disc = (r, n = 28) => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * r, Math.sin((i / n) * Math.PI * 2) * r]);
/** A place on the arch, `turn` radians from its top, `out` beyond its surface. */
const on = (turn, out = 0, z = 0) => [Math.sin(turn) * (ARCH.r + out), ARCH.y + Math.cos(turn) * (ARCH.r + out), z];

const TOPS = {
  cats: (skin) => [-1, 1].flatMap((s) => {
    const ear = [[-0.095, -0.06], [0.095, -0.06], [0.012 * s, 0.2]];
    const tilt = -s * 0.36;
    return [cut(ear, 0.09, { at: on(s * 0.66, 0, 0), tilt, hue: skin }), cut(ear.map(([x, y]) => [x * 0.62, y * 0.68 + 0.012]), 0.03, { at: on(s * 0.66, 0, 0.045), tilt, hue: '#f0939f' })];
  }),
  bears: (skin) => [-1, 1].flatMap((s) => [cut(disc(0.098), 0.1, { round: false, at: on(s * 0.82, 0.03, 0), hue: skin }), cut(disc(0.056), 0.03, { round: false, at: on(s * 0.82, 0.03, 0.05), hue: '#c4a184' })]),
  dogs: (skin) => [
    cut([[-0.085, -0.06], [0.09, -0.06], [-0.03, 0.2]], 0.09, { at: on(-0.66), tilt: 0.3, hue: skin }),
    cut([[-0.11, 0.05], [0.05, 0.075], [0.15, 0], [0.11, -0.13], [0.0, -0.05]], 0.1, { at: on(0.72, 0.03, 0.05), tilt: -0.12, hue: '#c3beb5' }), // this one has flopped over
  ],
  critters: () => [cut([[-0.125, -0.04], [0.125, -0.04], [0.15, 0.09], [0.07, 0.045], [0, 0.135], [-0.07, 0.045], [-0.15, 0.09]], 0.12, { round: false, at: on(0, 0.02), hue: '#ffcf33' })],
  sprouts: () => [
    cut([[-0.014, -0.03], [0.014, -0.03], [0.014, 0.12], [-0.014, 0.12]], 0.028, { round: false, at: on(0), hue: '#27c281' }),
    ...[-1, 1].map((s) => cut([[0, 0], [0.05 * s, 0.055], [0.125 * s, 0.06], [0.07 * s, -0.005]], 0.03, { at: on(0, 0.02), hue: '#27c281' })),
    ...Array.from({ length: 5 }, (_, i) => { const a = (i / 5) * Math.PI * 2; return cut(disc(0.056, 18), 0.06, { round: false, at: [Math.sin(a) * 0.07, ARCH.y + ARCH.r + 0.165 + Math.cos(a) * 0.07, 0], hue: '#ff9db0' }); }),
    cut(disc(0.044, 18), 0.03, { round: false, at: [0, ARCH.y + ARCH.r + 0.165, 0.036], hue: '#ffffff' }),
  ],
};

/** The solid part of the avatar called `style`, or null if it wears nothing. `skin` is the colour of its head. */
export function createTop(style, skin) {
  const pieces = TOPS[style]?.(skin);
  if (!pieces) return null;
  const mesh = new THREE.Mesh(mergeGeometries(pieces), new THREE.MeshStandardNodeMaterial({ roughness: 0.7 }));
  for (const g of pieces) g.dispose();
  mesh.material.colorNode = attribute('color', 'vec3');
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.name = 'top';
  return mesh;
}
