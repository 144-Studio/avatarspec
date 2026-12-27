// The café on the corner, as far as the windows show it. Nobody goes in, so its light is worked out once, for every
// corner of every piece, with shadows, and kept as colour. It costs nothing while the page runs.

import * as THREE from '../../vendor/three.webgpu.js';
import { RoundedBoxGeometry } from '../../vendor/RoundedBoxGeometry.js';

const PENDANTS = [[-8.3, 2.12, -6.6], [-6.9, 2.12, -6.6], [-5.5, 2.12, -6.6], [-4.1, 2.12, -6.6], [-9.4, 2.0, -4.35], [-6.4, 2.0, -4.35], [-3.4, 2.0, -4.4], [-1.3, 2.3, -6.2]];
const WARM = [1, 0.63, 0.32];

export function buildShop(kit, rand) {
  const pieces = [];
  const solids = []; // what throws a shadow in there

  // The corner is cut off, so whatever lies beyond the cut is left out.
  const trim = (g) => {
    const p = g.attributes.position;
    const keep = [];
    for (let i = 0; i < p.count; i += 3) { const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3; const z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3; if (x + z < -5.06 && z < -3.32 && x < 0) keep.push(i, i + 1, i + 2); }
    g.setIndex(keep);
    return g.toNonIndexed();
  };
  const put = (g, hex, { glow = 0, vary = 0, shine = 0, tiles = 0, wood = 0, cut = false } = {}) => { const flat = g.index ? g.toNonIndexed() : g; pieces.push({ g: cut ? trim(flat) : flat, hex, glow, vary, shine, tiles: tiles || wood * 0.5 }); };
  const box = (w, h, d, x, y, z, hex, o = {}) => {
    const g = o.fine ? new THREE.BoxGeometry(w, h, d, Math.ceil(w / o.fine), Math.ceil(h / o.fine), Math.ceil(d / o.fine)) : o.r ? new RoundedBoxGeometry(w, h, d, 1, o.r) : new THREE.BoxGeometry(w, h, d);
    if (o.turn) g.rotateY(o.turn);
    put(g.translate(x, y, z), hex, o);
    if (!o.thin && w * d > 0.02) solids.push([x - w / 2, y - h / 2, z - d / 2, x + w / 2, y + h / 2, z + d / 2]);
  };
  const turned = (profile, x, y, z, hex, o = {}) => { const g = new THREE.LatheGeometry(profile.map((p) => new THREE.Vector2(...p)), o.sides ?? 12); g.computeVertexNormals(); put(g.translate(x, y, z), hex, o); };
  const plane = (w, h, make, hex, o = {}) => put(make(new THREE.PlaneGeometry(w, h, Math.ceil(w / 0.12), Math.ceil(h / 0.12))), hex, o);

  // the room
  plane(11, 5.2, (g) => g.rotateX(-Math.PI / 2).translate(-5.5, 0.03, -5.6), '#463528', { cut: true, wood: 1 });
  for (let i = 0; i < 26; i += 1) { const z = -8 + i * 0.18; const end = Math.min(0, -5.1 - z); box(end + 10.95, 0.004, 0.012, (end - 10.95) / 2, 0.033, z, '#1e120a', { thin: true }); }
  plane(11, 5.2, (g) => g.rotateX(Math.PI / 2).translate(-5.5, 3.24, -5.6), '#8f8672', { cut: true });
  plane(11, 2.1, (g) => g.translate(-5.5, 2.2, -8.0), '#aca698', { tiles: 1 });
  plane(11, 1.15, (g) => g.translate(-5.5, 0.57, -7.98), '#2f3834');
  box(11, 0.05, 0.06, -5.5, 1.16, -7.96, '#2b1a0e', { thin: true });
  for (let x = -10.8; x < 0; x += 0.55) box(0.03, 1.1, 0.02, x, 0.6, -7.96, '#28312d', { thin: true });
  plane(4.8, 3.2, (g) => g.rotateY(Math.PI / 2).translate(-10.95, 1.6, -5.6), '#6a5a4c');
  for (const x of [-9, -6.2, -3.4]) box(0.14, 0.16, 4.7, x, 3.16, -5.7, '#4a3626', { fine: 0.3, thin: true, wood: 1 });

  // the counter and what stands on it
  box(5.2, 1.02, 0.6, -6.6, 0.53, -6.75, '#2c3632', { fine: 0.25 });
  for (let x = -9; x < -4.1; x += 0.6) box(0.5, 0.74, 0.03, x + 0.1, 0.55, -6.43, '#35413c', { fine: 0.25, thin: true });
  box(5.35, 0.06, 0.74, -6.6, 1.07, -6.73, '#7b6047', { fine: 0.2, thin: true, wood: 1 });
  box(0.75, 0.42, 0.5, -8.3, 1.33, -6.8, '#8f9698', { r: 0.04, shine: 0.5 });
  box(0.66, 0.1, 0.34, -8.3, 1.18, -6.55, '#2a2c2d', { thin: true });
  for (let i = 0; i < 12; i += 1) turned([[0.0, 0], [0.026, 0], [0.036, 0.06]], -8.58 + (i % 6) * 0.11, 1.55, -6.9 + Math.floor(i / 6) * 0.12, '#e6ddca');
  box(0.2, 0.44, 0.24, -7.65, 1.32, -6.85, '#1b1d1e', { r: 0.03 });
  for (const [x, n] of [[-6.7, 5], [-6.2, 4], [-5.7, 6]]) { // cakes under glass
    turned([[0, 0], [0.16, 0], [0.16, 0.012], [0.03, 0.02], [0.03, 0.09], [0.19, 0.1], [0.19, 0.115], [0, 0.115]], x, 1.1, -6.6, '#dcd3bf', { sides: 20 });
    for (let k = 0; k < n; k += 1) { const a = (k / n) * 6.28; turned([[0, 0.06], [0.03, 0.05], [0.045, 0.02], [0.035, 0]], x + Math.sin(a) * 0.1, 1.215, -6.6 + Math.cos(a) * 0.1, ['#a8632c', '#d9a04e', '#5a2c16'][k % 3]); }
  }
  box(0.3, 0.26, 0.05, -4.6, 1.25, -6.55, '#121416', { r: 0.012, turn: 0.2 });
  // what gathers on a counter over a long day
  const cup = (x, y, z, hex = '#d8d2c4', s = 1) => turned([[0.022 * s, 0], [0.036 * s, 0.045 * s], [0.038 * s, 0.075 * s], [0.034 * s, 0.075 * s], [0.02 * s, 0.01]], x, y, z, hex, { sides: 12, shine: 0.25 });
  const jug = (x, z, s = 1) => turned([[0, 0], [0.05 * s, 0], [0.056 * s, 0.05 * s], [0.042 * s, 0.11 * s], [0.046 * s, 0.13 * s], [0.04 * s, 0.13 * s]], x, 1.1, z, '#8d9092', { sides: 16, shine: 1 });
  jug(-7.9, -6.52); jug(-7.78, -6.6, 0.8); jug(-8.78, -6.55, 0.9);
  turned([[0.03, 0], [0.09, 0.2], [0.09, 0.22], [0, 0.23]], -7.65, 1.54, -6.85, '#3a3128', { sides: 16, shine: 0.7 }); // beans over the grinder
  for (let i = 0; i < 5; i += 1) cup(-7.38, 1.1 + i * 0.045, -6.78, '#d8d2c4'); // cups in a pile
  for (let i = 0; i < 4; i += 1) cup(-7.27, 1.1 + i * 0.045, -6.72, '#a9b0ae');
  cup(-5.2, 1.1, -6.55, '#6f7f80'); cup(-5.08, 1.1, -6.48, '#d8d2c4');
  box(0.24, 0.012, 0.17, -5.24, 1.108, -6.75, '#c9c2b0', { thin: true, turn: 0.4 });
  box(0.2, 0.014, 0.15, -5.22, 1.121, -6.76, '#8c5f48', { thin: true, turn: 0.15 });
  turned([[0, 0], [0.05, 0], [0.055, 0.12], [0.048, 0.13], [0.048, 0.005]], -4.32, 1.1, -6.5, '#87918d', { sides: 16, shine: 0.6 }); // a jar for coins
  box(0.13, 0.17, 0.004, -4.95, 1.18, -6.5, '#c9c2b0', { thin: true, turn: -0.3 });
  // a cloth over the edge, a crate and sacks on the floor behind the stools
  box(0.2, 0.3, 0.012, -5.6, 0.95, -6.35, '#9a9688', { thin: true, turn: 0.02 });
  box(0.5, 0.3, 0.34, -3.55, 0.18, -7.6, '#6d5238', { wood: 1 }); box(0.44, 0.26, 0.3, -3.52, 0.47, -7.62, '#5c4a38', { wood: 1, turn: 0.12 });
  turned([[0, 0], [0.19, 0.02], [0.22, 0.2], [0.17, 0.42], [0.06, 0.5], [0.09, 0.56]], -3.05, 0.04, -7.55, '#8d7f66', { sides: 14 });
  // glasses hanging upside down from a rail over the counter
  box(2.3, 0.03, 0.26, -5.55, 2.42, -7.0, '#3a2c20', { thin: true, wood: 1 });
  for (const x of [-6.6, -4.5]) box(0.012, 0.8, 0.012, x, 2.82, -7.0, '#15110d', { thin: true });
  for (let i = 0; i < 18; i += 1) if (i % 7 !== 4) turned([[0.03, 0], [0.004, -0.01], [0.004, -0.08], [0.034, -0.12], [0.036, -0.16], [0.028, -0.19]], -6.6 + i * 0.122 + rand() * 0.02, 2.4, -7.05 + (i % 2) * 0.12, '#7c8280', { sides: 12, shine: 1.4 });
  // hooks with boards and cloths, by the end of the shelves
  for (const [x, w, h, hex] of [[-3.4, 0.2, 0.34, '#7b6047'], [-3.14, 0.16, 0.26, '#5f4732']]) { box(w, h, 0.02, x, 1.62, -7.96, hex, { thin: true, wood: 1 }); box(0.02, 0.14, 0.02, x, 1.62 + h / 2 + 0.06, -7.96, hex, { thin: true }); }

  // shelves full of jars, bottles, boxes and books
  for (const y of [1.45, 1.9, 2.35]) {
    box(6.4, 0.035, 0.28, -6.8, y, -7.83, '#664f3a', { fine: 0.25, wood: 1 });
    let x = -9.9;
    while (x < -3.75) {
      const kind = rand();
      if (kind < 0.4) {
        const h = 0.2 + rand() * 0.13; const s = 0.85 + rand() * 0.35; const z = -7.86 + rand() * 0.1;
        turned([[0, 0], [0.036 * s, 0], [0.038 * s, h * 0.58], [0.03 * s, h * 0.68], [0.014, h * 0.8], [0.013, h * 0.97], [0.016, h * 0.97], [0.016, h], [0, h]], x + 0.04, y + 0.018, z, ['#26332b', '#3f3022', '#5f6a66', '#66573a', '#23272a', '#4a514c'][Math.floor(rand() * 6)], { sides: 16, shine: 1, vary: 0.5 });
        if (rand() < 0.6) turned([[0.0385 * s, h * 0.16], [0.0392 * s, h * 0.17], [0.0392 * s, h * 0.45], [0.0385 * s, h * 0.46]], x + 0.04, y + 0.018, z, ['#a79d86', '#7f6a4c', '#5b3a30', '#8d9390'][Math.floor(rand() * 4)], { sides: 16, vary: 0.3 }); // a label
        x += 0.08 + rand() * 0.035;
      }
      else if (kind < 0.7) { const h = 0.14 + rand() * 0.08; turned([[0, 0], [0.055, 0], [0.058, h * 0.8], [0.045, h * 0.86], [0.05, h * 0.88], [0.05, h], [0, h]], x + 0.065, y + 0.018, -7.82, ['#8f8875', '#5c4638', '#9b968a', '#6a5a48', '#6c7673'][Math.floor(rand() * 5)], { sides: 14, shine: 0.45, vary: 0.4 }); x += 0.125 + rand() * 0.03; }
      else if (kind < 0.62 + 0.14) { for (let k = 0, n = 2 + Math.floor(rand() * 4); k < n; k += 1) { const w = 0.018 + rand() * 0.024; const h = 0.17 + rand() * 0.09; box(w, h, 0.15, x + w / 2, y + 0.018 + h / 2, -7.85 + rand() * 0.03, ['#5b3f38', '#3b474c', '#8f866e', '#454c42', '#9b9484', '#443c42'][Math.floor(rand() * 6)], { thin: true, vary: 0.3 }); x += w + 0.003; } x += 0.03; }
      else if (kind < 0.86) { for (let k = 0, n = 2 + Math.floor(rand() * 3); k < n; k += 1) turned([[0, 0], [0.05, 0.004], [0.075, 0.03], [0.07, 0.03], [0, 0.012]], x + 0.08, y + 0.018 + k * 0.016, -7.84, ['#9b968a', '#6c7673', '#85705c'][k % 3], { sides: 16, shine: 0.3 }); x += 0.17; } // bowls
      else x += 0.12 + rand() * 0.14;
    }
  }
  // a plant that has grown down from the top shelf, and one on the wall
  for (const [px, py, pz, n, long] of [[-3.75, 2.52, -7.8, 90, 0.75], [-9.75, 2.52, -7.8, 60, 0.5], [-1.95, 1.3, -7.75, 70, -0.42]]) {
    turned([[0, 0], [0.07, 0], [0.09, 0.14], [0.08, 0.14], [0.07, 0.1]], px, py - 0.15, pz, '#7d7468', { sides: 16 });
    const list = [];
    for (let i = 0; i < n; i += 1) {
      const k = rand(); const strand = Math.floor(rand() * 6);
      const [x, y, z] = long > 0 ? [px - 0.12 + strand * 0.045 + Math.sin(k * 7 + strand) * 0.03, py + 0.03 - k * long * (0.5 + (strand % 3) * 0.25), pz + 0.1 + rand() * 0.04] : [px + (rand() - 0.5) * 0.34 * (0.3 + k), py - long * k, pz + (rand() - 0.5) * 0.2];
      const [a, s, l] = [rand() * 6.3, 0.022 + rand() * 0.02, (rand() - 0.3) * 1.2];
      const [c, sn] = [Math.cos(a) * s, Math.sin(a) * s];
      list.push(x + c, y + l * s, z + sn, x - sn * 0.5, y, z + c * 0.5, x + sn * 0.5, y, z - c * 0.5, x - c, y - l * s, z - sn, x + sn * 0.5, y, z - c * 0.5, x - sn * 0.5, y, z + c * 0.5);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(list), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(list.length).map((_, i) => [0, 0.55, 0.83][i % 3]), 3));
    put(g, '#4c5a3c', { vary: 0 });
  }
  // boards over the shelves, pictures, a clock, the door to the back
  for (const [x, w] of [[-8.5, 1.2], [-6.95, 1.5]]) {
    box(w, 0.42, 0.03, x, 2.82, -7.93, '#141716', { thin: true });
    for (let k = 0; k < 5; k += 1) for (let u = -w * 0.42; u < w * 0.12 + rand() * w * 0.1;) { const n = 0.03 + rand() * 0.1; box(n, 0.012, 0.004, x + u + n / 2, 2.97 - k * 0.066, -7.91, '#8f8b80', { thin: true, vary: 0.6 }); u += n + 0.022; }
  }
  box(0.95, 2.1, 0.05, -2.6, 1.08, -7.95, '#2a332f', { fine: 0.3, thin: true });
  for (const [x, y, w, h, hex] of [[-1.5, 1.95, 0.4, 0.54, '#86604a'], [-0.95, 1.8, 0.3, 0.36, '#56666a'], [-0.98, 2.26, 0.34, 0.28, '#8a7a56']]) { box(w + 0.07, h + 0.07, 0.03, x, y, -7.95, '#1b120b', { thin: true }); box(w, h, 0.02, x, y, -7.93, '#a39c8c', { thin: true }); box(w * 0.55, h * 0.5, 0.01, x, y - h * 0.04, -7.915, hex, { thin: true }); }
  for (const [z, y, s] of [[-4.6, 1.9, 0.5], [-5.4, 1.75, 0.62], [-6.3, 1.95, 0.46]]) { box(0.03, s * 1.3, s, -10.92, y, z, '#1b120b', { thin: true }); box(0.02, s * 1.15, s * 0.86, -10.9, y, z, ['#948b7a', '#4c5b62', '#7d6a4e'][Math.floor(rand() * 3)], { thin: true }); }

  // tables and chairs by the windows
  const table = (x, z) => {
    turned([[0, 0.72], [0.36, 0.72], [0.36, 0.75], [0, 0.75]], x, 0, z, '#75604a', { sides: 28, wood: 1 });
    solids.push([x - 0.3, 0.7, z - 0.3, x + 0.3, 0.75, z + 0.3]);
    turned([[0.24, 0.03], [0.05, 0.08], [0.03, 0.2], [0.03, 0.72]], x, 0, z, '#14171a', { sides: 14 });
    turned([[0, 0], [0.028, 0], [0.036, 0.07], [0.033, 0.07], [0.026, 0.01]], x + 0.13, 0.75, z + 0.05, '#cfc8b8', { sides: 14, shine: 0.25 });
    turned([[0.02, 0], [0.04, 0.03], [0.03, 0.1], [0.02, 0.13]], x - 0.1, 0.75, z - 0.08, '#5a686a', { sides: 12, shine: 0.7 });
    for (let k = 0; k < 7; k += 1) box(0.012, 0.1 + rand() * 0.09, 0.012, x - 0.1 + (rand() - 0.5) * 0.06, 0.93, z - 0.08 + (rand() - 0.5) * 0.06, k % 2 ? '#94765a' : '#4c5a3c', { thin: true, turn: rand() });
  };
  const chair = (x, z, turn) => {
    const at = (w, h, d, a, y, b, hex = '#33271e') => box(w, h, d, x + a * Math.cos(turn) + b * Math.sin(turn), y, z - a * Math.sin(turn) + b * Math.cos(turn), hex, { turn, thin: h > 0.1, wood: 1 });
    at(0.4, 0.035, 0.4, 0, 0.46, 0, '#54402f');
    for (const a of [-0.17, 0.17]) for (const b of [-0.17, 0.17]) at(0.03, b < 0 ? 0.92 : 0.45, 0.03, a, b < 0 ? 0.46 : 0.23, b);
    for (const y of [0.64, 0.76, 0.88]) at(0.36, 0.05, 0.02, 0, y, -0.17);
  };
  for (const [x, z] of [[-9.4, -4.35], [-6.4, -4.35], [-3.4, -4.4]]) { table(x, z); chair(x - 0.62, z - 0.02, Math.PI / 2 + 0.1); chair(x + 0.62, z + 0.03, -Math.PI / 2 - 0.15); }
  table(-0.95, -6.4); chair(-0.95, -7.0, 0.1);
  for (const x of [-7.6, -6.6, -5.6]) { turned([[0, 0.72], [0.17, 0.72], [0.17, 0.76], [0, 0.77]], x, 0, -6.1, '#604a36', { sides: 20, wood: 1 }); turned([[0.18, 0.02], [0.03, 0.05], [0.022, 0.72]], x, 0, -6.1, '#14171a', { sides: 12 }); }

  // the pendants
  for (const [x, y, z] of PENDANTS) {
    turned([[0.012, 0.16], [0.05, 0.15], [0.17, 0], [0.165, 0], [0.045, 0.14]], x, y, z, '#4a4238', { sides: 24, glow: 0.3 });
    turned([[0, -0.03], [0.035, -0.015], [0.045, 0.02], [0.03, 0.07], [0, 0.09]], x, y, z, '#fff0d2', { sides: 14, glow: 6 });
    box(0.008, 3.2 - y - 0.15, 0.008, x, (3.2 + y + 0.15) / 2, z, '#0c0c0c', { thin: true });
  }

  // ---------- light it ----------

  const base = new THREE.Color();
  const blocked = (ax, ay, az, bx, by, bz) => {
    for (const s of solids) {
      let near = 0.03;
      let far = 0.97;
      const o = [ax, ay, az];
      const d = [bx - ax, by - ay, bz - az];
      for (let k = 0; k < 3 && near < far; k += 1) {
        const t0 = (s[k] - o[k]) / (d[k] || 1e-6);
        const t1 = (s[k + 3] - o[k]) / (d[k] || 1e-6);
        near = Math.max(near, Math.min(t0, t1));
        far = Math.min(far, Math.max(t0, t1));
      }
      if (near < far) return true;
    }
    return false;
  };
  for (const { g, hex, glow, vary, shine, tiles } of pieces) {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    base.set(hex);
    if (vary) base.multiplyScalar(1 + (rand() - 0.5) * vary);
    const lit = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i += 1) {
      const [x, y, z, nx, ny, nz] = [p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i)];
      let sum = 0;
      if (!glow) for (const [lx, ly, lz] of PENDANTS) {
        const [dx, dy, dz] = [lx - x, ly - y, lz - z];
        const d2 = dx * dx + dy * dy + dz * dz;
        const d = Math.sqrt(d2);
        const face = (dx * nx + dy * ny + dz * nz) / d;
        const down = 0.25 + 0.75 * Math.min(Math.max(dy / d + 0.35, 0), 1); // the shades send most of it down
        if (face <= 0 || d2 > 40) continue;
        if (blocked(x + nx * 0.02, y + ny * 0.02, z + nz * 0.02, lx, ly, lz)) continue;
        sum += (face * down) / (d2 + 0.18) + shine * face ** 24 / (d2 + 0.4);
      }
      // a strip of light under each shelf and over the boards washes down what stands below it
      if (!glow && z < -7.55 && x > -10.05 && x < -3.55) for (const s of [1.42, 1.87, 2.32]) { const dy = s - y; const u = (x + 9.7) / 1.3; const off = (u - Math.round(u)) * 1.3; const pool = 0.16 + 0.84 * Math.exp(-(off * off) / (0.05 + dy * 0.35)); if (dy > 0.005 && dy < 0.75) sum += (0.05 * pool * (s < 2 ? 1 : 0.7) / (dy * dy + 0.02)) * Math.max(nz * 0.8 + ny * 0.35, 0.12) * Math.min((x + 10.05) * 3, (-3.55 - x) * 3, 1); }
      const soft = 0.022 + 0.014 * ny + 0.006 * Math.min(y, 2);
      let e = glow || soft + sum * 0.95;
      if (tiles === 1 && x > -10.05 && x < -3.55) for (const s of [1.468, 1.918, 2.368]) if (y > s - 0.05 && y < s + 0.3) e *= 0.5 + 0.5 * Math.min(Math.max((y - s) / 0.3, 0), 1); // things on the shelf stand in the light
      const corner = Math.min(1, 0.45 + Math.min(z + 8, x + 10.95, y + 0.1, 3.4 - y) * 1.6);
      const k = glow ? glow : e * corner * 3;
      lit.set([base.r * k * WARM[0], base.g * k * WARM[1] * (glow ? 1.25 : 1.12), base.b * k * WARM[2] * (glow ? 1.8 : 1.25)], i * 3);
    }
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i += 1) uv.set([p.getX(i) + p.getZ(i) * 0.37, p.getY(i) + p.getZ(i) * 0.5], i * 2);
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(lit, 3));
    g.setAttribute('surf', new THREE.BufferAttribute(new Float32Array(p.count * 2).map((_, i) => (i % 2 ? tiles : shine)), 2));
    kit.keep('inside', g);
  }
}
