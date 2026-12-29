// A person for the block world: a VRM 1.0 body driven by a pose (where it is and how it moves), a gaze point, a state
// and gestures, the same things a recording holds. Everything alive about it (steps, balance, blinks, glances,
// breathing) is made here, locally. The body can keep its own face or wear a gallery avatar as one.

import * as THREE from '../../vendor/three.webgpu.js';
import { GLTFLoader } from '../../vendor/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '../../vendor/three-vrm.module.min.js';
import { createGait } from '../../runtime/gait.js';
import { hipHeight, twoBone } from '../../runtime/ik.js';
import { HEAD, angleDelta, clamp, damp, hash, lerp, random, smoothstep, spring } from '../../runtime/math.js';
import { EXPRESSION } from '../../runtime/speech.js';
import { GRABS, LANDS, climbing } from './climb.js';
import { createPatch } from './face.js';
import { createOpening } from './opening.js';
import { createTop } from './tops.js';

export const SCALE = 1.28; // the files are made 1.2 m tall
const HALF_PI = Math.PI / 2;
const CALM = { glad: 0, sad: 0 };
const QUIET = { weights: {}, jaw: 0, nod: 0, brow: 0, tilt: 0, hand: 0 };
const V = THREE.Vector3;
const Q = THREE.Quaternion;

// ---------- loading ----------

// A model file can name outside images and buffers. Refuse every URL except the blob: ones made for images inside the
// file, and decode those through an <img>, which the site's policy allows; the loader's own way is a blocked fetch.
const manager = new THREE.LoadingManager();
manager.setURLModifier((url) => { if (!url.startsWith('blob:')) throw new Error('the model names a file outside itself'); return url; });
const loader = new GLTFLoader(manager);
loader.register((parser) => { parser.textureLoader = new THREE.TextureLoader(manager); return new VRMLoaderPlugin(parser); });

export async function loadModel(url) {
  const res = await fetch(url, { credentials: 'same-origin', mode: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer' });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const bytes = await res.arrayBuffer();
  const [a, b] = new Uint8Array(bytes, 0, 2);
  if (a !== 0x1f || b !== 0x8b) return bytes; // plain, or the host already unpacked it
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

/** The body's colours are cells of one small picture, so a new outfit is that picture with some cells changed. */
function dress(vrm, colours) {
  const seen = new Set();
  vrm.scene.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) seen.add(m); });
  const swap = Object.entries(colours).map(([a, b]) => [a, b].map((hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }));
  let map = null;
  for (const m of seen) {
    if (!map && m.map) {
      const { image } = m.map;
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < pixels.data.length; i += 4) for (const [from, to] of swap) {
        if (Math.abs(pixels.data[i] - from[0]) + Math.abs(pixels.data[i + 1] - from[1]) + Math.abs(pixels.data[i + 2] - from[2]) < 9) { pixels.data.set(to, i); break; }
      }
      ctx.putImageData(pixels, 0, 0);
      map = m.map.clone();
      map.image = canvas;
      map.needsUpdate = true;
    }
    m.map = map;
  }
}

/** The triangles of a head without the knobs at its sides, which belong to the body's own character: whole pieces that stick out. */
function withoutKnobs({ index, attributes: { position: p } }) {
  const up = new Map(); // corners in one place are one corner, and corners that share a triangle are one piece
  const key = (i) => [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(4)).join();
  const top = (k) => { let a = k; while (up.get(a) !== a) { up.set(a, up.get(up.get(a))); a = up.get(a); } return a; };
  const keys = Array.from({ length: p.count }, (_, i) => key(i));
  for (const k of keys) up.set(k, k);
  for (let i = 0; i < index.count; i += 3) for (const n of [1, 2]) up.set(top(keys[index.getX(i + n)]), top(keys[index.getX(i)]));
  const out = new Map();
  keys.forEach((k, i) => out.set(top(k), Math.max(out.get(top(k)) || 0, Math.abs(p.getX(i)))));
  const kept = [];
  for (let i = 0; i < index.count; i += 3) if (out.get(top(keys[index.getX(i)])) < 0.25) kept.push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  return kept;
}

// ---------- gestures ----------

