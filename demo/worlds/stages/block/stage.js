// The block world's look: a sunlit courtyard made of soft blocks. A stage is only a place and its light; who walks in
// it and what they do comes from the runtime. Everything still is merged into a few meshes, so it draws in one go.

import * as THREE from '../../vendor/three.webgpu.js';
import { attribute, cameraPosition, color, fog, mix, normalWorld, positionWorld, positionWorldDirection, smoothstep, vec3 } from '../../vendor/three.tsl.js';
import { RoundedBoxGeometry } from '../../vendor/RoundedBoxGeometry.js';
import { mergeGeometries } from '../../vendor/BufferGeometryUtils.js';
import { random } from '../../runtime/math.js';
import { createMachine, createPicture } from './things.js';

// One short palette. Characters bring the strong colour; the place stays quieter than they are.
export const PALETTE = {
  stone: '#d8c4a0', stoneDark: '#c2a981', wall: '#e8cfaa', roof: '#e0704f', leaf: '#6fa56b', leafLight: '#93bf7e', leafDark: '#4f8a63',
  wood: '#a8683f', bark: '#80573f', brass: '#e0a63c', sky: '#8ec5ea', haze: '#f7ead6', shade: '#6f86a8',
};

/** `place` says whether the machine works and whether there is a picture; `face` is who is in it. */
export function createBlockStage(place, face = null) {
  const scene = new THREE.Scene();
  const rand = random(144);
  const pieces = [];
  const paint = new THREE.Color();

  /** One soft block. The bevel is in metres, so every size of block has the same crafted edge. */
  function box(w, h, d, x, y, z, hex, { r = 0.035, turn = 0, vary = 0.03, seg = 2, low = 0 } = {}) {
    const g = new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
    g.deleteAttribute('uv');
    if (turn) g.rotateY(turn);
    g.translate(x, y, z);
    paint.set(hex).offsetHSL((rand() - 0.5) * vary * 0.25, 0, (rand() - 0.5) * vary);
    const p = g.attributes.position;
    const c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i += 1) { // a little darker toward the ground it stands on
      const k = low ? 1 - low * (1 - Math.min(Math.max((p.getY(i) - (y - h / 2)) / h, 0), 1)) : 1;
      c.set([paint.r * k, paint.g * k, paint.b * k], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    pieces.push(g);
  }

  // Paving, laid in a running bond. Grout is the darker slab under it.
  box(17.4, 0.3, 13.8, 0, -0.21, 2.6, '#a08a68', { vary: 0 });
  const tile = 0.86;
  for (let j = 0; j < 16; j += 1) for (let i = -10; i <= 10; i += 1) {
    const x = i * tile + (j % 2 ? tile / 2 : 0);
    if (Math.abs(x) > 8.5) continue;
    box(tile - 0.022, 0.12, tile - 0.022, x, -0.06, -3.8 + j * tile, (i * 7 + j * 3) % 11 === 0 ? PALETTE.stoneDark : PALETTE.stone, { r: 0.02, vary: 0.035, seg: 1 });
  }

  // Lawn and the low wall that closes the back of the courtyard, with an arch in it.
  box(60, 0.6, 40, 0, -0.62, -12, PALETTE.leaf, { vary: 0, r: 0.1 });
  for (let i = -9; i <= 9; i += 1) {
    if (i === 0 || i === 1) continue;
    for (let k = 0; k < 2; k += 1) box(0.98, 0.42, 0.42, i * 1 - 0.5 + (k ? 0.5 : 0), 0.21 + k * 0.42, -4.35, PALETTE.wall, { vary: 0.045, low: 0.1 });
    box(1.02, 0.12, 0.52, i * 1 - 0.5, 0.9, -4.35, PALETTE.stoneDark, { vary: 0.03 });
  }
  for (const x of [-0.72, 1.72]) {
    for (let k = 0; k < 5; k += 1) box(0.56, 0.5, 0.56, x, 0.25 + k * 0.5, -4.35, PALETTE.wall, { vary: 0.05, turn: (rand() - 0.5) * 0.03, low: k ? 0 : 0.12 });
    box(0.7, 0.16, 0.7, x, 2.58, -4.35, PALETTE.roof, { vary: 0.03 });
  }
  box(3.3, 0.34, 0.5, 0.5, 2.83, -4.35, PALETTE.roof, { r: 0.06 });
  for (let k = 0; k < 6; k += 1) box(1.5 + k * 0.05, 0.1, 0.62, 0.5 + Math.sin(k * 0.5) * 0.5, -0.09, -5 - k * 0.78, PALETTE.stone, { turn: Math.sin(k * 0.6) * 0.1, vary: 0.05 });

  // Trees: stacked crowns, no two alike.
  function tree(x, z, s, base = 0) {
    const h = 1.15 * s;
    box(0.24 * s, h, 0.24 * s, x, base + h / 2, z, PALETTE.bark, { turn: 0.3, r: 0.05, low: 0.2 });
    const tones = [PALETTE.leafDark, PALETTE.leaf, PALETTE.leafLight];
    for (const [dx, dy, dz, w, tone] of [[0, 0.32, 0, 1.55, 0], [0.32, 0.72, 0.22, 1.1, 1], [-0.42, 0.68, -0.12, 0.98, 1], [0.02, 1.12, 0.02, 0.96, 2], [-0.3, 0.3, 0.52, 0.72, 1], [0.5, 0.28, -0.42, 0.66, 0]]) {
      box(w * s, w * s * 0.68, w * s, x + dx * s, base + h + dy * s, z + dz * s, tones[tone], { turn: rand() * 0.7, r: 0.16 * s, seg: 3, vary: 0.05, low: 0.22 });
    }
  }
  const ring = (x, z, r, h) => { // a round planter from wedge blocks
    const n = Math.round(r * 13);
    for (let i = 0; i < n; i += 1) { const a = (i / n) * Math.PI * 2; box((Math.PI * 2 * r) / n - 0.015, h, 0.2, x + Math.sin(a) * (r - 0.1), h / 2, z + Math.cos(a) * (r - 0.1), PALETTE.wall, { turn: a, vary: 0.05, low: 0.12 }); }
    box(r * 1.35, h * 0.8, r * 1.35, x, h * 0.42, z, '#8a6a52', { r: 0.1, turn: 0.78 });
    box(r * 1.3, h * 0.8, r * 1.3, x, h * 0.42, z, '#8a6a52', { r: 0.1 });
  };
  ring(-3.7, -2.3, 0.93, 0.36);
  tree(-3.7, -2.3, 1.18, 0.26);
  ring(5.1, -2.6, 0.53, 0.36);
  for (const [dx, dz, s] of [[-0.1, 0.05, 0.62], [0.16, -0.12, 0.44], [0.12, 0.2, 0.36]]) box(s, s * 0.8, s, 5.1 + dx, 0.32 + s * 0.36, -2.6 + dz, s > 0.5 ? PALETTE.leaf : PALETTE.leafLight, { r: 0.1, turn: rand(), seg: 3, low: 0.2 });

  if (!place.machine) { // The bench, and the machine standing idle.
  for (const dz of [-0.13, 0, 0.13]) box(1.9, 0.055, 0.115, -0.5, 0.45, -3.2 + dz, PALETTE.wood, { r: 0.02, vary: 0.05 });
  for (const dy of [0.66, 0.8]) box(1.9, 0.1, 0.05, -0.5, dy, -3.4, PALETTE.wood, { r: 0.02, vary: 0.05 });
  for (const dx of [-0.78, 0.78]) { box(0.1, 0.43, 0.42, -0.5 + dx, 0.215, -3.2, PALETTE.shade, { r: 0.03 }); box(0.1, 0.5, 0.06, -0.5 + dx, 0.66, -3.43, PALETTE.shade, { r: 0.03 }); }

  box(1.46, 0.3, 0.96, 2.75, 0.15, -2.7, PALETTE.wall, { r: 0.05, low: 0.12 });
  box(1.1, 0.62, 0.62, 2.75, 0.6, -2.7, '#5f8f95', { r: 0.09, seg: 3 });
  box(1.2, 0.08, 0.72, 2.75, 0.94, -2.7, PALETTE.brass, { r: 0.03 });
  box(0.34, 0.5, 0.34, 2.75, 1.2, -2.7, '#5f8f95', { r: 0.08, seg: 3 });
  }
  const machine = place.machine ? createMachine(PALETTE) : null;
  const picture = place.picture ? createPicture(place, face, PALETTE) : null;
  if (machine) { machine.group.position.set(place.machine.x, 0, place.machine.z); scene.add(machine.group); }
  if (picture) scene.add(picture.group, picture.trail);

  // Beyond the wall: trees, then block hills that fade into the haze.
  for (const [x, z, s] of [[-7.4, -6.4, 1.05], [-5.4, -9.4, 1.35], [-2.2, -8.6, 0.8], [3.9, -8.8, 0.95], [6.4, -6.8, 0.85], [8.8, -9.2, 1.4], [-10.5, -9.5, 1.5], [11.6, -8, 1.2], [-9.2, -4.4, 0.95], [9.4, -4.8, 1]]) tree(x, z, s, -0.32);
  for (let i = 0; i < 46; i += 1) {
    const a = -1.25 + (i / 45) * 2.5;
    const far = 27 + rand() * 16;
    const s = 2.6 + rand() * 3.4;
    box(s, s * (0.55 + rand() * 0.75), s, Math.sin(a) * far, s * 0.16 - 0.6, -Math.cos(a) * far, i % 3 ? PALETTE.leafDark : PALETTE.leaf, { r: 0.4, turn: rand(), vary: 0.05 });
  }

  const still = new THREE.Mesh(mergeGeometries(pieces), new THREE.MeshStandardNodeMaterial({ roughness: 0.86 }));
  for (const g of pieces) g.dispose();
  still.castShadow = true;
  still.receiveShadow = true;
  still.name = 'courtyard';

  // ---------- air and light ----------

  const sunDirection = new THREE.Vector3(-0.52, 0.78, 0.5).normalize();
  const haze = color(PALETTE.haze);
  const zenith = color('#4f9fe0');
  const horizon = color(PALETTE.sky);
  const skyColor = (direction) => {
    const up = direction.y.clamp(0, 1);
    const base = mix(mix(haze, horizon, smoothstep(0.0, 0.09, up)), zenith, smoothstep(0.05, 0.42, up));
    const sun = direction.dot(vec3(sunDirection.x, sunDirection.y, sunDirection.z)).clamp(0, 1);
    return base.add(vec3(1, 0.86, 0.62).mul(sun.pow(24).mul(0.22)));
  };
  scene.backgroundNode = skyColor(positionWorldDirection);
  const distance = positionWorld.sub(cameraPosition).length();
  still.material.colorNode = attribute('color', 'vec3');
  scene.add(still);
  // Distance haze: the far hills fade, and people near the camera never do.
  scene.fogNode = fog(skyColor(positionWorld.sub(cameraPosition).normalize().mul(vec3(1, 0.3, 1))), smoothstep(9, 46, distance).mul(0.82));

  const sun = new THREE.DirectionalLight('#ffe6c4', 3.3);
  sun.position.copy(sunDirection).multiplyScalar(18);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -9.5, right: 9.5, top: 8, bottom: -6.5, near: 2, far: 34 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.022;
  sun.shadow.radius = 3.2;
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight('#dbe9fb', '#ecd2ac', 0.95));

  // Clouds: a few soft blocks that cross the sky very slowly.
  const clouds = new THREE.Group();
  const white = new THREE.MeshBasicNodeMaterial({ color: '#fffaf1', fog: false });
  white.colorNode = mix(color('#dfe9f3'), color('#fffaf2'), smoothstep(-0.6, 0.7, normalWorld.y.add(normalWorld.x.mul(-0.4))));
  for (let i = 0; i < 6; i += 1) {
    const c = new THREE.Group();
    const parts = [];
    for (let k = 0; k < 4; k += 1) { const s = 2.2 - Math.abs(k - 1.4) * 0.6; const g = new RoundedBoxGeometry(s * 1.5, s * 0.6, s, 3, 0.28); g.translate(k * 1.5 - 2, s * 0.22 + rand() * 0.3, rand() * 0.6); parts.push(g); }
    c.add(new THREE.Mesh(mergeGeometries(parts), white));
    c.position.set(-34 + i * 13.5 + rand() * 4, 10.5 + rand() * 7, -40 - rand() * 8);
    clouds.add(c);
  }
  scene.add(clouds);

  // Reflections and bounce come from the sky itself. `rehearse`: see view.js.
  async function environment(renderer, rehearse) {
    const probe = new THREE.Scene();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide }));
    const d = positionWorld.normalize();
    dome.material.colorNode = mix(color('#cdb48d'), skyColor(d), smoothstep(-0.12, 0.04, d.y));
    probe.add(dome);
    const pmrem = new THREE.PMREMGenerator(renderer);
    let soft = null;
    const photograph = () => { soft = pmrem.fromScene(probe, 0.03, 0.1, 100, { renderTarget: soft }); };
    await rehearse(photograph);
    photograph();
    scene.environment = soft.texture;
    scene.environmentIntensity = 0.8;
    pmrem.dispose();
  }

  return {
    scene, sun, environment,
    exposure: 0.95,
    camera: { fov: 26, near: 0.4, far: 90 },
    paper: (hue) => picture?.paper(hue),
    /** What the things in it are doing: state from the performance, awake how far the picture has woken, rock how far the frame leans. */
    things(state, awake, dt, calm, rock) { if (!state) return; machine?.set(state, dt, calm); picture?.set(state, awake, rock); },
    update(time) { clouds.position.x = ((time * 0.12) % 8) - 4; },
  };
}
