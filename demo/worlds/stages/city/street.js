// The street itself: the corner building, its neighbours, kerbs and everything that stands on the pavement.
// Only what the cameras see is here. Close pieces have bevels and small parts; the far end is walls with windows.

import * as THREE from '../../vendor/three.webgpu.js';
import { KERB } from './place.js';

const IRON = '#10151a';
const LIMESTONE = '#8d8272';

/** The lamps: `haze` is the halo they make in the damp air. The first is the real light behind the people. */
export const LAMPS = [
  { at: [2.72, 3.72, -5.6], hex: '#ffcf9a', haze: 0.014 },
  { at: [9.95, 3.72, -13.6], hex: '#ffc184', haze: 0.015 },
  { at: [2.72, 3.72, -21.6], hex: '#ffc98a', haze: 0.019 },
  { at: [9.95, 3.72, -29.6], hex: '#ffc98a', haze: 0.022 },
];

export function buildStreet(kit, rand) {
  const { box, lathe, tube, wall, pane } = kit;

  // ---------- facades ----------

  /** A sash window in an opening, with stone round it. */
  function sash(x, y, w, h, { lit = 0, frame = '#d9d2c0', trim = LIMESTONE, near = false, back = -0.13 } = {}) {
    const bar = 0.05;
    const f = { rough: 0.45, vary: 0.05 };
    const r = near ? 0.008 : 0;
    box('paint', w, bar * 1.3, 0.07, x + w / 2, y + bar * 0.65, back + 0.03, frame, { ...f, r });
    box('paint', w, bar, 0.07, x + w / 2, y + h - bar / 2, back + 0.03, frame, { ...f, r });
    for (const s of [0, 1]) box('paint', bar, h, 0.07, x + bar / 2 + s * (w - bar), y + h / 2, back + 0.03, frame, { ...f, r });
    box('paint', w - bar, bar * 0.9, 0.06, x + w / 2, y + h * 0.5, back + 0.04, frame, { ...f, r });
    box('paint', 0.024, h * 0.48, 0.03, x + w / 2, y + h * 0.75, back + 0.03, frame, f);
    pane(x, x + w, y, y + h, back + 0.012, lit);
    box('stone', w + 0.34, 0.24, 0.2, x + w / 2, y + h + 0.12, -0.05, trim, { r: near ? 0.012 : 0, rough: 0.85, vary: 0.12 });
    box('stone', w + 0.26, 0.09, 0.3, x + w / 2, y - 0.045, 0.0, trim, { r: near ? 0.015 : 0, rough: 0.8, vary: 0.12 });
  }

  /** The floors above the street: rows of windows, a band of stone at each floor, a cornice on top. */
  function floors(w, base, storeys, { bin = 'brick', hex = '#ffffff', pitch = 2.3, ww = 1.05, wh = 1.75, storey = 3.15, near = false, lights = 0.3, frame, trim = LIMESTONE } = {}) {
    const n = Math.max(1, Math.floor((w - 0.6) / pitch));
    const gap = (w - n * ww) / (n + 1);
    const openings = [];
    for (let s = 0; s < storeys; s += 1) for (let i = 0; i < n; i += 1) {
      const x0 = gap + i * (ww + gap);
      const y0 = base + 0.8 + s * storey;
      openings.push({ x0, x1: x0 + ww, y0, y1: y0 + wh });
      sash(x0, y0, ww, wh, { near: near && s === 0, frame, trim, lit: rand() < lights ? 0.35 + rand() * 0.75 : 0.012 });
    }
    const top = base + storeys * storey + 0.35;
    wall(bin, w, base, top, openings, hex, { rough: 0.9 });
    for (let s = 1; s < storeys; s += 1) box('stone', w, 0.16, 0.1, w / 2, base + s * storey + 0.18, 0.03, trim, { rough: 0.85 });
    box('stone', w, 0.2, 0.22, w / 2, top + 0.1, 0.08, trim, { rough: 0.85 });
    box('stone', w, 0.16, 0.42, w / 2, top + 0.28, 0.16, trim, { rough: 0.85 });
    box('stone', w, 0.5, 0.25, w / 2, top + 0.6, -0.05, trim, { rough: 0.85 });
    return top;
  }

  function pipe(x, top, hex = IRON) {
    lathe('paint', [[0.045, 0.12], [0.045, top]], x, 0, 0.09, hex, { sides: 10, rough: 0.4 });
    for (let y = 0.5; y < top; y += 1.7) { lathe('paint', [[0.045, 0], [0.062, 0.01], [0.062, 0.09], [0.045, 0.1]], x, y, 0.09, hex, { sides: 10, rough: 0.4 }); box('paint', 0.2, 0.04, 0.03, x, y + 0.05, 0.015, hex); }
    tube('paint', [[x, 0.16, 0.09], [x, 0.06, 0.12], [x, 0.03, 0.2]], 0.045, hex, { rough: 0.4 });
  }

  /** A house door with steps, a fanlight and a lamp. */
  function door(x, hex, { lit = 0.6 } = {}) {
    const w = 1.0;
    box('stone', w + 0.5, 0.14, 0.4, x + w / 2, 0.07, 0.16, '#8a8478', { r: 0.015, rough: 0.7 });
    box('paint', w, 2.1, 0.06, x + w / 2, 1.19, -0.2, hex, { rough: 0.25 });
    for (const [px, py, pw, ph] of [[0.27, 0.62, 0.32, 0.6], [0.73, 0.62, 0.32, 0.6], [0.27, 1.62, 0.32, 0.92], [0.73, 1.62, 0.32, 0.92]]) {
      box('paint', pw, ph, 0.02, x + px, py + 0.12, -0.165, hex, { r: 0.008, rough: 0.22, vary: 0.2 });
      box('paint', pw - 0.08, ph - 0.08, 0.02, x + px, py + 0.12, -0.155, hex, { r: 0.009, rough: 0.22, vary: 0.2 });
    }
    lathe('paint', [[0, 0], [0.03, 0.005], [0.035, 0.03], [0, 0.05]], x + 0.92, 1.12, -0.14, '#a98545', { rough: 0.25, metal: 1, sides: 12 });
    box('paint', 0.26, 0.045, 0.02, x + 0.5, 1.14, -0.15, '#a98545', { rough: 0.3, metal: 1, r: 0.006 });
    pane(x, x + w, 2.32, 2.72, -0.18, lit);
    box('paint', w, 0.07, 0.1, x + w / 2, 2.28, -0.16, '#d9d2c0', { rough: 0.4 });
    for (const s of [-0.13, w + 0.13]) box('stone', 0.26, 2.86, 0.16, x + s, 1.43, 0.03, LIMESTONE, { r: 0.012, rough: 0.8 });
    box('stone', w + 0.7, 0.3, 0.24, x + w / 2, 2.98, 0.06, LIMESTONE, { r: 0.015, rough: 0.8 });
    return { x0: x, x1: x + w, y0: 0, y1: 2.72, deep: 0.24 };
  }

  /** A shop somebody else keeps: a frame of painted wood, big panes and a sign with shapes on it instead of a name. */
  function shop(x, w, hex, { lit = 1, bays = 2, sign = '#e9dcc0', open = true } = {}) {
    const f = { rough: 0.35, vary: 0.06 };
    box('paint', w, 0.5, 0.12, x + w / 2, 0.25, 0, hex, f);
    const bay = w / bays;
    for (let i = 0; i < bays; i += 1) {
      if (open) {
        pane(x + i * bay + 0.06, x + (i + 1) * bay - 0.06, 0.55, 2.8, -0.04, lit, 1, 0.13 + rand() * 0.3);
        box('paint', bay, 0.05, 0.08, x + (i + 0.5) * bay, 2.25, 0, hex, f);
      } else { // a rolled-down shutter
        for (let k = 0; k < 24; k += 1) box('paint', bay - 0.1, 0.085, 0.035, x + (i + 0.5) * bay, 0.56 + k * 0.094, -0.03, '#4c5356', { rough: 0.42, metal: 0.7, vary: 0.12, tilt: [0.22, 0, 0] });
      }
    }
    for (let i = 0; i <= bays; i += 1) box('paint', 0.12, 2.8, 0.16, x + Math.min(Math.max(i * bay, 0.06), w - 0.06), 1.4, 0.02, hex, f);
    box('paint', w + 0.1, 0.5, 0.2, x + w / 2, 3.06, 0.03, hex, f);
    box('paint', w + 0.24, 0.08, 0.36, x + w / 2, 3.35, 0.1, hex, f);
    if (open) for (let k = 0; k < 3; k += 1) box('lamp', [0.5, 0.18, 0.9][k], 0.07, 0.02, x + w * 0.5 + [-0.7, -0.18, 0.55][k], 3.07, 0.14, sign, { rough: 0.9 });
  }

  // ---------- the corner building ----------

  const A = { hex: '#d8b9a6', base: 3.95, storeys: 2 };
  const [ax, az, bx, bz] = [-1.7, -3.2, 0.1, -5.0];
  const cut = Math.hypot(bx - ax, bz - az);
  const PAINT = '#14221e'; // the shop's woodwork
  const wood = { r: 0.01, rough: 0.28, vary: 0.05 };

  // 'front' and 'step' are paint and stone that the light from inside the shop leaves alone (stage.js).
  /** One bay of the shopfront between two posts; the glass itself is one sheet, added at the end. */
  const glass = [];
  function bay(x0, x1, { rise = 0.52 } = {}) {
    const w = x1 - x0;
    const m = (x0 + x1) / 2;
    box('front', w, rise, 0.1, m, rise / 2, -0.08, PAINT, wood);
    box('step', w, 0.12, 0.24, m, 0.06, -0.03, '#6f6a62', { rough: 0.6, r: 0.01 });
    const panels = Math.max(1, Math.round(w / 1.1));
    for (let i = 0; i < panels; i += 1) box('front', w / panels - 0.16, rise - 0.26, 0.035, x0 + (i + 0.5) * (w / panels), rise / 2 + 0.05, -0.03, PAINT, { ...wood, r: 0.014 });
    box('front', w, 0.06, 0.2, m, rise + 0.02, -0.05, PAINT, { ...wood, r: 0.02 });
    box('front', w, 0.05, 0.08, m, 2.42, -0.09, PAINT, wood);
    box('front', w, 0.07, 0.1, m, 3.02, -0.09, PAINT, wood);
    const parts = Math.max(1, Math.round(w / 1.35));
    for (let i = 1; i < parts; i += 1) box('front', 0.045, 3.0 - rise, 0.08, x0 + (i / parts) * w, (3.0 + rise) / 2, -0.09, PAINT, wood);
    for (let i = 1; i < parts * 3; i += 1) if (i % 3) box('front', 0.022, 0.56, 0.05, x0 + (i / (parts * 3)) * w, 2.72, -0.09, PAINT, wood);
    kit.quad('glass', [x0, rise, -0.1], [x1, rise, -0.1], [x1, 3.0, -0.1], [x0, 3.0, -0.1], '#ffffff');
    glass.push([x0, x1]);
  }
  function post(x, w = 0.26) {
    box('step', w + 0.08, 0.3, 0.3, x, 0.15, -0.03, '#6f6a62', { r: 0.015, rough: 0.6 });
    box('front', w, 2.85, 0.22, x, 1.6, -0.04, PAINT, wood);
    box('front', w - 0.11, 2.2, 0.03, x, 1.62, 0.075, PAINT, { ...wood, r: 0.012 });
    box('front', w + 0.08, 0.1, 0.32, x, 3.02, -0.02, PAINT, { ...wood, r: 0.02 });
    box('front', w + 0.02, 0.5, 0.3, x, 3.34, -0.02, PAINT, wood);
  }
  function fascia(w) {
    box('front', w, 0.5, 0.18, w / 2, 3.34, -0.05, PAINT, wood);
    box('front', w, 0.06, 0.24, w / 2, 3.1, -0.02, PAINT, { ...wood, r: 0.02 });
    box('step', w + 0.1, 0.1, 0.42, w / 2, 3.66, 0.06, LIMESTONE, { r: 0.02, rough: 0.8 });
    box('step', w + 0.1, 0.14, 0.3, w / 2, 3.79, 0.02, LIMESTONE, { r: 0.02, rough: 0.8 });
    box('step', w, 0.14, 0.14, w / 2, 3.9, 0, LIMESTONE, { rough: 0.8 });
  }

  const long = 9.3;
  kit.at(ax - long, 0, az, 0, () => { // facing the front road
    for (const x of [0.13, 3.15, 6.17, long - 0.13]) post(x);
    bay(0.26, 3.02); bay(3.28, 6.04); bay(6.3, long - 0.26);
    fascia(long);
    floors(long, A.base, A.storeys, { hex: A.hex, near: true, lights: 0.42 });
    pipe(0.0, 10);
    // awnings over two bays: cloth on a bar, a little sag, a cut edge
    for (const x0 of [3.3, 6.32]) {
      const w = 2.72;
      const n = 9;
      for (let i = 0; i < n; i += 1) {
        const [a, b] = [x0 + (i / n) * w, x0 + ((i + 1) / n) * w];
        const hex = i % 2 ? '#7d7462' : '#16302a';
        const sag = [[0.06, 3.12], [0.42, 2.93], [0.78, 2.76], [1.12, 2.62]];
        for (let k = 0; k < 3; k += 1) {
          kit.quad('cloth', [a, sag[k + 1][1], sag[k + 1][0]], [b, sag[k + 1][1], sag[k + 1][0]], [b, sag[k][1], sag[k][0]], [a, sag[k][1], sag[k][0]], hex, { rough: 0.75 });
        }
        const mid = (a + b) / 2;
        const drop = 0.2;
        kit.quad('cloth', [a, 2.62 - drop * 0.72, 1.125], [mid, 2.62 - drop, 1.125], [mid, 2.62, 1.12], [a, 2.62, 1.12], hex, { rough: 0.75 });
        kit.quad('cloth', [mid, 2.62 - drop, 1.125], [b, 2.62 - drop * 0.72, 1.125], [b, 2.62, 1.12], [mid, 2.62, 1.12], hex, { rough: 0.75 });
      }
      tube('front', [[x0, 2.62, 1.1], [x0 + w, 2.62, 1.1]], 0.018, IRON, { steps: 1, rough: 0.35 });
      for (const x of [x0 + 0.04, x0 + w - 0.04]) tube('front', [[x, 2.62, 1.1], [x, 2.5, 0.05]], 0.012, IRON, { steps: 1, rough: 0.35 });
    }
    // the sign on the first bay: a half moon, a bar and a dot, lit from behind
    const moon = new THREE.CircleGeometry(0.15, 28, Math.PI / 2, Math.PI).translate(1.2, 3.35, 0.065);
    kit.add('lamp', moon, '#ffd9a0', { rough: 1.5 });
    box('lamp', 0.62, 0.05, 0.02, 1.72, 3.41, 0.06, '#ffd9a0', { rough: 1.5 });
    box('lamp', 0.42, 0.05, 0.02, 1.62, 3.29, 0.06, '#ffd9a0', { rough: 1.5 });
    // planters under the windows
    for (const [x, w] of [[0.35, 1.5], [6.55, 1.25]]) planter(x, w, 0.34);
  });

  function planter(x, w, z) {
    box('stone', w, 0.4, 0.38, x + w / 2, 0.21, z, '#55524d', { r: 0.025, rough: 0.85 });
    box('stone', w + 0.05, 0.05, 0.43, x + w / 2, 0.42, z, '#5d5a54', { r: 0.015, rough: 0.8 });
    leaves(w * 210, () => { const h = rand() ** 0.7; const round = Math.sqrt(1 - h * h * 0.8); return [x + 0.04 + rand() * (w - 0.08), 0.42 + h * 0.36, z + (rand() - 0.5) * 0.44 * round, 0.035 + rand() * 0.035, rand() * 6.3, -0.9 + rand() * 1.7]; }, ['#4a6b39', '#5d7d45', '#38573a', '#6f8a52'], 0.35);
  }
  /** Leaves: pointed, creased along the middle and bent down at the tip. */
  function leaves(count, place, tones, rough, flat = false) {
    const byTone = tones.map(() => []);
    const facing = tones.map(() => []);
    for (let i = 0; i < count; i += 1) {
      const [x, y, z, s, turn, lift] = place(i);
      const [c, sn, cl, sl] = [Math.cos(turn), Math.sin(turn), Math.cos(lift), Math.sin(lift)];
      const put = (u, v, up) => { const a = u * cl - up * sl; const h = u * sl + up * cl; return [x + a * c - v * sn, y + h, z + a * sn + v * c]; };
      if (flat) { // a fallen one, seen from above: five lobes and a stalk
        const mid = put(0, 0, s * 0.12);
        const out = [[1, 0], [0.42, 0.2], [0.55, 0.62], [0.1, 0.34], [-0.25, 0.72], [-0.32, 0.22], [-0.62, 0.05], [-1.1, 0.02], [-0.62, -0.05], [-0.32, -0.22], [-0.25, -0.72], [0.1, -0.34], [0.55, -0.62], [0.42, -0.2]].map(([u, v], k) => put(u * s, v * s * 0.95, k % 2 ? 0 : s * (0.05 + ((i * 7 + k) % 5) * 0.06)));
        out.forEach((p, k) => byTone[i % tones.length].push(...mid, ...out[(k + 1) % out.length], ...p));
        continue;
      }
      const spine = [[-1, 0, 0], [-0.62, 0.27, 0.1], [-0.12, 0.44, 0.13], [0.42, 0.3, 0.03], [1, 0, -0.26]].map(([u, v, up]) => [-1, 0, 1].map((side) => {
        const n = put(-0.25 * u - 0.1, side * -0.4, 1).map((c, k) => c - [x, y, z][k]); // rounded, so light slides over it
        return [put(u * s, side * v * s, (up + Math.abs(side) * v * 0.3) * s), n];
      }));
      for (let k = 0; k < 4; k += 1) for (const a of [0, 1]) {
        const [p, q, o, m] = [spine[k][a], spine[k][a + 1], spine[k + 1][a + 1], spine[k + 1][a]];
        for (const [at, n] of [p, o, q, p, m, o]) { byTone[i % tones.length].push(...at); facing[i % tones.length].push(...n); }
      }
    }
    byTone.forEach((list, i) => {
      if (!list.length) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(list), 3));
      if (flat) g.computeVertexNormals(); else { g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(facing[i]), 3)); g.normalizeNormals(); }
      kit.add('leaf', g, tones[i], { rough, vary: 0.25, shade: flat ? null : (px, y) => 0.4 + 0.6 * Math.min(Math.max((y - 0.44) / 0.3, 0), 1) }); // dark down inside
    });
  }

  kit.at(ax, 0, az, Math.PI / 4, () => { // the cut corner with the door
    post(0.16, 0.3); post(cut - 0.16, 0.3);
    fascia(cut);
    const [x0, x1] = [0.32, cut - 0.32];
    const m = (x0 + x1) / 2;
    box('step', x1 - x0, 0.13, 0.9, m, 0.03, -0.2, '#77726a', { r: 0.02, rough: 0.55 });
    // two leaves of glass and wood, set back
    for (const s of [0, 1]) {
      const w = (x1 - x0) / 2;
      const a = x0 + s * w;
      for (const [cx, cy, bw, bh] of [[a + 0.05, 1.3, 0.1, 2.4], [a + w - 0.05, 1.3, 0.1, 2.4], [a + w / 2, 0.36, w - 0.1, 0.5], [a + w / 2, 2.45, w - 0.1, 0.1], [a + w / 2, 1.02, w - 0.1, 0.07]]) box('front', bw, bh, 0.06, cx, cy, -0.36, PAINT, { ...wood });
      box('front', w - 0.3, 0.3, 0.03, a + w / 2, 0.36, -0.32, PAINT, { ...wood, r: 0.012 });
      tube('front', [[a + (s ? 0.05 : w - 0.05), 0.95, -0.27], [a + (s ? 0.05 : w - 0.05), 1.5, -0.27]], 0.014, '#b08a48', { steps: 1, rough: 0.2, metal: 1 });
      kit.quad('glass', [a + 0.1, 0.6, -0.36], [a + w - 0.1, 0.6, -0.36], [a + w - 0.1, 2.42, -0.36], [a + 0.1, 2.42, -0.36], '#ffffff');
    }
    box('front', x1 - x0, 0.1, 0.12, m, 2.56, -0.34, PAINT, wood);
    kit.quad('glass', [x0, 2.6, -0.34], [x1, 2.6, -0.34], [x1, 3.02, -0.34], [x0, 3.02, -0.34], '#ffffff');
    for (const s of [x0 - 0.02, x1 + 0.02]) box('front', 0.05, 3.0, 0.4, s, 1.5, -0.18, PAINT, wood);
    box('front', x1 - x0, 0.05, 0.42, m, 3.05, -0.18, PAINT, wood);
    // a round lamp over the door
    tube('paint', [[m, 3.36, 0.05], [m, 3.42, 0.26], [m, 3.3, 0.34]], 0.013, IRON, { steps: 8 });
    kit.add('lamp', new THREE.SphereGeometry(0.105, 32, 20).translate(m, 3.2, 0.34), '#ffd9a2', { rough: 3.4 });
    lathe('paint', [[0.045, 3.29], [0.05, 3.3], [0.02, 3.33]], m, 0, 0.34, IRON, { rough: 0.4 });
    floors(cut, A.base, A.storeys, { hex: A.hex, near: true, lights: 1, pitch: 2.2 });
  });

  kit.at(bx, 0, bz, Math.PI / 2, () => { // facing the side street
    const w = 13;
    for (const x of [0.13, 3.05]) post(x);
    bay(0.26, 2.92);
    kit.at(0, 0, 0, 0, () => { fascia(3.18); });
    const d = door(4.3, '#5a1717', { lit: 0.7 });
    const win = { x0: 6.5, x1: 7.6, y0: 0.95, y1: 2.75 };
    const win2 = { x0: 9.1, x1: 10.2, y0: 0.95, y1: 2.75 };
    kit.at(3.18, 0, 0, 0, () => {
      const move = (o) => ({ ...o, x0: o.x0 - 3.18, x1: o.x1 - 3.18 });
      wall('brick', w - 3.18, 0, A.base, [d, win, win2].map(move), A.hex);
      box('stone', w - 3.18, 0.34, 0.08, (w - 3.18) / 2, 0.17, 0.02, '#6f6a62', { rough: 0.7 });
      box('stone', w - 3.18, 0.14, 0.14, (w - 3.18) / 2, 3.9, 0, LIMESTONE, { rough: 0.8 });
    });
    sash(win.x0, win.y0, 1.1, 1.8, { lit: 0.9, near: true });
    sash(win2.x0, win2.y0, 1.1, 1.8, { lit: 0.02, near: true });
    floors(w, A.base, A.storeys, { hex: A.hex, lights: 0.35 });
    pipe(3.55, 10); pipe(12.7, 10);
    // meter box, vent, bell, an old bracket, a cable
    box('paint', 0.36, 0.5, 0.14, 11.3, 0.85, 0.07, '#7d8078', { r: 0.02, rough: 0.6 });
    box('paint', 0.26, 0.2, 0.03, 8.35, 0.5, 0.01, '#3d3a36', { r: 0.008 });
    for (let k = 0; k < 4; k += 1) box('paint', 0.2, 0.02, 0.04, 8.35, 0.44 + k * 0.045, 0.02, '#5a5650', { tilt: [0.5, 0, 0] });
    box('paint', 0.07, 0.16, 0.03, 4.02, 1.35, 0.02, '#b08a48', { r: 0.008, rough: 0.3, metal: 1 });
    tube('paint', [[3.7, 3.3, 0.02], [5.5, 3.26, 0.02], [8.2, 3.31, 0.02], [12.6, 3.24, 0.02]], 0.009, '#0c0d0e', { steps: 24, sides: 5 });
    tube('paint', [[11.3, 1.1, 0.05], [11.32, 2.2, 0.03], [11.3, 3.27, 0.02]], 0.012, '#0c0d0e', { steps: 8, sides: 5 });
  });

  // ---------- neighbours ----------

  const STYLES = [
    { bin: 'stone', hex: '#9a8f80', frame: '#d9d5c8' }, { bin: 'brick', hex: '#ffe2c8', frame: '#cfc8b8' }, { bin: 'stone', hex: '#6d7a80', frame: '#e2ddd0' },
    { bin: 'brick', hex: '#b7a39a', frame: '#2b2f33' }, { bin: 'stone', hex: '#a5876a', frame: '#d9d5c8' }, { bin: 'brick', hex: '#e0c0b0', frame: '#d9d2c0' },
  ];
  const SHOPS = [['#3a1620', '#ffcf9c'], ['#16324a', '#cfe6ff'], ['#30382a', '#ffe0b0'], ['#4a3414', '#ffd9a0'], ['#232326', '#ffb0a0']];
  let made = 0;
  /** A run of houses along a wall `length` long, starting at local x = 0. */
  function terrace(length, { first = 0, shops = 0.6, lights = 0.46, ground = true } = {}) {
    let x = 0;
    let i = first;
    while (x < length - 0.5) {
      const w = Math.min(length - x, 6.5 + rand() * 4.5);
      const s = STYLES[i % STYLES.length];
      const base = 3.5 + (i % 3) * 0.15;
      const storeys = 2 + ((i * 7) % 3 === 0 ? 1 : 0);
      kit.at(x, 0, (i % 2) * 0.02, 0, () => {
        floors(w, base, storeys, { ...s, lights, pitch: 2.1 + rand() * 0.5 });
        if (!ground) { wall(s.bin, w, 0, base, [], s.hex); return; }
        if (rand() < shops) {
          const [hex, sign] = SHOPS[made % SHOPS.length];
          const sw = w - 2.1;
          made += 1;
          shop(0.3, sw, hex, { lit: 0.75 + rand() * 0.55, sign, open: made % 4 !== 0, bays: Math.max(2, Math.round(sw / 2.2)) });
          const d = door(w - 1.45, ['#1b3a4a', '#4a2a12', '#26402c'][made % 3]);
          wall(s.bin, w, 0, base, [{ x0: 0.3, x1: 0.3 + sw, y0: 0, y1: 3.35, deep: 0.12 }, d], s.hex);
        } else {
          const d = door(0.6, ['#24465a', '#5a1f1f', '#2a2a2e'][i % 3], { lit: rand() < 0.6 ? 0.7 : 0.02 });
          const wins = [];
          for (let wx = 2.4; wx + 1.3 < w; wx += 2) { wins.push({ x0: wx, x1: wx + 1.05, y0: 0.95, y1: 2.75 }); sash(wx, 0.95, 1.05, 1.8, { lit: rand() < 0.5 ? 0.6 + rand() * 0.5 : 0.012, frame: s.frame }); }
          wall(s.bin, w, 0, base, [d, ...wins], s.hex);
        }
        pipe(0.05, base + storeys * 3.15);
      });
      x += w;
      i += 1;
    }
  }
  kit.far(() => {
    kit.at(-28, 0, -3.2, 0, () => terrace(17, { first: 2, shops: 0.5 })); // left of the shop
    kit.at(0.1, 0, -18, Math.PI / 2, () => terrace(46, { first: 0 })); // up the side street, west side
    kit.at(11.6, 0, -64, -Math.PI / 2, () => terrace(60.5, { first: 3 })); // and its east side
    kit.at(11.6, 0, -3.5, 0, () => terrace(16, { first: 4, shops: 0.9 }));
    kit.at(-8, 0, -64, 0, () => terrace(30, { first: 1, lights: 0.45 })); // where the side street ends
    kit.at(26, 0, 14.2, Math.PI, () => terrace(54, { first: 5, shops: 0.8, lights: 0.4 })); // behind the audience: seen only in the glass
  });

  // ---------- kerbs ----------

  const granite = { r: 0.018, rough: 0.55, vary: 0.22 };
  const stoneAlong = (x0, z0, x1, z1, close = true) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.round(len / 0.92);
    const yaw = Math.atan2(-(z1 - z0), x1 - x0);
    for (let i = 0; i < n; i += 1) {
      const k = (i + 0.5) / n;
      box('stone', len / n - 0.008, 0.3, 0.16, x0 + (x1 - x0) * k, -0.152 + (rand() - 0.5) * 0.006, z0 + (z1 - z0) * k, '#8f8d8a', { ...granite, r: close ? 0.018 : 0, tilt: [0, yaw + (rand() - 0.5) * 0.006, 0] });
    }
  };
  const inset = 0.08;
  const { front, side, radius } = KERB;
  stoneAlong(-28, front - inset, side - radius, front - inset);
  stoneAlong(side - inset, front - radius, side - inset, -20);
  const arc = (cx, cz, r, a0, a1) => { const n = Math.round((Math.abs(a1 - a0) * r) / 0.55); for (let i = 0; i < n; i += 1) { const a = a0 + ((i + 0.5) / n) * (a1 - a0); box('stone', (Math.abs(a1 - a0) * r) / n - 0.004, 0.3, 0.16, cx + Math.sin(a) * r, -0.152, cz + Math.cos(a) * r, '#8f8d8a', { ...granite, tilt: [0, a, 0] }); } };
  arc(side - radius, front - radius, radius - inset, 0, Math.PI / 2);
  arc(9.4 + radius, front - radius, radius - inset, -Math.PI / 2, 0);
  stoneAlong(9.4 + radius, front - inset, 28, front - inset);
  kit.far(() => {
    stoneAlong(side - inset, -20, side - inset, -64, false);
    stoneAlong(9.4 + inset, front - radius, 9.4 + inset, -64, false);
    stoneAlong(-28, 10.3, 28, 10.3, false);
  });

  // ---------- things on the pavement ----------

  function streetLamp(x, z, near) {
    const iron = { rough: 0.42, metal: 0.2, sides: near ? 24 : 10 };
    lathe('paint', [[0.17, 0], [0.17, 0.1], [0.14, 0.14], [0.13, 0.5], [0.15, 0.54], [0.15, 0.6], [0.08, 0.7], [0.062, 0.8], [0.055, 2.0], [0.07, 2.03], [0.07, 2.09], [0.05, 2.12], [0.04, 3.2], [0.07, 3.24], [0.03, 3.32], [0.03, 3.4]], x, 0, z, IRON, iron);
    tube('paint', [[x - 0.32, 3.12, z], [x + 0.32, 3.12, z]], 0.014, IRON, { steps: 1 });
    // the lantern: glass that glows, four corner bars, a roof
    lathe('lamp', [[0.02, 3.42], [0.115, 3.44], [0.19, 3.86], [0.02, 3.88]], x, 0, z, LAMPS[0].hex, { sides: 4, rough: near ? 4.2 : 6 });
    for (let k = 0; k < 4; k += 1) { const a = (k / 4) * Math.PI * 2; tube('paint', [[x + Math.sin(a) * 0.12, 3.4, z + Math.cos(a) * 0.12], [x + Math.sin(a) * 0.2, 3.88, z + Math.cos(a) * 0.2]], 0.012, IRON, { steps: 1, sides: 6 }); }
    lathe('paint', [[0.03, 3.4], [0.13, 3.4], [0.13, 3.43], [0.02, 3.43]], x, 0, z, IRON, { sides: 4 });
    lathe('paint', [[0.24, 3.87], [0.245, 3.9], [0.12, 4.03], [0.05, 4.07], [0.06, 4.12], [0.02, 4.16], [0.02, 4.24], [0, 4.25]], x, 0, z, IRON, { ...iron, sides: 8 });
  }
  streetLamp(2.72, -5.6, true);
  kit.far(() => { for (const [x, z] of [[9.95, -13.6], [2.72, -21.6], [9.95, -29.6], [2.72, -37.6], [9.95, -45.6], [2.72, -53.6]]) streetLamp(x, z, false); });

  // litter bin
  lathe('paint', [[0.2, 0.02], [0.24, 0.05], [0.25, 0.74], [0.275, 0.76], [0.275, 0.8], [0.255, 0.82], [0.24, 0.9], [0.17, 0.97], [0, 0.99]], 2.75, 0, -2.5, '#141b1c', { sides: 28, rough: 0.38 });
  for (let k = 0; k < 18; k += 1) { const a = (k / 18) * Math.PI * 2; box('paint', 0.05, 0.62, 0.015, 2.75 + Math.sin(a) * 0.253, 0.4, -2.5 + Math.cos(a) * 0.253, '#1c2627', { r: 0.006, rough: 0.35, tilt: [0, a, 0] }); }
  box('paint', 0.26, 0.09, 0.02, 2.66, 0.83, -2.24, '#050606', { tilt: [0, -0.3, 0] });

  // bollards where the kerb turns
  for (const [x, z] of [[2.92, 1.15], [1.95, 2.12]]) {
    lathe('paint', [[0.1, 0], [0.1, 0.025], [0.062, 0.03], [0.062, 0.9], [0.056, 0.915], [0, 0.92]], x, 0, z, IRON, { sides: 24, rough: 0.36, metal: 0.3 });
    lathe('paint', [[0.0635, 0.74], [0.0635, 0.82]], x, 0, z, '#c9c6bb', { sides: 24, rough: 0.3 });
  }

  // the folding board by the door, chalk shapes on it
  kit.at(-2.55, 0, -2.3, 0.42, () => {
    for (const s of [1, -1]) {
      box('paint', 0.6, 1.0, 0.03, 0, 0.5, s * 0.17, '#5b3a20', { r: 0.008, rough: 0.5, tilt: [-s * 0.17, 0, 0] });
      box('paint', 0.5, 0.84, 0.032, 0, 0.52, s * 0.172, '#15181a', { rough: 0.8, tilt: [-s * 0.17, 0, 0] });
    }
    const chalk = (w, h, x, y) => box('paint', w, h, 0.004, x, y, 0.19 - (y - 0.52) * 0.172, '#9a9587', { rough: 0.95, vary: 0.3, tilt: [-0.17, 0, 0] });
    kit.add('paint', new THREE.RingGeometry(0.075, 0.09, 24).rotateX(-0.17).translate(0, 0.79, 0.146), '#d9b070', { rough: 0.95 });
    for (const [w, y] of [[0.3, 0.62], [0.36, 0.55], [0.24, 0.48], [0.34, 0.35], [0.28, 0.28]]) chalk(w, 0.016, 0, y);
  });

  // covers and gratings
  kit.at(1.3, 0.002, -2.0, 0.02, () => {
    box('paint', 0.62, 0.012, 0.46, 0, 0, 0, '#23282a', { rough: 0.35, metal: 0.6, r: 0.004 });
    for (let i = 0; i < 9; i += 1) for (let j = 0; j < 7; j += 1) box('paint', 0.04, 0.008, 0.012, -0.26 + i * 0.065, 0.008, -0.19 + j * 0.063, '#2c3234', { rough: 0.3, metal: 0.7, tilt: [0, (i + j) % 2 ? 0.78 : -0.78, 0] });
  });
  kit.at(0.2, -KERB.drop, 2.86, 0, () => {
    box('paint', 0.52, 0.01, 0.36, 0, 0.002, 0, '#0a0c0c', { rough: 0.5 });
    for (let i = 0; i < 10; i += 1) box('paint', 0.022, 0.02, 0.34, -0.23 + i * 0.051, 0.006, 0, '#3a4041', { rough: 0.3, metal: 0.8, r: 0.004 });
    for (const z of [-0.17, 0.17]) box('paint', 0.54, 0.02, 0.03, 0, 0.006, z, '#3a4041', { rough: 0.3, metal: 0.8 });
  });
  kit.at(-2.6, -KERB.drop + 0.002, 8.0, 0.3, () => {
    lathe('paint', [[0.33, 0], [0.33, 0.008], [0.29, 0.01], [0.285, 0.006], [0, 0.006]], 0, 0, 0, '#2b3032', { sides: 36, rough: 0.35, metal: 0.7 });
    for (let i = 0; i < 40; i += 1) { const a = i * 2.4; const r = 0.045 * Math.sqrt(i); box('paint', 0.03, 0.006, 0.03, Math.sin(a) * r, 0.009, Math.cos(a) * r, '#343a3c', { rough: 0.3, metal: 0.7 }); }
  });

  // traffic lights for the crossing, on the far corner and beside the near one
  function signal(x, z, yaw) {
    kit.at(x, 0, z, yaw, () => {
      lathe('paint', [[0.09, 0], [0.09, 0.3], [0.05, 0.34], [0.05, 3.1]], 0, 0, 0, '#22282a', { sides: 14, rough: 0.45 });
      box('paint', 0.3, 0.86, 0.2, 0, 2.62, 0.12, '#0c0e0f', { r: 0.04, rough: 0.5 });
      [['#ff3a22', 5], ['#3a2608', 0.05], ['#06240f', 0.05]].forEach(([hex, glow], i) => {
        kit.add('lamp:signal', new THREE.CircleGeometry(0.088, 22).translate(0, 2.88 - i * 0.26, 0.235), hex, { rough: glow });
        box('paint', 0.22, 0.012, 0.16, 0, 2.985 - i * 0.26, 0.29, '#0c0e0f', { tilt: [0.12, 0, 0] });
      });
    });
  }
  signal(9.9, -2.4, 0.2);
  signal(9.75, 1.6, -0.5);

  // two small tables under the awning, wet, nobody at them
  for (const [x, z] of [[-4.55, -2.1], [-7.4, -2.15]]) {
    lathe('paint', [[0, 0.72], [0.3, 0.72], [0.31, 0.73], [0.3, 0.745], [0, 0.747]], x, 0, z, '#2a3230', { sides: 36, rough: 0.14, metal: 0.4 });
    lathe('paint', [[0.02, 0.05], [0.02, 0.72]], x, 0, z, IRON, { sides: 12 });
    for (let k = 0; k < 3; k += 1) { const a = k * 2.1 + 0.4; tube('paint', [[x, 0.2, z], [x + Math.sin(a) * 0.14, 0.09, z + Math.cos(a) * 0.14], [x + Math.sin(a) * 0.26, 0.012, z + Math.cos(a) * 0.26]], 0.012, IRON, { steps: 6 }); }
    for (const s of [-1, 1]) kit.at(x + s * 0.56, 0, z + 0.05 * s, -s * (Math.PI / 2 - 0.25), () => { // a folding chair: two bent frames and slats
      for (const a of [-0.19, 0.19]) {
        tube('paint', [[a, 0.01, 0.2], [a, 0.45, -0.1], [a, 0.86, -0.24]], 0.011, IRON, { steps: 8 });
        tube('paint', [[a * 0.9, 0.01, -0.24], [a * 0.9, 0.44, 0.17]], 0.011, IRON, { steps: 1 });
      }
      for (let k = 0; k < 5; k += 1) box('paint', 0.38, 0.016, 0.055, 0, 0.455, -0.15 + k * 0.075, '#4d3420', { rough: 0.22, vary: 0.2, r: 0.005 });
      for (let k = 0; k < 2; k += 1) box('paint', 0.38, 0.07, 0.014, 0, 0.72 + k * 0.1, -0.205 - k * 0.03, '#4d3420', { rough: 0.22, vary: 0.2, r: 0.005, tilt: [-0.3, 0, 0] });
    });
  }

  // strings of small bulbs over the side street
  for (const [z, sag, h] of [[-9.5, 0.75, 5.0], [-17.5, 0.8, 5.6], [-26, 0.8, 6.2]]) {
    const [a, b] = [0.12, 11.58];
    const line = (k) => [a + (b - a) * k, h - sag * 4 * k * (1 - k), z + Math.sin(k * 3) * 0.12];
    tube('paint', Array.from({ length: 13 }, (_, i) => line(i / 12)), 0.007, '#090a0b', { steps: 40, sides: 4 });
    const n = 17;
    for (let i = 1; i < n; i += 1) { const [x, y, w] = line(i / n); box('paint', 0.03, 0.05, 0.03, x, y - 0.03, w, '#0a0b0c'); kit.add('lamp', new THREE.SphereGeometry(0.036, 10, 8).translate(x, y - 0.085, w), '#ffc27c', { rough: 5 }); }
  }

  // a cabinet, a pole with a plain round plate, and old paper on the wall by the side door
  box('stone', 0.75, 0.08, 0.36, 11.2, 0.04, -5.6, '#77726a', { rough: 0.8 });
  box('paint', 0.7, 1.15, 0.32, 11.2, 0.65, -5.6, '#33443c', { r: 0.02, rough: 0.5 });
  lathe('paint', [[0.03, 0], [0.03, 2.55]], 9.75, 0, -7.4, '#5b6264', { sides: 12, rough: 0.4, metal: 0.6 });
  kit.add('paint', new THREE.CylinderGeometry(0.2, 0.2, 0.012, 32).rotateX(Math.PI / 2).translate(9.75, 2.36, -7.36), '#1d4a7a', { rough: 0.35 });
  kit.add('paint', new THREE.RingGeometry(0.165, 0.19, 32).translate(9.75, 2.36, -7.35), '#d8d4c8', { rough: 0.35 });
  kit.at(bx, 0, bz, Math.PI / 2, () => { for (const [x, y, w, h, hex, turn] of [[8.3, 1.75, 0.42, 0.6, '#a89a78', 0.02], [8.55, 1.5, 0.38, 0.54, '#7a3a2a', -0.05], [8.12, 1.3, 0.3, 0.42, '#51666a', 0.04]]) box('paint', w, h, 0.004, x, y, 0.008, hex, { rough: 0.9, tilt: [0, 0, turn] }); });

  // leaves the rain brought down
  const fallen = (count, spot) => leaves(count, () => { const [x, y, z] = spot(); return [x, y, z, 0.03 + rand() * 0.028, rand() * 6.3, (rand() - 0.5) * 0.2]; }, ['#6d3d12', '#8a5a18', '#4d2a10', '#7a2f12', '#5f5a1c'], 0.3, true);
  fallen(90, () => [-7 + rand() * 10, 0.006, -2.7 + rand() ** 1.6 * 5]);
  fallen(150, () => [-8 + rand() * 10, -KERB.drop + 0.006, KERB.front + 0.03 + rand() ** 2.4 * 1.2]);
  fallen(60, () => [KERB.side + 0.03 + rand() ** 2.4 * 0.9, -KERB.drop + 0.006, -9 + rand() * 9]);
  fallen(50, () => [-5 + rand() * 10, -KERB.drop + 0.006, 3 + rand() * 6]);

  return { ax, az, bx, bz, long, cut };
}

