// A realistic person for the street, driven by the same pose, gaze and gestures as the block people
// (stages/block/figure.js), so one performance file plays with either. A recorded walk carries them; body.js stands,
// listens and gestures; this file keeps planted feet where they landed, turns the head and eyes, and plays the face.
// The characters and clips come from the Microsoft Rocketbox library, MIT licence; see LICENSE.md beside them.

import * as THREE from '../../vendor/three.webgpu.js';
import { materialOpacity, uv } from '../../vendor/three.tsl.js';
import { GLTFLoader } from '../../vendor/GLTFLoader.js';
import { twoBone } from '../../runtime/ik.js';
import { angleDelta, clamp, damp, smoothstep, spring } from '../../runtime/math.js';
import { createBody, GESTURES, reactions } from './body.js';
import { performance as facePerformance } from './perform.js';
import { CAST, upgrade } from './skin.js';

const V = THREE.Vector3;
const Q = THREE.Quaternion;
const UP = new V(0, 1, 0);
const SIDES = ['left', 'right'];
const LEG = { left: ['Bip01_L_Thigh', 'Bip01_L_Calf', 'Bip01_L_Foot', 'Bip01_L_Toe0'], right: ['Bip01_R_Thigh', 'Bip01_R_Calf', 'Bip01_R_Foot', 'Bip01_R_Toe0'] };
const FACE = /Eye|Jaw|Mouth|Lip|Tongue|Brow|Cheek|Nose/i; // the clips move these a little; the face plays itself
const PHASES = 60;
const SHARE = 0.84; // of a sideways look is done by the head; the eyes do the rest
const OPEN = { listening: 0.87, talking: 0.6 }; // how far from the camera a head turns at most, radians: both eyes stay in view

// ---------- loading ----------

// Same rules as the block bodies: a file may not name anything outside itself, and pictures decode through an <img>.
const manager = new THREE.LoadingManager();
manager.setURLModifier((url) => { if (!url.startsWith('blob:')) throw new Error('the model names a file outside itself'); return url; });
const loader = new GLTFLoader(manager);
loader.register((parser) => { parser.textureLoader = new THREE.TextureLoader(manager); return { name: 'pictures-through-img' }; });

