// How the things in the block world look and move: the machine with a handle on each side, the picture frame, and the
// line of lamps from one to the other. What they do is decided in runtime/things.js; this only draws it.

import * as THREE from '../../vendor/three.webgpu.js';
import { attribute, color, mix, smoothstep, uniform, uv, vec2, vec3 } from '../../vendor/three.tsl.js';
import { RoundedBoxGeometry } from '../../vendor/RoundedBoxGeometry.js';
import { mergeGeometries } from '../../vendor/BufferGeometryUtils.js';

const AXLE = { y: 0.57, z: 0.2, out: 0.66, arm: 0.115 }; // from the machine's middle; out: how far aside a hand holds it

/** Where a hand holds the handle in `slot` when the machine has turned by `angle`. */
export function gripAt(machine, slot, angle) {
  const side = slot === 0 ? -1 : 1;
  return { side: slot === 0 ? 'left' : 'right', x: machine.x + side * AXLE.out, y: AXLE.y + Math.cos(angle) * AXLE.arm, z: machine.z + AXLE.z + Math.sin(angle) * AXLE.arm };
}

const soft = (w, h, d, x, y, z, r = 0.03, seg = 3) => { const g = new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.01, h / 2.01, d / 2.01)); g.deleteAttribute('uv'); g.translate(x, y, z); return g; };
const tint = (g, hex) => { const c = new THREE.Color(hex); const n = g.attributes.position.count; const a = new Float32Array(n * 3); for (let i = 0; i < n; i += 1) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
const solid = (parts, options = {}) => {
  const m = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardNodeMaterial({ roughness: 0.6, ...options }));
  m.material.colorNode = attribute('color', 'vec3');
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
};

export function createMachine(palette) {
  const group = new THREE.Group();
  const teal = '#4c8b93';
  group.add(solid([
    tint(soft(0.96, 0.2, 0.86, 0, 0.1, 0, 0.05), palette.wall),
    tint(soft(0.76, 0.74, 0.6, 0, 0.56, 0, 0.11, 4), teal),
    tint(soft(0.86, 0.09, 0.68, 0, 0.955, 0, 0.035), palette.brass),
    tint(soft(0.2, 0.3, 0.2, 0, 1.12, -0.02, 0.05), teal),
    ...[-1, 1].map((s) => tint(soft(0.09, 0.2, 0.2, s * 0.4, AXLE.y, AXLE.z, 0.04), palette.brass)),
    tint(soft(0.62, 0.17, 0.05, 0, 0.68, 0.3, 0.05), '#2c4a55'),
  ]));
  // Lamps that fill up as it is wound.
  const lamps = Array.from({ length: 5 }, (_, i) => lamp(0.055, (i - 2) * 0.112, 0.68, 0.335));
  for (const l of lamps) group.add(l.mesh);
  const handles = [-1, 1].map((s) => {
    const g = new THREE.Group();
    g.position.set(0, AXLE.y, AXLE.z);
    g.add(solid([
      tint(soft(0.05, AXLE.arm + 0.1, 0.075, s * 0.48, AXLE.arm / 2, 0, 0.02), '#33424c'),
      tint(soft(0.19, 0.075, 0.075, s * (AXLE.out - 0.02), AXLE.arm, 0, 0.034, 4), '#e0452f'),
    ]));
    group.add(g);
    return g;
  });
  // On top, sails that turn with it, and go on turning by themselves once it is wound.
  const sails = new THREE.Group();
  sails.position.set(0, 1.42, 0.1);
  const blades = [];
  ['#e0452f', '#f4c430', '#2456c9', '#fbf3e4'].forEach((hex, i) => { const g = soft(0.15, 0.27, 0.035, 0.045, 0.2, 0, 0.03); g.rotateZ((i * Math.PI) / 2); blades.push(tint(g, hex)); });
  blades.push(tint(soft(0.11, 0.11, 0.09, 0, 0, 0.015, 0.045), palette.brass));
  sails.add(solid(blades));
  group.add(sails, solid([tint(soft(0.06, 0.4, 0.06, 0, 1.3, 0, 0.02), palette.brass)]));
  let own = 0;
  return {
    group,
    /** state: { angle, wound }; dt drives only what turns by itself. */
    set({ angle, wound }, dt, calm) {
      handles[0].rotation.x = angle;
      handles[1].rotation.x = angle;
      if (wound >= 1 && !calm) own += dt * 1.1;
      if (wound < 1) own = 0;
      sails.rotation.z = -angle - own;
      lamps.forEach((l, i) => l.on(wound * 5.6 - i));
    },
  };
}