/** The ground: two flat sheets, one for the road and one for the pavements round it. */
export function groundShapes() {
  const { front, side, radius } = KERB;
  const flat = (shape, y) => new THREE.ShapeGeometry(shape, 24).rotateX(Math.PI / 2).translate(0, y, 0); // the shape is drawn in x and z
  const near = new THREE.Shape();
  const e = 0.15; // the kerb stones cover the edge
  near.moveTo(-28, front - e); near.lineTo(side - radius, front - e);
  near.absarc(side - radius, front - radius, radius - e, Math.PI / 2, 0, true);
  near.lineTo(side - e, -64); near.lineTo(-0.5, -64); near.lineTo(-0.5, -5.4); near.lineTo(-2, -3.8); near.lineTo(-28, -3.8);
  const across = new THREE.Shape();
  across.moveTo(28, front - e); across.lineTo(9.4 + radius, front - e);
  across.absarc(9.4 + radius, front - radius, radius - e, Math.PI / 2, Math.PI, false);
  across.lineTo(9.4 + e, -64); across.lineTo(12, -64); across.lineTo(12, -4); across.lineTo(28, -4);
  const behind = new THREE.Shape();
  behind.moveTo(-28, 10.4); behind.lineTo(28, 10.4); behind.lineTo(28, 14.6); behind.lineTo(-28, 14.6);
  const road = new THREE.PlaneGeometry(56, 76).rotateX(-Math.PI / 2).translate(0, -KERB.drop, -27);
  return { paving: [near, across, behind].map((s) => flat(s, 0)), road };
}