// A hand that joins in while its owner talks: low, elbow bent, a little to the side.
const TALK = [-0.62, 0.34, 1.05];
// Seconds in → arm targets as [forward, side, elbow] radians from a hanging arm, and extras for the rest of the body.
const ease = (t, until, rise = 0.28, fall = 0.4) => smoothstep(0, rise, t) * (1 - smoothstep(until - fall, until, t));
const GESTURES = {
  wave: (t, d) => ({ k: ease(t, d), right: [-0.35, 2.3, 0.5 + Math.sin(t * 13) * 0.42], tilt: 0.09, happy: 0.7 }),
  point: (t, d) => ({ k: ease(t, d), right: [-1.45, 0.16, 0.08], tilt: 0.03 }),
  shrug: (t, d) => ({ k: ease(t, d, 0.22, 0.45), right: [-0.35, 0.6, 1.4], left: [-0.35, 0.6, 1.4], lift: 0.035, tilt: 0.12, surprised: 0.35 }),
  cheer: (t, d) => ({ k: ease(t, d), right: [0, 1.95, 0.25 + Math.sin(t * 9) * 0.2], left: [0, 1.95, 0.25 - Math.sin(t * 9) * 0.2], lift: 0.02, bounce: Math.abs(Math.sin(t * 9)) * 0.03, happy: 1 }),
  nod: (t, d) => ({ k: ease(t, d, 0.12, 0.25), nod: Math.sin(t * 13) * 0.17, happy: 0.35 }),
};

// ---------- the body ----------

/**
 * `model` is a VRM file's bytes; `colours` maps its colours to others; `face` is a gallery face and `slot` its place on
 * the head; `picture` is the frame { x, z, up, size } this one may start in.
 */