function lamp(size, x, y, z) {
  const lit = uniform(0);
  const mesh = new THREE.Mesh(soft(size, size, size * 0.7, x, y, z, size * 0.3), new THREE.MeshStandardNodeMaterial({ roughness: 0.35 }));
  mesh.material.colorNode = mix(color('#7b8a8c'), color('#ffd35c'), lit);
  mesh.material.emissiveNode = vec3(1, 0.62, 0.16).mul(lit).mul(1.1);
  return { mesh, on: (k) => { lit.value = Math.min(Math.max(k, 0), 1); } };
}

/** The frame, what is left in it when somebody walks out, and the lamps on the ground from the machine. */
export function createPicture(place, face, palette) {
  const { size, up } = place.picture;
  const group = new THREE.Group();
  const w = size / 2 + 0.055;
  group.add(solid([
    ...[-1, 1].map((s) => tint(soft(0.11, size + 0.22, 0.14, s * w, up, 0, 0.035), palette.wood)),
    ...[-1, 1].map((s) => tint(soft(size, 0.11, 0.14, 0, up + s * w, 0, 0.035), palette.wood)),
    ...[-1, 1].map((s) => tint(soft(0.12, up - w + 0.02, 0.12, s * (w - 0.12), (up - w) / 2, -0.01, 0.03), palette.wood)),
    ...[-1, 1].map((s) => tint(soft(0.2, 0.07, 0.42, s * (w - 0.12), 0.035, -0.01, 0.03), palette.wood)),
  ]));
  const awake = uniform(0);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardNodeMaterial({ roughness: 0.9 }));
  const paper = uniform(face.edge.clone());
  // Where they stood, the paper is a little darker.
  const { x, y, w: dw, h: dh } = face.drawn;
  const q = uv().sub(vec2(x, y)).abs().div(vec2(dw / 2, dh / 2));
  const gone = smoothstep(1.06, 0.98, q.x.pow(3.4).add(q.y.pow(3.4)).pow(1 / 3.4));
  const shade = mix(paper, paper.mul(0.72), gone);
  const grey = shade.dot(vec3(0.3, 0.59, 0.11));
  back.material.colorNode = mix(mix(vec3(grey), shade, 0.35).mul(0.5), shade, awake);
  back.material.emissiveNode = shade.mul(awake).mul(0.2);
  back.position.set(0, up, 0.03);
  back.receiveShadow = true;
  const board = new THREE.Mesh(tint(soft(size + 0.04, size + 0.04, 0.03, 0, up, -0.01), palette.wood), new THREE.MeshStandardNodeMaterial({ color: palette.wood }));
  board.castShadow = true;
  group.add(back, board);
  group.position.set(place.picture.x, 0, place.picture.z);

  const lamps = [];
  const trail = new THREE.Group();
  const from = { x: place.machine.x - 0.5, z: place.machine.z + 0.52 };
  const to = { x: place.picture.x + 0.62, z: place.picture.z + 0.34 };
  for (let i = 0; i < 7; i += 1) { const k = i / 6; const l = lamp(0.085, from.x + (to.x - from.x) * k, 0.012, from.z + (to.z - from.z) * k); trail.add(l.mesh); lamps.push(l); }
  return {
    group, trail,
    /** The paper is always the colour of whoever was drawn on it. */
    paper: (hue) => paper.value.copy(hue),
    set({ wound }, awakeNow, rock = 0) { awake.value = awakeNow; group.rotation.x = rock; lamps.forEach((l, i) => l.on((wound - 0.45) * 14 - i)); },
  };
}