async function open(url) {
  const res = await fetch(url, { credentials: 'same-origin', mode: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer' });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const bytes = await res.arrayBuffer();
  const [a, b] = new Uint8Array(bytes, 0, 2);
  const plain = a === 0x1f && b === 0x8b ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : bytes;
  return loader.parseAsync(plain, '');
}
const clipFiles = new Map();
/** The clips without their forward travel, which the world decides; `stride` is how far one cycle goes. */
function clipsOf(kind, base) {
  if (!clipFiles.has(kind)) clipFiles.set(kind, open(`${base}clips-${kind}.glb.gz`).then(({ animations }) => new Map(animations.map((clip) => {
    clip.tracks = clip.tracks.filter((t) => !FACE.test(t.name));
    let stride = 0;
    const move = clip.tracks.find((t) => t.name === 'Bip01_Pelvis.position');
    if (move && /^(walk|stroll)$/.test(clip.name)) {
      const { times, values } = move;
      const n = times.length - 1;
      const way = [0, 1, 2].map((i) => values[n * 3 + i] - values[i]);
      stride = Math.hypot(...way);
      for (let k = 0; k <= n; k += 1) for (let i = 0; i < 3; i += 1) values[k * 3 + i] -= way[i] * (times[k] / times[n]);
    }
    return [clip.name, { clip, stride }];
  }))));
  return clipFiles.get(kind);
}

// ---------- the face, worked out for the whole recording at once ----------

const VISEME = { ih: 'I', oh: 'O', ou: 'U' };
/** What the words feel like. Small on purpose: a street conversation, not a stage. */
function feelings(text, from, to) {
  const list = [];
  let at = from;
  for (const part of text.match(/[^.?!]+[.?!]*/g) || [text]) {
    const next = at + ((to - from) * part.length) / text.length;
    const f = /sorry|miss|thank|hello|welcome/i.test(part) ? 'warm' : /\?/.test(part) ? 'open' : /!/.test(part) ? 'open' : /hang on|wait|think/i.test(part) ? 'think' : 'wry';
    list.push({ f, from: at - 0.1, to: next, k: { open: 0.75, wry: 0.34, warm: 0.6, think: 0.45 }[f] });
    at = next;
  }
  return list;
}

/** One continuous face for one agent, so that any moment can be drawn without the ones before it. */
function planFace(show, id, { seed, rest }, calm, reacting) {
  const seconds = show.duration + 12;
  const visemes = [];
  const words = [];
  const cues = [...reacting];
  const spans = [];
  const loud = new Float32Array(Math.ceil(seconds * 100) + 2);
  for (const u of show.voice.utterances.values()) {
    const start = u.start / 1000;
    const end = u.end ? u.end.at / 1000 : start + (u.cues.at(-1)?.t ?? 0) / 1000 + 0.3;
    if (u.agent !== id) continue;
    spans.push([start, end]);
    cues.push(...feelings(u.text || '', start, end));
    u.cues.forEach((c, i) => {
      if (c.viseme === 'sil') return;
      const next = u.cues.slice(i + 1).find((n) => n.t > c.t)?.t ?? c.t + 100;
      const t = start + c.t / 1000;
      const d = Math.min(c.d ?? next - c.t, next - c.t) / 1000;
      if (t > end) return;
      const called = u.words?.some((w) => /!/.test(w.word) && c.t >= w.t && c.t < w.t + (w.d ?? 300));
      visemes.push({ v: VISEME[c.viseme] ?? c.viseme, t, d, more: called ? 1.9 : 1 });
      for (let k = Math.floor(t * 100); k <= (t + d) * 100 && k < loud.length; k += 1) loud[k] = Math.max(loud[k], c.weight ?? 1);
    });
    (u.words || []).forEach((w, i) => { const t = start + w.t / 1000; if (t < end) words.push({ w: w.word, t, d: (w.d ?? Math.min(400, (u.words[i + 1]?.t ?? Infinity) - w.t)) / 1000 }); });
  }
  visemes.sort((a, b) => a.t - b.t);
  words.sort((a, b) => a.t - b.t);
  const face = facePerformance({ seconds, visemes, words, loud, cues }, seed, { calm, rest });
  /** 0 to 1: how loudly they talk with their body. It starts a little before the voice, as people do. */
  const talking = (t) => spans.reduce((k, [a, b]) => Math.max(k, smoothstep(a - 0.35, a + 0.25, t) * (1 - smoothstep(b - 0.1, b + 0.8, t))), 0);
  return { at: face.at, talking };
}

/** Taken aback, 0 to 1: brows up, eyes wide, no smile, and lips apart wherever the words leave them room. */
function aback(shapes, k, soon) {
  for (const n of ['AK_09_EyeBlinkLeft', 'AK_10_EyeBlinkRight']) shapes[n] = Math.min(shapes[n], 1 - 0.9 * soon) * (1 - k); // no blink on the way in
  if (!k) return;
  const said = Object.entries(shapes).reduce((sum, [n, v]) => sum + (n.startsWith('AA_VI_') ? v : 0), 0);
  const free = k * (1 - Math.min(said * 1.6, 1)) * (1 - Math.min((shapes.AA_VI_01_PP || 0) * 2, 1));
  const to = (n, v, by = k) => { shapes[n] = (shapes[n] || 0) + (v - (shapes[n] || 0)) * by; };
  for (const n of ['AK_44_MouthSmileLeft', 'AK_45_MouthSmileRight', 'AK_28_MouthDimpleLeft', 'AK_29_MouthDimpleRight', 'AK_07_CheekSquintLeft', 'AK_08_CheekSquintRight', 'AK_19_EyeSquintLeft', 'AK_20_EyeSquintRight', 'AK_01_BrowDownLeft', 'AK_02_BrowDownRight', 'AK_36_MouthPressLeft', 'AK_37_MouthPressRight']) to(n, 0);
  to('AK_03_BrowInnerUp', 0.8);
  to('AK_04_BrowOuterUpLeft', 0.85);
  to('AK_05_BrowOuterUpRight', 0.75);
  to('AK_21_EyeWideLeft', 0.7);
  to('AK_22_EyeWideRight', 0.65);
  to('AK_25_JawOpen', 0.34, free);
  to('AK_32_MouthFunnel', 0.5, free);
}

// ---------- the body, planned the same way ----------

/** What the hands do with a sentence, or nothing. */
function handsFor(part, first) {
  if (/hang on|wait|stop/i.test(part)) return 'cutin';
  if (/^\W*(nothing|no idea|who knows)/i.test(part) || (/\?/.test(part) && !first)) return 'shrug';
  if (/^\W*(and|yes|right|exactly|every)\b/i.test(part)) return 'agree';
  return part.split(' ').length > 3 ? 'explain' : null;
}

/** Gestures that go with this one's own words, and their turns at showing that they listen. seeds: of everybody there. */
function planBody(show, id, seeds) {
  const said = [...show.voice.utterances.values()].map((u) => ({ ...u, from: u.start / 1000, to: (u.end?.at ?? u.start + (u.cues.at(-1)?.t ?? 0)) / 1000 }));
  const asked = show.events.filter((e) => e.type === 'scene.gesture' && e.agent === id).map((e) => [e.at / 1000 - 1.4, e.at / 1000 + e.data.ms / 1000 + 0.4]);
  const events = [];
  for (const u of said) {
    if (u.agent !== id || !u.words?.length) continue;
    let n = 0;
    for (const part of (u.text || '').match(/[^.?!]+[.?!]*/g) || []) {
      const word = u.words[n];
      const name = handsFor(part, n === 0);
      n += part.trim().split(/\s+/).length;
      if (!word || !name) continue;
      const at = Math.max(u.from + word.t / 1000 - 0.35, u.from - 0.2);
      const till = u.from + (u.words[n]?.t ?? (u.to - u.from) * 1000) / 1000;
      const last = events.at(-1);
      if (u.end?.reason === 'interrupted' && at > u.to) continue;
      if ((last && at < last.at + 2) || asked.some(([a, b]) => at > a - 0.6 && at < b)) continue; // hands rest in between
      events.push({ name, at, hold: clamp(till - at - 0.9, 0.35, GESTURES[name].hold * 1.6) });
    }
  }
  const answered = (u) => show.events.some((x) => x.type === 'scene.gesture' && x.agent !== u.agent && x.at / 1000 > u.from && x.at / 1000 < u.to);
  const lines = said.map((u) => ({ who: u.agent, from: u.from, to: u.to, taken: answered(u) })).sort((a, b) => a.from - b.from);
  const { nods, cues } = reactions(lines, seeds)[id];
  const cuts = said.filter((u) => u.agent === id && u.end?.reason === 'interrupted').map((u) => u.to);
  return { events, nods, cues, cut: (t) => cuts.findLast((c) => c <= t && t - c < 1.2) ?? null };
}

// ---------- the person ----------

const SOLE = new THREE.PlaneGeometry(0.3, 0.52).rotateX(-Math.PI / 2);
const CONTACT = new THREE.MeshBasicNodeMaterial({ color: '#000000', transparent: true, depthWrite: false, fog: false });
CONTACT.opacityNode = uv().sub(0.5).mul(2).length().oneMinus().mul(1.7).clamp().mul(materialOpacity);

/** `name` is one of CAST; `show` the performance they are in; `company` who plays whom in it; `base` the folder the files are in. */
export async function createPerson(id, name, show, { base = 'people/', quality = 'high', company = { [id]: name } } = {}) {
  const cast = CAST[name];
  const [{ scene: root }, clips] = await Promise.all([open(`${base}${name}/${name}.glb.gz`), clipsOf(cast.clips, base)]);
  const group = new THREE.Group();
  group.name = id;
  group.add(root);
  root.scale.setScalar(cast.height);
  const sharp = Object.fromEntries(['color', 'normal', 'shine'].map((k) => [k, `${base}${name}/face-${k}.jpg`]));
  await upgrade(root, { ...cast.look, sharp }, { quality });
  const shaped = [];
  root.traverse((o) => { if (o.isMesh && o.morphTargetDictionary) shaped.push(o); });

  const bones = new Map();
  root.traverse((o) => { if (o.isBone || /^Bip01/.test(o.name)) bones.set(o.name, o); });
  const bone = (n) => bones.get(n);
  root.updateMatrixWorld(true);
  const bind = Object.fromEntries(['Bip01_Head', 'Bip01_LEye', 'Bip01_REye'].map((n) => [n, { bone: bone(n), local: bone(n).quaternion.clone(), inv: bone(n).getWorldQuaternion(new Q()).invert() }]));
  const body = createBody(root, cast); // before any clip moves a bone
  const moved = [...bones.values()].filter((b) => !FACE.test(b.name));
  const walked = moved.map((b) => [b.position.clone(), b.quaternion.clone()]); // the walk alone, as the clip left it
  const height = bone('Bip01_LEye').getWorldPosition(new V()).y;
  const rest = { toe: bone(LEG.left[3]).getWorldPosition(new V()).y, ankle: bone(LEG.left[2]).getWorldPosition(new V()).y }; // standing

  const mixer = new THREE.AnimationMixer(root);
  const walk = mixer.clipAction(clips.get(cast.walk.clip).clip);
  walk.play();
  const stride = clips.get(cast.walk.clip).stride * cast.height;
  const cycle = walk.getClip().duration / cast.walk.rate;
  const natural = stride / cycle; // their own walking speed

  const at = (n, v = new V()) => bone(n).getWorldPosition(v);

  /** When each foot is on the ground, over one walking cycle. */
  const planted = { left: [], right: [] };
  let lift = 0; // where in the cycle the left foot leaves the ground: a walk begins there
  {
    const toes = { left: [], right: [] };
    for (let i = 0; i < PHASES; i += 1) {
      walk.time = (i / PHASES) * walk.getClip().duration;
      mixer.update(0);
      root.updateMatrixWorld(true);
      for (const s of SIDES) { const p = at(LEG[s][3]); toes[s].push([p.x, p.y, p.z + (i / PHASES) * stride]); }
    }
    for (const s of SIDES) for (let i = 0; i < PHASES; i += 1) {
      const [a, b] = [toes[s][i], toes[s][(i + 1) % PHASES]];
      const wrap = i + 1 === PHASES ? stride : 0;
      const speed = Math.hypot(b[0] - a[0], b[2] + wrap - a[2]) / (cycle / PHASES);
      planted[s].push(speed < natural * 0.3 && a[1] < 0.035);
    }
    for (let i = 0; i < PHASES; i += 1) if (planted.left[i] && !planted.left[(i + 1) % PHASES]) lift = (i + 0.5) / PHASES;
  }

  const plans = {};
  const plannedBody = planBody(show, id, Object.fromEntries(Object.entries(company).map(([who, as]) => [who, CAST[as].seed])));
  const plan = (calm) => (plans[calm] ||= planFace(show, id, cast, calm, plannedBody.cues));
  let viewer = null; // where the camera is at a time, once there is one
  const life = {
    phase: lift, walking: 0, gait: 0, yaw: { v: 0, d: 0 }, pitch: { v: 0, d: 0 }, drop: 0, gesture: null, fresh: true, clock: 0,
    feet: Object.fromEntries(SIDES.map((s) => [s, { x: 0, z: 0, yaw: 0, down: true, px: 0, pz: 0, pyaw: 0, step: null }])),
  };
  const landings = [];
  const turnBone = (b, q) => { // turns a bone in the world's frame, about its own joint
    const parent = b.parent.getWorldQuaternion(new Q());
    b.quaternion.premultiply(parent.clone().invert().multiply(q).multiply(parent));
    b.updateMatrixWorld(true);
  };
  const swing = (n, child, to, k = 1) => { // points a bone's child at a place
    const from = at(n);
    const q = new Q().setFromUnitVectors(at(child).sub(from).normalize(), new V().copy(to).sub(from).normalize());
    turnBone(bone(n), k === 1 ? q : new Q().slerp(q, k));
  };
  const facing = (q) => { const f = new V(0, 0, 1).applyQuaternion(q); return Math.atan2(f.x, f.z); };
  const footYaw = (s) => { const [, , ankle, toe] = LEG[s]; const a = at(ankle); const b = at(toe); return Math.atan2(b.x - a.x, b.z - a.z); };

  // The dark line where a shoe meets the paving. The lamps' shadows are too soft to draw it, and without it people float.
  const contact = SIDES.map((s) => { const m = new THREE.Mesh(SOLE, CONTACT.clone()); m.name = `contact_${s}`; m.renderOrder = 1; group.add(m); return m; });
  function ground() {
    SIDES.forEach((s, i) => {
      const [toe, ankle] = [at(LEG[s][3]), at(LEG[s][2])];
      const m = contact[i];
      m.position.copy(group.worldToLocal(new V().lerpVectors(ankle, toe, 0.55).setY(0.004)));
      m.rotation.y = Math.atan2(toe.x - ankle.x, toe.z - ankle.z) - group.rotation.y;
      m.material.opacity = 0.92 * (1 - smoothstep(rest.toe + 0.005, rest.toe + 0.09, toe.y)) * (1 - 0.45 * smoothstep(rest.ankle + 0.02, rest.ankle + 0.12, ankle.y));
    });
  }

  /** Keeps planted feet still in the world. What the clip wants and where the foot stands differ by an offset. */
  function legs(dt, stepping) {
    const phase = Math.floor(life.phase * PHASES) % PHASES;
    const want = {};
    for (const s of SIDES) want[s] = { toe: at(LEG[s][3]), ankle: at(LEG[s][2]), yaw: footYaw(s) };
    for (const s of SIDES) {
      const f = life.feet[s];
      const other = life.feet[s === 'left' ? 'right' : 'left'];
      const w = want[s];
      if (life.fresh) { Object.assign(f, { x: 0, z: 0, yaw: 0, down: true, step: null, free: false, px: w.toe.x, pz: w.toe.z, pyaw: w.yaw }); continue; }
      f.lift = 0;
      // Somebody who turns right round as they set off leaves a foot behind, twisted: it is picked up and put down again.
      if (!stepping || !planted[s][phase]) f.free = false;
      else if (f.down && (Math.hypot(f.px - w.toe.x, f.pz - w.toe.z) > 0.3 || Math.abs(angleDelta(w.yaw, f.pyaw)) > 0.9)) f.free = true;
      else if (f.free && Math.hypot(f.x, f.z) < 0.05 && Math.abs(f.yaw) < 0.2) f.free = false;
      const down = stepping ? planted[s][phase] && !f.free : !f.step;
      if (stepping) f.step = null;
      if (down) {
        if (!f.down) { // it lands here, and stays
          Object.assign(f, { px: w.toe.x + f.x, pz: w.toe.z + f.z, pyaw: w.yaw + f.yaw, down: true });
          landings.push({ side: s, x: f.px, z: f.pz, speed: Math.max(life.speed, 0.4) });
        }
        f.x = f.px - w.toe.x;
        f.z = f.pz - w.toe.z;
        f.yaw = angleDelta(w.yaw, f.pyaw);
        const off = Math.hypot(f.x, f.z);
        if (!stepping && life.speed < 0.3 && !other.step && (off > 0.1 || Math.abs(f.yaw) > 0.42)) { f.step = { t: 0, x: f.x, z: f.z, yaw: f.yaw, high: 0.025 + Math.min(off, 0.3) * 0.16 }; f.down = false; }
      } else {
        f.down = false;
        if (f.step) { // a small step to stand properly again
          f.step.t += dt / 0.42;
          const k = 1 - smoothstep(0.1, 0.92, f.step.t);
          Object.assign(f, { x: f.step.x * k, z: f.step.z * k, yaw: f.step.yaw * k, lift: Math.sin(Math.PI * clamp(f.step.t, 0, 1)) * f.step.high });
          if (f.step.t >= 1) f.step = null;
        } else { const k = 1 - damp(13, dt); f.x *= k; f.z *= k; f.yaw *= k; if (f.free) f.lift = Math.sin(Math.PI * clamp(Math.hypot(f.x, f.z) / 0.3, 0, 1)) * 0.05; }
      }
    }
    // Where each ankle has to be: moved with its toe, and turned about it.
    const goal = {};
    let short = 0;
    for (const s of SIDES) {
      const f = life.feet[s];
      const arm = want[s].ankle.clone().sub(want[s].toe).applyAxisAngle(UP, f.yaw);
      goal[s] = want[s].toe.clone().add(new V(f.x, f.lift || 0, f.z)).add(arm);
      const hip = at(LEG[s][0]);
      const reach = (hip.distanceTo(at(LEG[s][1])) + at(LEG[s][1]).distanceTo(at(LEG[s][2]))) * 0.9985;
      const across = Math.hypot(goal[s].x - hip.x, goal[s].z - hip.z);
      short = Math.max(short, hip.y - goal[s].y - Math.sqrt(Math.max(reach * reach - across * across, 0.01)));
    }
    life.drop += (Math.max(short, 0) - life.drop) * (life.fresh ? 1 : damp(short > life.drop ? 30 : 9, dt));
    if (life.drop > 1e-4) { const p = bone('Bip01_Pelvis'); const w = at('Bip01_Pelvis'); w.y -= life.drop; p.position.copy(p.parent.worldToLocal(w)); p.updateMatrixWorld(true); }
    for (const s of SIDES) {
      const [thigh, calf, foot] = LEG[s];
      const hip = at(thigh);
      const knee = at(calf);
      const ankle = at(foot);
      const stand = bone(foot).getWorldQuaternion(new Q()).premultiply(new Q().setFromAxisAngle(UP, life.feet[s].yaw));
      const middle = hip.clone().lerp(ankle, 0.5);
      const forward = new V(Math.sin(life.facing), 0, Math.cos(life.facing));
      const bend = knee.clone().sub(middle).addScaledVector(forward, 0.05).applyAxisAngle(UP, life.feet[s].yaw * 0.5);
      const solved = twoBone(hip, goal[s], hip.distanceTo(knee), knee.distanceTo(ankle), bend);
      swing(thigh, calf, solved.joint);
      swing(calf, foot, solved.end);
      const parent = bone(foot).parent.getWorldQuaternion(new Q()).invert();
      bone(foot).quaternion.copy(parent.multiply(stand));
      bone(foot).updateMatrixWorld(true);
    }
    life.fresh = false;
  }

  /** pose, gaze, dt and now are what stages/block/figure.js takes, with now.time and now.calm. Returns the landings. */
  function update(pose, gaze, dt, now = {}) {
    landings.length = 0;
    const t = now.time ?? (life.clock += dt);
    const { at: faceAt, talking } = plan(Boolean(now.calm));
    const f = faceAt(t);
    const speed = Math.hypot(pose.vx, pose.vz);
    life.speed = speed;
    life.facing = pose.yaw;
    const go = smoothstep(0.1, 0.55, speed);
    life.walking += (go - life.walking) * damp(12, dt);
    const w = life.walking;
    const stepping = w > 0.3 || speed > 0.3;
    if (stepping) {
      if (!life.stepping) life.phase = lift;
      // Slower walking takes shorter steps as well as fewer.
      life.phase = (life.phase + (speed * dt) / (stride * clamp(0.5 + (0.5 * speed) / natural, 0.5, 1.15))) % 1;
    }
    life.stepping = stepping;

    group.position.set(pose.x, 0, pose.z);
    group.rotation.y = pose.yaw;
    if (w > 0.001) { // the mixer only writes what changed, so it has to find the bones where it left them
      moved.forEach((b, i) => { b.position.copy(walked[i][0]); b.quaternion.copy(walked[i][1]); });
      walk.time = life.phase * walk.getClip().duration;
      mixer.update(0);
      moved.forEach((b, i) => { walked[i][0].copy(b.position); walked[i][1].copy(b.quaternion); });
    }
    let nodding = 0;
    if (w < 0.999) {
      const own = plannedBody.events;
      const events = life.gesture ? [...own, life.gesture] : own;
      nodding = body.pose(now.calm ? 0 : t, {
        calm: now.calm, events, interruptAt: plannedBody.cut(t), nods: plannedBody.nods, energy: talking(t) * 0.6,
        toward: clamp(life.yaw.v * 0.16, -0.1, 0.1),
      });
      if (w > 0.001) moved.forEach((b, i) => { b.position.lerp(walked[i][0], w); b.quaternion.slerp(walked[i][1], w); });
    }
    group.updateMatrixWorld(true);
    legs(dt, stepping);
    ground();

    // The head: most of the way to what they look at, then this moment's own movement. The eyes do the rest.
    const head = bind.Bip01_Head;
    for (const n of ['Bip01_LEye', 'Bip01_REye']) bind[n].bone.quaternion.copy(bind[n].local);
    head.bone.updateMatrixWorld(true);
    const eye = at('Bip01_LEye').add(at('Bip01_REye')).multiplyScalar(0.5);
    const target = gaze ? new V(gaze.x, gaze.y ?? eye.y, gaze.z) : new V(pose.x + Math.sin(pose.yaw) * 4, height - 0.12, pose.z + Math.cos(pose.yaw) * 4);
    let to = target.clone().sub(eye);
    let yawTo = angleDelta(pose.yaw, Math.atan2(to.x, to.z));
    if (Math.abs(yawTo) > 2.3) { yawTo = 0; to = new V(Math.sin(pose.yaw), -0.03, Math.cos(pose.yaw)).multiplyScalar(4); target.copy(eye).add(to); }
    const far = Math.max(to.length(), 0.3);
    if (life.look) { life.yaw.v = clamp(yawTo, -1.1, 1.1); life.pitch.v = clamp(-Math.asin(to.y / far), -0.35, 0.35); life.look = false; }
    spring(life.yaw, clamp(yawTo, -1.1, 1.1), 7, dt);
    spring(life.pitch, clamp(-Math.asin(clamp(to.y / far, -1, 1)), -0.35, 0.35), 7, dt);
    const fwd = new V(0, 0, 1).applyQuaternion(head.bone.getWorldQuaternion(new Q()).multiply(head.inv));
    // The face stays open to the camera, wherever it is now, so a cut and the head's new place come together.
    let turned = life.yaw.v * SHARE;
    if (viewer) {
      const c = viewer(t);
      const seen = angleDelta(pose.yaw, Math.atan2(c.x - eye.x, c.z - eye.z));
      const most = OPEN.listening + (OPEN.talking - OPEN.listening) * talking(t);
      const off = angleDelta(seen, turned);
      const back = 1 - smoothstep(2.2, Math.PI, Math.abs(off)); // straight behind there is no nearest side: the head passes through the middle
      const open = clamp(seen + clamp(off, -most * back, most * back), -1.05, 1.05);
      turned += (open - turned) * (1 - smoothstep(1.4, 2.2, Math.abs(seen))); // somebody who walks away looks where they go
    }
    const way = pose.yaw + turned;
    const nod = nodding * 0.85;
    const dy = angleDelta(Math.atan2(fwd.x, fwd.z), way) * 0.9 + f.head.yaw;
    const dp = (life.pitch.v + Math.asin(clamp(fwd.y, -1, 1))) * 0.85 + f.head.pitch + nod - 0.035;
    const front = new V(Math.sin(way), 0, Math.cos(way));
    const side = new V(Math.cos(way), 0, -Math.sin(way));
    const part = (k) => new Q().setFromAxisAngle(front, f.head.roll * k).multiply(new Q().setFromAxisAngle(side, dp * k)).multiply(new Q().setFromAxisAngle(UP, dy * k));
    turnBone(bone('Bip01_Neck'), part(0.38));
    turnBone(head.bone, part(0.48));
    const across = new V(Math.cos(Math.atan2(to.x, to.z)), 0, -Math.sin(Math.atan2(to.x, to.z)));
    target.addScaledVector(across, Math.tan(f.gaze.x) * far).y += Math.tan(f.gaze.y) * far;
    const ahead = new V(0, 0, 1).applyQuaternion(head.bone.getWorldQuaternion(new Q()).multiply(head.inv));
    for (const n of ['Bip01_LEye', 'Bip01_REye']) {
      const b = bind[n];
      const is = new V(0, 0, 1).applyQuaternion(b.bone.getWorldQuaternion(new Q()).multiply(b.inv));
      const wish = target.clone().sub(b.bone.getWorldPosition(new V())).normalize();
      const angle = ahead.angleTo(wish);
      if (angle > 0.55) wish.lerp(ahead, 1 - 0.55 / angle).normalize(); // as far as eyes go
      turnBone(b.bone, new Q().setFromUnitVectors(is, wish));
    }

    aback(f.shapes, now.awe || 0, now.soon || 0);
    for (const mesh of shaped) {
      mesh.morphTargetInfluences.fill(0);
      for (const [n, v] of Object.entries(f.shapes)) { const i = mesh.morphTargetDictionary[n]; if (i !== undefined) mesh.morphTargetInfluences[i] = v; }
    }
    return landings;
  }

  return {
    id, group, update, eyeHeight: height, picture: null, set: null, natural, look: cast,
    dispose() { group.removeFromParent(); group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); for (const m of [].concat(o.material)) m.dispose(); } }); },
    reset() { Object.assign(life, { fresh: true, look: true, walking: 0, stepping: false, phase: lift, drop: 0, gesture: null }); life.yaw.d = 0; life.pitch.d = 0; },
    gesture(gname, seconds, hand, since = 0, t = 0) {
      const name = { cheer: 'shrug', nod: 'agree' }[gname] ?? gname;
      const both = GESTURES[name].both;
      // A hand that points shows the way to the edge of the picture, measured from the chest.
      const [x, y, z] = hand === 'left' ? [0.95, -0.5, 1.3] : [-0.5, -1.25, 2];
      const [sin, cos] = [Math.sin(life.facing || 0), Math.cos(life.facing || 0)];
      const dir = [(x * cos - z * sin) * (hand === 'left' ? 1 : -1), y, x * sin + z * cos];
      life.gesture = { name, at: t - since, hold: Math.max(seconds - 1.3, 0.2), ...(both ? {} : { arm: hand === 'left' ? 'left' : 'right' }), ...(name === 'point' ? { dir } : {}) };
    },
    fade(value) {
      group.visible = value > 0.01;
      group.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) { if (!m.alphaHash && value < 1) { m.alphaHash = true; m.needsUpdate = true; } m.opacity = value; } });
    },
    /** camera(t) gives where the camera is at t, so that heads never turn too far from it. */
    seenFrom(camera) { viewer = camera; },
    eyes: () => at('Bip01_LEye').add(at('Bip01_REye')).multiplyScalar(0.5),
    /** Where a foot really is, for checks. */
    footAt: (s) => at(LEG[s][3]),
    grounded: (s) => life.feet[s].down,
  };
}