export async function createFigure(id, model, { colours = {}, face = null, slot = null, picture = null } = {}) {
  const { userData: { vrm } } = await loader.parseAsync(model.slice(0), '');
  if (!vrm) throw new Error('not a VRM file');
  VRMUtils.removeUnnecessaryVertices(vrm.scene);
  dress(vrm, colours);
  const group = new THREE.Group(); // everything that belongs to this one; the body moves inside it
  // Whoever is still partly in a picture is seen through its frame, and nowhere else.
  const opening = picture && face ? createOpening(picture) : null;
  group.name = id;
  const person = new THREE.Group();
  person.add(vrm.scene);
  group.add(person);
  vrm.scene.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.name !== 'Face'; // the face is drawn flat on the head, inside its shadow already
    o.receiveShadow = !/^(Head|Face)/.test(o.name + (o.parent?.name || '')); // a crest's shadow across the eyes hides what they do
    o.frustumCulled = false; // a skinned mesh's bounds do not follow its bones
    for (const m of [].concat(o.material)) { m.envMapIntensity = 0.9; opening?.through(m); }
  });

  const bone = (name) => vrm.humanoid.getNormalizedBoneNode(name);
  const at = (name) => bone(name).getWorldPosition(new V());
  group.updateMatrixWorld(true);
  const rest = {};
  for (const n of ['hips', 'neck', 'head', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes']) rest[n] = at(n);
  person.scale.setScalar(SCALE);
  const leg = { upper: rest.leftUpperLeg.y - rest.leftLowerLeg.y, lower: rest.leftLowerLeg.y - rest.leftFoot.y };
  leg.length = leg.upper + leg.lower;
  const drop = rest.hips.y - rest.leftUpperLeg.y; // from the hip bone down to the leg joints
  const ball = rest.leftToes.y; // the foot rolls about the toe joint, which sits a little above the ground
  const ankle = rest.leftFoot.y - ball;
  const wide = rest.leftUpperLeg.x;
  const long = leg.length * SCALE;

  let front = null; // the drawn face on the head
  let flat = null; // the whole drawing, while it is a picture
  let top = null; // what it wears, made solid
  const drawnEyes = []; // the body's own face, when it keeps it
  if (face) {
    const heads = [];
    vrm.scene.traverse((o) => { if (o.name === 'Face' || o.parent?.name === 'Face') o.visible = false; else if (o.isMesh && (o.name.startsWith('Head') || o.parent?.name.startsWith('Head'))) heads.push(o); });
    const positions = []; // of the head alone, around its bone
    const indices = [];
    for (const { geometry: g } of heads) {
      const p = g.attributes.position;
      const first = positions.length / 3;
      for (let i = 0; i < p.count; i += 1) positions.push(p.getX(i) - rest.head.x, p.getY(i) - rest.head.y, p.getZ(i) - rest.head.z);
      const kept = withoutKnobs(g);
      g.setIndex(kept);
      for (const i of kept) indices.push(first + i);
    }
    front = createPatch(face.worn || face, slot, { positions, indices });
    group.add(front.mesh);
    opening?.through(front.mesh.material, 0.06);
    top = createTop(face.style, face.worn?.skin || face.skin || face.edge);
    if (top) { top.matrixAutoUpdate = false; group.add(top); opening?.through(top.material); }
    if (picture) { flat = createPatch(face); group.add(flat.mesh); opening.keep(flat.mesh.material); }
  } else {
    vrm.scene.traverse((o) => { if (o.isMesh && (o.name === 'Face' || o.parent?.name === 'Face')) for (const m of [].concat(o.material)) { m.transparent = true; drawnEyes.push(m); } });
  }
  const reach = Object.fromEntries(['left', 'right'].map((side) => { const [a, b, c] = ['UpperArm', 'LowerArm', 'Hand'].map((n) => at(`${side}${n}`)); return [side, { upper: a.distanceTo(b), lower: (b.distanceTo(c) + 0.045) * SCALE }]; })); // to the middle of the hand

  const rand = random(hash(id));
  const gait = createGait({
    hipWidth: wide * SCALE, legLength: long, footLift: long * 0.17, toe: (rest.leftToes.z - rest.leftFoot.z) * SCALE,
    swing: 0.17 + long * 0.26, support: 0.06, restError: 0.03 + long * 0.04, roll: 0.55,
  });
  const own = { breath: 0.8 + rand() * 0.35, phase: rand() * 10, sway: 0.7 + rand() * 0.6, swing: 0.85 + rand() * 0.35, gaze: 0.7 + rand() * 0.6 };
  const life = {
    time: 0, lean: { v: 0, d: 0 }, bank: { v: 0, d: 0 }, hip: { v: rest.hips.y, d: 0 }, shift: { v: 0, d: 0 },
    headYaw: { v: 0, d: 0 }, headPitch: { v: 0, d: 0 }, eyeX: 0, eyeY: 0,
    blinkAt: 1 + rand() * 4, blink: -1, dartAt: 0.5, dartX: 0, dartY: 0, away: 0, awayAt: 3 + rand() * 4, awayX: 0,
    ax: 0, az: 0, vx: 0, vz: 0, gesture: null, happy: 0, surprised: 0, grip: 0, side: 'left', hand: rand() < 0.5 ? 'left' : 'right', jaw: 0, fresh: true, facing: 1, whole: 1, sad: 0, rock: 0, eye: new V(0, 1.2, 10),
  };
  const swing = { left: { s: 1, v: 0, d: 0 }, right: { s: -1, v: 0, d: 0 } };
  const eyeHeight = (rest.head.y + (vrm.lookAt?.offsetFromHeadBone.y ?? 0.26)) * SCALE;
  const feel = vrm.expressionManager;
  const show = (name, value) => { if (feel.getExpression(name)) feel.setValue(name, value); };

  const axis = { x: new V(1, 0, 0), y: new V(0, 1, 0), z: new V(0, 0, 1) };
  const m4 = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const turn = (x, y, z, order = 'XYZ') => new Q().setFromEuler(euler.set(x, y, z, order));
  /** The turn that points a hanging bone from `a` to `b` with its front kept toward `forward`. */
  const along = (a, b, forward) => {
    const up = new V().subVectors(a, b).normalize();
    const right = new V().crossVectors(up, forward).normalize();
    return new Q().setFromRotationMatrix(m4.makeBasis(right, up, new V().crossVectors(right, up)));
  };

  /** Bends an arm so that its hand is at `point`, as far as `k` says. */
  function hold(side, point, k, facing) {
    const upper = bone(`${side}UpperArm`);
    const lower = bone(`${side}LowerArm`);
    group.updateMatrixWorld(true);
    const free = [upper.quaternion.clone(), lower.quaternion.clone()];
    const from = upper.getWorldPosition(new V());
    const outward = side === 'left' ? 1 : -1;
    const solved = twoBone(from, point, reach[side].upper * SCALE, reach[side].lower, new V(outward * Math.cos(facing) * 0.5 - Math.sin(facing) * 0.6, -0.8, -outward * Math.sin(facing) * 0.5 - Math.cos(facing) * 0.6));
    const aim = (b, a, to) => { // turns bone b, which starts at a, to run toward `to`
      const whole = b.getWorldQuaternion(new Q());
      const way = new V(outward, 0, 0).applyQuaternion(whole);
      const next = new Q().setFromUnitVectors(way, new V().subVectors(to, a).normalize()).multiply(whole);
      b.quaternion.copy(b.parent.getWorldQuaternion(new Q()).invert().multiply(next));
      b.updateMatrixWorld(true);
    };
    const elbow = new V().copy(solved.joint);
    aim(upper, from, elbow);
    aim(lower, elbow, new V().copy(solved.end));
    upper.quaternion.copy(free[0].slerp(upper.quaternion, k));
    lower.quaternion.copy(free[1].slerp(lower.quaternion, k));
  }

  /**
   * pose: { x, z, yaw, vx, vz, yawRate }; gaze: a world point or null; dt in seconds.
   * now: what else is going on, all worked out from the performance: { state, talk: planSpeech().at(), startle: 0..1,
   * nod: 0..1, shape: the drawn mouth, feel: { glad, sad }, grip: a point to hold or null, form: 0 a picture .. 1 standing, awake: 0..1 }.
   * Returns the feet that touched down this frame, for sound.
   */
  function update(pose, gaze, dt, now = {}) {
    const landed = [];
    const feelings = now.feel || CALM;
    const talk = now.talk || QUIET;
    const startle = now.startle || 0;
    const form = now.form ?? 1;
    const climb = form > 0 && form < 1 && picture ? climbing(form) : null;
    life.time += dt;
    const t = life.time + own.phase;
    const speed = Math.hypot(pose.vx, pose.vz);
    const walking = smoothstep(0.06, 0.4, speed);
    person.position.set(pose.x, 0, pose.z);
    person.rotation.y = pose.yaw;
    if (climb) { // the feet go where the way out takes them, and the planner carries on from there
      for (const [side, s] of [['left', 1], ['right', -1]]) {
        const way = climb.feet[side];
        const x = pose.x + s * (wide * SCALE + way.out);
        const was = gait.feet[side];
        if (way.down && life.form < LANDS[side]) landed.push({ side, x, z: picture.z + way.z, heavy: true });
        Object.assign(was, { x, z: picture.z + way.z, y: way.y, yaw: pose.yaw + s * 0.1, pitch: 0, planted: true, plantedFor: 1 });
      }
      if (form >= GRABS && life.form < GRABS) landed.push({ side: 'hands', x: pose.x, z: picture.z, knock: true });
    } else gait.update(pose, dt);
    life.form = form;
    const sin = Math.sin(pose.yaw);
    const cos = Math.cos(pose.yaw);
    const local = (p) => { const dx = p.x - pose.x; const dz = p.z - pose.z; return new V(dx * cos - dz * sin, p.y, dx * sin + dz * cos).divideScalar(SCALE); };

    // Acceleration tips the body: into a start, back from a stop, and into a turn.
    const k = damp(8, dt);
    life.ax += ((pose.vx - life.vx) / dt - life.ax) * k;
    life.az += ((pose.vz - life.vz) / dt - life.az) * k;
    life.vx = pose.vx;
    life.vz = pose.vz;
    spring(life.lean, clamp((now.talk && now.state === 'speaking' ? 0.035 : 0) + speed * 0.07 + (life.ax * sin + life.az * cos) * 0.05, -0.12, 0.17), 9, dt);
    spring(life.bank, clamp(-(pose.yawRate || 0) * speed * 0.05, -0.1, 0.1), 8, dt);

    let act = null;
    if (life.gesture) {
      const since = life.time - life.gesture.at;
      if (since > life.gesture.for) life.gesture = null;
      else act = GESTURES[life.gesture.name]?.(since, life.gesture.for);
      if (act && life.gesture?.hand === 'left' && !act.left) { act.left = act.right; act.right = null; }
    }
    const strength = act?.k || 0;
    const chat = Math.min(talk.hand * (1 - strength), 1); // the hand that talks along

    // Legs: the feet are where the planner says; the hips come down as far as the legs need.
    const ankles = { left: local(gait.ankle('left', ankle * SCALE)), right: local(gait.ankle('right', ankle * SCALE)) };
    ankles.left.y += ball;
    ankles.right.y += ball;
    const swinging = gait.feet.left.planted ? (gait.feet.right.planted ? 0 : 1) : -1; // the weight is on the foot that is down
    spring(life.shift, lerp(Math.sin(t * 0.33 * own.sway) * 0.012, swinging * 0.022, walking), 9, dt);
    const roll = clamp(life.shift.v * -1.6, -0.06, 0.06) + swinging * 0.03 * walking;
    const twist = clamp((ankles.left.z - ankles.right.z) * -0.5, -0.2, 0.2);
    const bend = climb?.bow || 0;
    const deep = climb ? (picture.z + climb.z - pose.z) / SCALE : 0;
    const hipsTurn = turn(bend * 0.4, twist * 0.6, roll);
    const joints = {};
    for (const [side, s] of [['left', 1], ['right', -1]]) joints[side] = new V(wide * s, -drop, 0).applyQuaternion(hipsTurn).add(new V(life.shift.v, 0, deep));
    // The highest the hip bone can be with both ankles in reach.
    let limit = climb ? Infinity : rest.hips.y;
    for (const side of ['left', 'right']) if (!climb || climb.feet[side].down) limit = Math.min(limit, hipHeight(9, { left: joints[side], right: joints[side] }, { left: ankles[side], right: ankles[side] }, leg.length * 0.998) - joints[side].y);
    if (climb) Object.assign(life.hip, { v: Math.min(climb.y / SCALE, limit), d: 0 });
    else spring(life.hip, limit - 0.0015, 24, dt);
    const y = Math.min(life.hip.v, limit) - (act?.bounce || 0) * strength;
    bone('hips').position.set(life.shift.v, y, deep);
    bone('hips').quaternion.copy(hipsTurn);
    const back = hipsTurn.clone().invert();
    for (const [side, s] of [['left', 1], ['right', -1]]) {
      const from = joints[side].clone().add(new V(0, y, 0));
      const forward = new V(s * 0.1, 0, 1);
      const solved = twoBone(from, ankles[side], leg.upper, leg.lower, forward);
      const upper = along(from, solved.joint, forward);
      const lower = along(new V().copy(solved.joint), solved.end, forward);
      const foot = turn(gait.feet[side].pitch, angleDelta(pose.yaw, gait.feet[side].yaw), 0, 'YXZ');
      bone(`${side}UpperLeg`).quaternion.copy(back).multiply(upper);
      bone(`${side}LowerLeg`).quaternion.copy(upper.invert()).multiply(lower);
      bone(`${side}Foot`).quaternion.copy(lower.invert()).multiply(foot);
      bone(`${side}Toes`)?.quaternion.copy(turn(gait.feet[side].planted ? -Math.max(gait.feet[side].pitch, 0) : 0, 0, 0)); // the toes stay flat as the heel lifts
    }

    // Spine: lean, breathe, and counter the hips.
    const breath = Math.sin(t * 1.7 * own.breath);
    bone('spine').quaternion.copy(turn(life.lean.v * 0.6 + bend * 0.35 - startle * 0.09, -twist * 0.8, life.bank.v - roll * 0.9));
    bone('chest').quaternion.copy(turn(life.lean.v * 0.4 + bend * 0.25 + breath * 0.012, -twist * 0.6, 0));

    // Eyes go first, the head follows, and the body turns last (the world host turns it).
    let yaw = 0;
    let pitch = 0;
    if (gaze) {
      const dx = gaze.x - pose.x;
      const dz = gaze.z - pose.z;
      yaw = angleDelta(pose.yaw, Math.atan2(dx, dz));
      pitch = Math.atan2(eyeHeight - (gaze.y ?? eyeHeight), Math.max(Math.hypot(dx, dz), 0.3));
      if (Math.abs(yaw) > HEAD.behind) yaw = 0; // behind: no owl necks
    }
    if (now.state === 'listening') { life.away = 0; life.awayAt = Math.max(life.awayAt, life.time + 0.8); } // whoever is told something looks at who tells it
    if (life.time > life.awayAt) { // otherwise people glance away now and then
      life.away = 0.5 + rand() * 0.9;
      life.awayX = (rand() < 0.5 ? -1 : 1) * (0.3 + rand() * 0.35);
      life.awayAt = life.time + life.away + 2.5 + rand() * 5 * own.gaze;
    }
    if (life.away > 0) { life.away -= dt; yaw += life.awayX; pitch += 0.08; }
    const free = form < 1 ? smoothstep(0.55, 0.9, form) : 1; // coming through the paper, the head points straight ahead
    if (startle > 0.05) yaw -= life.away > 0 ? life.awayX : 0; // nobody is absent-minded about being cut off
    if (life.fresh) { life.headYaw.v = clamp(yaw, -HEAD.most, HEAD.most) * HEAD.share * free; life.headPitch.v = clamp(pitch, -0.4, 0.45); } // after a jump they already look there
    spring(life.headYaw, clamp(yaw, -HEAD.most, HEAD.most) * HEAD.share * free, startle > 0.05 ? 17 : 7.5, dt);
    spring(life.headPitch, clamp(pitch, -0.4, 0.45), 7, dt);
    if (life.time > life.dartAt) { life.dartX = (rand() - 0.5) * 0.09; life.dartY = (rand() - 0.5) * 0.06; life.dartAt = life.time + 0.25 + rand() * 1.5; }
    const quick = damp(26, dt);
    life.eyeX += (clamp(yaw - life.headYaw.v + life.dartX, -0.6, 0.6) - life.eyeX) * quick;
    life.eyeY += (clamp(life.headPitch.v - pitch + life.dartY, -0.4, 0.4) - life.eyeY) * quick;
    const think = now.state === 'thinking' ? 1 : 0;
    const tilt = (act?.tilt || 0) * strength + Math.sin(t * 0.41) * 0.022 + think * 0.1 + talk.tilt;
    bone('neck').quaternion.copy(turn(0, life.headYaw.v * 0.35, 0));
    bone('head').quaternion.copy(turn(life.headPitch.v - life.lean.v * 0.75 - bend * 0.92 + (act?.nod || 0) * strength - think * 0.12 + talk.nod + (now.nod || 0) * 0.13 - startle * 0.1 - talk.jaw * 0.03, life.headYaw.v * 0.65 + twist * 0.6, tilt - life.bank.v * 0.6));

    // Blinks: uneven, 2 to 6 seconds apart. Wide eyes do not blink, and nor do eyes about to go wide.
    const awe = now.awe || 0;
    if (life.time > life.blinkAt && !(now.soon > 0)) { life.blink = 0; life.blinkAt = life.time + 2 + rand() * 4; }
    if (startle > 0.05 || awe > 0.05) life.blink = -1;
    if (life.blink >= 0) { life.blink += dt; if (life.blink > 0.2) life.blink = -1; }
    const lid = life.blink < 0 ? 0 : life.blink < 0.07 ? life.blink / 0.07 : 1 - smoothstep(0.09, 0.2, life.blink);
    life.happy += (Math.max((act?.happy || 0) * strength, feelings.glad) * (1 - awe) - life.happy) * damp(awe > 0.05 ? 24 : 9, dt);
    life.sad += (feelings.sad * (1 - startle) - life.sad) * damp(7, dt);
    life.surprised += (Math.max((act?.surprised || 0) * strength, startle * 0.9, awe * 0.8, talk.brow * 0.35) - life.surprised) * damp(startle > 0.05 || awe > 0.05 ? 24 : 9, dt);
    if (front) {
      for (const p of [front, flat]) {
        if (!p) continue;
        p.uniforms.gaze.value.set(life.eyeX * 0.075, life.eyeY * 0.06);
        p.uniforms.lid.value = Math.max(lid, 1 - (now.awake ?? 1));
        p.mouth(now.shape || p.shapes[0]);
      }
      if (flat) flat.uniforms.awake.value = now.awake ?? 1;
    } else {
      show('blink', Math.min(lid * 1.2, 1)); // shut for a few frames, not one
      show('happy', life.happy * (1 - talk.jaw * 0.5) * (1 - lid)); // both at once leave the eyes a little open
      show('surprised', life.surprised);
      show('sad', life.sad * (1 - life.surprised));
      for (const [v, name] of Object.entries(EXPRESSION)) if (v !== 'sil') show(name, Math.max(talk.weights[v] || 0, v === 'oh' ? awe * 0.5 * (1 - Math.min(talk.jaw * 3, 1)) : 0)); // a small round mouth when taken aback
      const look = 1.7; // the drawn eyes move less than real ones, so they are asked for a little more
      show('lookLeft', clamp(life.eyeX * look, 0, 1));
      show('lookRight', clamp(-life.eyeX * look, 0, 1));
      show('lookUp', clamp(life.eyeY * look, 0, 1));
      show('lookDown', clamp(-life.eyeY * look, 0, 1));
    }

    // Arms swing with the opposite leg; a gesture takes over and gives back.
    for (const side of ['left', 'right']) {
      const arm = swing[side];
      const other = side === 'left' ? ankles.right : ankles.left;
      const speaking = side === life.hand && !(now.grip && side === life.side) ? chat : 0;
      spring(arm, clamp((-other.z / leg.length) * 0.95, -0.7, 0.7) * walking * own.swing, 14, dt);
      const want = [arm.v + Math.sin(t * 0.9 * own.breath + arm.s) * 0.02, 0.3 + breath * 0.012 + (climb?.spread || 0) * 0.75, 0.18 + walking * 0.3 + Math.max(-arm.v, 0) * 0.5];
      const g = act?.[side];
      for (let i = 0; i < 3; i += 1) want[i] = lerp(want[i], TALK[i], speaking);
      for (let i = 0; i < 3; i += 1) want[i] = lerp(want[i], g ? g[i] : 0, g ? strength : 0);
      const raised = g && g[1] > 1.2 ? strength : 0; // a raised arm bends sideways, a hanging one forward
      const down = new Q().setFromAxisAngle(axis.z, -HALF_PI * arm.s); // the file's arms point sideways; this hangs them
      const hang = turn(want[0], 0, want[1] * arm.s, 'ZXY');
      const bend = turn(-want[2] * lerp(1, 0.25, raised), 0, (want[2] - 0.2) * arm.s * raised);
      bone(`${side}UpperArm`).quaternion.copy(hang).multiply(down);
      bone(`${side}LowerArm`).quaternion.copy(down.clone().invert()).multiply(bend).multiply(down);
      bone(`${side}Shoulder`)?.quaternion.copy(turn(0, 0, (act?.lift || 0) * strength * 5 * arm.s));
    }

    // A hand goes to what it holds and stays on it, however the body sways; and a hand that points, points at the thing.
    if (now.grip) { life.held = now.grip; life.side = now.grip.side; }
    if (life.fresh) life.grip = now.grip ? 1 : 0; // and already hold on
    life.fresh = false;
    life.grip += ((now.grip ? 1 : 0) - life.grip) * damp(now.grip ? 7 : 6, dt);
    if (life.held && life.grip > 0.01) hold(life.side, life.held, life.grip, pose.yaw);
    if (climb?.hold > 0.01) for (const [side, s] of [['left', 1], ['right', -1]]) hold(side, { x: pose.x + s * 0.3, y: picture.up - picture.size / 2 + 0.005 + climb.over * 0.2, z: picture.z + 0.09 - climb.over * 0.22 }, climb.hold, pose.yaw);
    if (life.gesture?.to && act && strength > 0.01) {
      const side = life.gesture.hand === 'left' ? 'left' : 'right';
      const from = bone(`${side}UpperArm`).getWorldPosition(new V());
      const way = new V().subVectors(life.gesture.to, from);
      hold(side, from.addScaledVector(way.normalize(), (reach[side].upper * SCALE + reach[side].lower) * 0.96), strength, pose.yaw);
    }
    vrm.update(dt);
    if (front) wear(form, climb);
    return landed.length ? landed : gait.landings;
  }

  const seat = new THREE.Matrix4();
  const raw = (name) => vrm.humanoid.getRawBoneNode(name);
  /** Puts the drawn face and what it wears on the head, and the drawing in its frame. k: 0 a picture, 1 standing. */
  function wear(k, climb) {
    vrm.scene.visible = k > 0;
    front.mesh.visible = k > 0;
    if (top) top.visible = k > 0;
    if (flat) {
      const left = k > 0 ? climb?.flat ?? 0 : 1;
      flat.mesh.visible = left > 0.01;
      flat.uniforms.fade.value = left * life.whole;
      flat.uniforms.tile.value = picture.tile || 0;
      flat.uniforms.loose.value = climb?.loose ?? 0;
      flat.mesh.matrix.makeScale(picture.size, picture.size, 1).setPosition(picture.x, picture.up, picture.z + 0.035);
      opening.set(Boolean(climb), life.rock, !flat.mesh.visible);
    }
    if (!k) return;
    person.updateMatrixWorld(true);
    const { matrixWorld } = raw('head');
    front.mesh.matrix.copy(seat.makeTranslation(slot.centre[0], slot.centre[1], slot.centre[2] + 0.003).premultiply(matrixWorld));
    top?.matrix.copy(matrixWorld);
    if (climb && flat.mesh.visible) settle(climb.settle);
  }

  /** The drawing goes to where its head is in the round, seen from here, and to the same size: k 0 to 1. */
  function settle(k) {
    const to = new V(0, 0, 0).applyMatrix4(front.mesh.matrix);
    const z = opening.front + 0.004;
    const near = (z - life.eye.z) / (to.z - life.eye.z);
    const size = lerp(picture.size, (SCALE / front.per) * near, k);
    const seen = to.sub(life.eye).multiplyScalar(near).add(life.eye);
    const { x: fx, y: fy } = flat.centre; // the middle of the drawn face, in parts of the drawing
    const from = { x: picture.x + (fx - 0.5) * picture.size, y: picture.up + (fy - 0.5) * picture.size };
    flat.mesh.matrix.makeScale(size, size, 1).setPosition(lerp(from.x, seen.x, k) - (fx - 0.5) * size, lerp(from.y, seen.y, k) - (fy - 0.5) * size, z);
  }

  const world = new V();
  return {
    id, group, gait, update, vrm, eyeHeight, picture,
    dispose() { group.removeFromParent(); front?.dispose(); flat?.dispose(); group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.skeleton?.dispose(); for (const m of [].concat(o.material)) { m.map?.dispose(); m.dispose(); } } }); },
    reset(pose) {
      gait.reset(pose);
      Object.assign(life, { vx: pose.vx, vz: pose.vz, ax: 0, az: 0, gesture: null, held: null, fresh: true });
      for (const s of [life.headYaw, life.headPitch, life.lean, life.bank, life.shift]) { s.v = 0; s.d = 0; }
    },
    /** `to` is the point it is about, for a hand that points at something. */
    gesture: (name, seconds, hand, since = 0, when = 0, to = null) => { life.gesture = { name, at: life.time - since, for: seconds, hand, to }; },
    /** Shows every part, also those still inside the picture, so that they can be built before anybody looks. */
    unpack() { for (const o of [vrm.scene, front?.mesh, top, flat?.mesh]) if (o) o.visible = true; },
    /**
     * Tells the body where the camera is. A face is drawn on the front of the head, so from the side its eyes would be
     * squashed on the edge: there it fades, and the head is a plain block.
     */
    seenFrom(camera) {
      life.eye.copy(camera);
      opening?.from(camera);
      const e = raw('head').matrixWorld.elements;
      const way = world.set(camera.x - e[12], 0, camera.z - e[14]).normalize();
      const size = Math.hypot(e[8], e[10]) || 1;
      life.facing = smoothstep(Math.cos(1.34), Math.cos(1.1), (way.x * e[8] + way.z * e[10]) / size);
      if (front) front.uniforms.fade.value = life.facing * life.whole;
      for (const m of drawnEyes) m.opacity = life.facing * life.whole;
    },
    /** How far the frame they climb out of leans, in radians. */
    leaning(rock) { life.rock = rock; },
    set: face?.set || null, // which drawn mouths this face has, if it is a drawing
    /** 1 is solid, 0 gone. A fine grain rather than glass, so the body never shows its own insides. */
    fade(value) {
      life.whole = value;
      if (front) front.uniforms.fade.value = life.facing * value;
      group.visible = value > 0.01;
      group.traverse((o) => {
        if (!o.isMesh || o === front?.mesh || o === flat?.mesh) return;
        for (const m of [].concat(o.material)) { if (drawnEyes.includes(m)) { m.opacity = life.facing * value; continue; } if (!m.alphaHash && value < 1) { m.alphaHash = true; m.needsUpdate = true; } m.opacity = value; }
      });
    },
    eyes: () => vrm.humanoid.getRawBoneNode('head').getWorldPosition(world).add({ x: 0, y: 0.25 * SCALE, z: 0 }),
    /** Where a drawn foot really is, for checks. */
    footAt: (side) => vrm.humanoid.getRawBoneNode(`${side}Toes`).getWorldPosition(new V()),
  };
}
