// Standing, listening and gesturing for the realistic people. No clips: every pose is worked out from where the hands, feet and eyes should be.
// A pure function of time, like perform.js, so a recording and a live run match. Made by us; no third-party movement in it.
import * as THREE from '../../vendor/three.webgpu.js';

const V = THREE.Vector3, Q = THREE.Quaternion;
const v = (a) => new V(...a), axis = (x, y, z, a) => new Q().setFromAxisAngle(new V(x, y, z), a);
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * t * (t * (t * 6 - 15) + 10); };
const random = (seed) => { const next = () => ((seed = (seed * 48271) % 2147483647) / 2147483647); for (let i = 0; i < 4; i++) next(); return next; };

/**
 * Arm poses, written for the left arm; the right one is mirrored. +x is out to that side, +y up, +z ahead.
 * wrist: metres from `from` (the shoulder, or the middle of the hips) on a person whose arm is 0.47 m from shoulder to wrist; scaled for others.
 * elbow: which way it points. fingers, palm: which way they face. curl: 0 flat, 1 a fist. lift: shoulder up, in radians. thumb: bent, as curl; tuck: thumb brought in beside the fingers, radians.
 * way: how the hand leaves this pose for a gesture, from WAYS.
 */
export const ARMS = {
  hang: { from: 'shoulder', wrist: [0.03, -0.45, 0.04], elbow: [0.25, 0, -1], fingers: [-0.05, -1, 0.18], palm: [-1, 0, -0.5], curl: [0.24, 0.3, 0.38, 0.44], thumb: 0.3, tuck: 0.5 },
  hip: { from: 'hips', wrist: [0.205, 0.12, -0.06], elbow: [1, 0, -0.5], fingers: [-0.12, -0.45, 0.88], palm: [-1, -0.1, -0.15], curl: 0.1 },
  backUnder: { from: 'hips', wrist: [0.075, 0.07, -0.155], elbow: [0.8, 0, -1], fingers: [-0.9, -0.45, -0.1], palm: [0.1, 0.1, -1], curl: 0.35, way: 'behind' },
  backOver: { from: 'hips', wrist: [0.085, 0.09, -0.195], elbow: [0.8, 0, -1], fingers: [-0.95, -0.35, 0], palm: [0.1, 0.1, -1], curl: 0.45, way: 'behind' },
  frontUnder: { from: 'hips', wrist: [0.1, 0.085, 0.16], elbow: [0.8, 0, -0.8], fingers: [-0.96, -0.22, 0.06], palm: [-0.05, 0.05, -1], curl: 0.16, way: 'under' },
  frontOver: { from: 'hips', wrist: [0.085, 0.09, 0.215], elbow: [0.8, 0, -0.8], fingers: [-0.94, -0.32, 0], palm: [-0.05, 0, -1], curl: 0.14, way: 'ahead' },
};

/**
 * Four ways to stand. turn: the whole body, away from square. lean: hips over one foot, metres to the person's left.
 * feet: [left, right], each [out, ahead, toes out in radians] from under the hip. chest: [turn, tilt, bend] against the hips.
 */
export const STANCES = {
  hip: { turn: 0.42, lean: -0.05, feet: [[0.03, 0.05, 0.4], [-0.015, -0.02, 0.16]], chest: [-0.12, -0.05, 0.02], left: 'hang', right: 'hip', free: 'left' },
  back: { turn: -0.34, lean: 0.036, feet: [[-0.005, -0.01, 0.16], [0.03, 0.04, 0.34]], chest: [0.06, 0, -0.03], left: 'backUnder', right: 'backOver' },
  easy: { turn: 0.3, lean: 0.055, feet: [[-0.01, -0.02, 0.14], [0.035, 0.06, 0.38]], chest: [-0.08, 0.05, 0.03], left: 'hang', right: 'hang' },
  front: { turn: -0.45, lean: 0.035, feet: [[-0.02, 0.0, 0.1], [0.0, 0.06, 0.3]], chest: [0.1, 0.03, 0], left: 'frontUnder', right: 'frontOver' },
};

/**
 * Six things to do with a hand while talking or listening, from any stance. at(u, x) gives the arm pose: u is seconds since the start, x is the event.
 * hold: seconds at full reach if the event does not say. both: uses both arms. nods, tilt, lift: what head and shoulders add.
 */
export const GESTURES = {
  explain: { hold: 1.1, at: (u) => ({ from: 'shoulder', wrist: [0.0, -0.235 + 0.022 * Math.sin(u * 5.2), 0.27 + 0.02 * Math.sin(u * 5.2 + 0.6)], elbow: [0.5, -0.4, -1], fingers: [-0.1, 0.12, 1], palm: [-0.75, 0.85, 0], curl: [0.1, 0.16, 0.22, 0.28], spread: 0.09 }) },
  point: { hold: 1.0, at: (u, x) => { const d = x.dir ?? [0.35, -0.05, 1]; return { from: 'shoulder', wrist: d.map((c, i) => c * 0.32 / Math.hypot(...d) - (i === 1 ? 0.1 : 0)), elbow: [0.6, -1, -0.5], fingers: d, palm: [-0.55, -0.8, 0.1], curl: [0.02, 0.75, 0.85, 0.9], thumb: 0.45 }; } },
  shrug: { hold: 0.45, both: true, lift: 0.2, tilt: 0.09, at: () => ({ from: 'shoulder', wrist: [0.115, -0.27, 0.21], elbow: [0.5, -0.6, -1], fingers: [0.6, 0.1, 1], palm: [-0.1, 1, 0.1], curl: [0.12, 0.18, 0.24, 0.3], spread: 0.08, lift: 0.2 }) },
  wave: { hold: 1.0, at: (u) => { const w = Math.sin(u * 11); return { from: 'shoulder', wrist: [0.13 + 0.03 * w, 0.04, 0.2], elbow: [0.6, -1, -0.3], fingers: [0.1 + 0.32 * w, 1, 0], palm: [-0.1, 0, 1], curl: [-0.12, -0.12, -0.1, -0.08], thumb: -0.1, spread: 0.05 }; } },
  cutin: { hold: 0.7, at: () => ({ from: 'shoulder', wrist: [0.03, -0.1, 0.31], elbow: [0.6, -1, -0.5], fingers: [-0.05, 1, 0.3], palm: [-0.35, -0.25, 1], curl: [-0.1, -0.09, -0.06, 0], thumb: 0, spread: 0.02 }) },
  agree: { hold: 0.8, nods: 2, at: (u) => ({ from: 'shoulder', wrist: [0.05, -0.25 + 0.03 * Math.sin(u * 6), 0.27], elbow: [0.5, -0.4, -1], fingers: [0.05, 0.1, 1], palm: [-0.8, 0.7, 0], curl: [0.12, 0.18, 0.25, 0.3], spread: 0.04 }) },
};
const RISE = 0.55, FALL = 0.75;
// On the way up and down the hand swings clear of the hip, so it never cuts through clothes, whatever it starts from. From behind the back it comes round the side first, and takes longer.
const WAYS = {
  behind: [{ from: 'shoulder', wrist: [0.27, -0.34, -0.2], elbow: [0.9, 0, -1], fingers: [0.1, -1, -0.2], palm: [-1, 0, -0.2], curl: 0.3 }, { from: 'shoulder', wrist: [0.27, -0.32, 0.06], elbow: [0.8, 0, -1], fingers: [0.15, -1, 0.4], palm: [-1, 0, 0], curl: 0.25 }],
  ahead: [{ from: 'shoulder', wrist: [0.06, -0.3, 0.3], elbow: [0.7, -0.2, -1], fingers: [-0.3, -0.3, 1], palm: [-1, -0.2, -0.3], curl: 0.2 }],
  under: [{ from: 'shoulder', wrist: [0.17, -0.36, 0.2], elbow: [0.8, 0, -0.9], fingers: [-0.8, -0.5, 0.35], palm: [-0.3, 0, -1], curl: 0.1 }, { from: 'shoulder', wrist: [0.12, -0.3, 0.26], elbow: [0.7, -0.2, -1], fingers: [-0.2, -0.3, 1], palm: [-1, -0.2, -0.3], curl: 0.2 }],
};
const SLOWER = { behind: 1.45 };
const WIDE = { from: 'shoulder', wrist: [0.2, -0.36, 0.1], elbow: [0.6, 0, -1], fingers: [0.1, -1, 0.35], palm: [-1, 0, 0], curl: 0.25 };

/** How far into each gesture we are, 0 to 1. A gesture that is cut off lets go from wherever it has got to. */
export function reach(event, t, interruptAt = null, slower = 1) {
  const g = GESTURES[event.name], hold = event.hold ?? g.hold, u = t - event.at;
  if (u < 0 || (interruptAt !== null && event.at > interruptAt)) return 0;
  const rise = RISE * slower, fall = FALL * slower;
  return smooth(0, rise, u) * (1 - smooth(rise + hold, rise + hold + fall, u)) * (interruptAt === null ? 1 : 1 - smooth(interruptAt + 0.06, interruptAt + 0.06 + 0.6 * slower, t));
}

const FINGERS = ['1', '2', '3', '4'];
const frame = (dir, side) => { const x = dir.clone().normalize(), z = new V().crossVectors(x, side).normalize(), y = new V().crossVectors(z, x); return new Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); };
const between = (a0, n0, a1, n1) => frame(a1, n1).multiply(frame(a0, n0).invert());

/** Two straight bones from `a` towards `b`, bending towards `pole`. Gives the middle joint, and the end pulled in if it is out of reach. */
function bend(a, b, pole, l1, l2) {
  const d = b.clone().sub(a), len = Math.min(d.length(), (l1 + l2) * 0.998), dir = d.normalize(), end = a.clone().addScaledVector(dir, len);
  const along = (l1 * l1 - l2 * l2 + len * len) / (2 * len), out = Math.sqrt(Math.max(0, l1 * l1 - along * along)), side = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  return { mid: a.clone().addScaledVector(dir, along).addScaledVector(side, out), end, side };
}

/**
 * Who shows they are listening: one person a line, one clear nod or brow lift, never two people at once.
 * lines: [{ who, from, to, taken? }] in order; taken: somebody already answers this line with a gesture. seeds: { name: seed } for everybody there.
 * Gives { name: { cues, nods } }: cues for perform.js, nods for the body.
 */
export function reactions(lines, seeds) {
  const names = Object.keys(seeds), out = Object.fromEntries(names.map((n) => [n, { cues: [], nods: [] }])), done = Object.fromEntries(names.map((n) => [n, 0])); let last = null, nod = true;
  lines.forEach(({ who, from, to, taken }, i) => {
    if (taken || to - from < 1.6) return;
    // Whoever has done it least; not the same person twice running, and not the one about to speak if there is a choice.
    const free = names.filter((n) => n !== who), score = (n) => done[n] * 4 + (n === last ? 6 : 0) + (n === lines[i + 1]?.who ? 3 : 0) + random(seeds[n] * 17 + i)(), n = free.sort((a, b) => score(a) - score(b))[0]; if (!n) return;
    const at = from + (to - from) * (0.4 + 0.2 * random(seeds[n] * 5 + i)()), end = Math.min(at + 0.6, to - 0.7);
    if (nod) out[n].nods.push({ t: at, size: 0.36 }, { t: at + 0.48, size: 0.2 }); else out[n].nods.push({ t: at + 0.1, size: -0.2 }), out[n].cues.push({ f: 'open', from: Math.min(at, end - 0.3), to: end, k: 1.8 });
    done[n]++; last = n; nod = !nod;
  });
  return out;
}

/**
 * A shift of weight every eight seconds: metres to the person's left, on top of the stance. place: 0 to 3, whose turn it is.
 * Four people with different places, on one clock, never shift at the same time.
 */
export function weight(t, place = 0, seed = 1) {
  const every = 8, own = every / 4, takes = 1.3, n = Math.floor(t / every), dice = (k, c) => { const x = Math.sin(k * 127.1 + seed * 311.7 + c * 74.7) * 43758.5453; return x - Math.floor(x); };
  const level = (k) => (((k + place) % 2 + 2) % 2 ? -1 : 1) * (0.011 + 0.009 * dice(k, 1)), from = n * every + place * own + dice(n, 2) * (own - takes);
  return level(n - 1) + (level(n) - level(n - 1)) * smooth(from, from + takes, t);
}

/** root: an upgraded model still in its rest pose. stance: a name from STANCES. seed: the person's CAST seed, so nobody sways in step. place: 0 to 3, whose turn it is to shift weight, see `weight`. fit: { left, right }, changes to the two resting arms so they clear this person's clothes. change: { arm, to, every, from, till }: that arm rests in another pose, a name from ARMS, between these seconds of every so many. */
export function createBody(root, { stance = 'easy', seed = 1, place: slot = 0, fit = {}, change = null } = {}) {
  root.updateMatrixWorld(true);
  const into = root.matrixWorld.clone().invert(), B = {}, P0 = {}, R0 = {}, parent = {};
  root.traverse((b) => { if (b.isBone && !B[b.name]) { B[b.name] = b; const m = into.clone().multiply(b.matrixWorld), p = new V(), q = new Q(), s = new V(); m.decompose(p, q, s); P0[b.name] = p; R0[b.name] = q; parent[b.name] = b.parent?.name; } });
  const n = (s) => `Bip01_${s}`, dist = (a, b) => P0[a].distanceTo(P0[b]), hips = P0[n('Pelvis')], pelvisHome = B[n('Pelvis')].position.clone();
  const sides = [1, -1].map((x) => { const s = x > 0 ? 'L_' : 'R_', b = (k) => n(s + k); return { x, b, arm: [dist(b('UpperArm'), b('Forearm')), dist(b('Forearm'), b('Hand'))], leg: [dist(b('Thigh'), b('Calf')), dist(b('Calf'), b('Foot'))] }; });
  // 2531 was picked by search: with it no two of the four people in skin.js sway together.
  const size = (sides[0].arm[0] + sides[0].arm[1]) / 0.467, rnd = random(seed * 2531 + 5), phase = Array.from({ length: 10 }, () => rnd() * 40), pace = 0.85 + rnd() * 0.3;
  const drift = (t, k) => { const u = t * pace + phase[k]; return Math.sin(u * 0.41) * 0.55 + Math.sin(u * 0.93 + 1.3) * 0.3 + Math.sin(u * 1.7 + 2.1) * 0.15; };
  const D = {}, P = {};
  const place = (name, d) => { const p = parent[name], dp = D[p] ?? new Q(); D[name] = d; P[name] = P[p] ? P0[name].clone().sub(P0[p]).applyQuaternion(dp).add(P[p]) : P0[name].clone(); };
  const write = (name) => { const p = parent[name], b = B[name]; if (!b) return; const pr = (D[p] ?? new Q()).clone().multiply(R0[p] ?? new Q()); b.quaternion.copy(pr.invert().multiply(D[name].clone().multiply(R0[name]))); };

  // Rest-pose hands: which way fingers and palm face.
  for (const s of sides) {
    const h = P0[s.b('Hand')], f = P0[s.b('Finger2')].clone().sub(h).normalize(), k = P0[s.b('Finger1')].clone().sub(P0[s.b('Finger4')]).normalize();
    s.f0 = f; s.p0 = new V().crossVectors(f, k).multiplyScalar(s.x).normalize(); s.curlAxis = new V().crossVectors(f, s.p0).normalize();
    s.u0 = P0[s.b('Forearm')].clone().sub(P0[s.b('UpperArm')]); s.w0 = h.clone().sub(P0[s.b('Forearm')]);
    s.elbow0 = new V().crossVectors(s.u0, s.w0).normalize();
  }

  /** Works out one arm pose as turns of each joint against the one before it, so two poses can be blended joint by joint. */
  function armPose(s, pose, chest, waist) {
    const m = (a) => new V(a[0] * s.x, a[1], a[2]), clav = s.b('Clavicle'), up = s.b('UpperArm'), fore = s.b('Forearm'), hand = s.b('Hand'), about = pose.from === 'hips' ? waist : chest;
    const dc = chest.clone().multiply(axis(0, 0, 1, (pose.lift || 0) * s.x)), pc = P0[clav].clone().sub(P0[n('Neck')]).applyQuaternion(D[n('Neck')]).add(P[n('Neck')]);
    const shoulder = P0[up].clone().sub(P0[clav]).applyQuaternion(dc).add(pc), origin = pose.from === 'hips' ? P[n('Pelvis')] : P0[up].clone().sub(P0[clav]).applyQuaternion(chest).add(pc);
    const target = m(pose.wrist).multiplyScalar(size).applyQuaternion(about).add(origin), r = bend(shoulder, target, m(pose.elbow).applyQuaternion(about), ...s.arm);
    const u = r.mid.clone().sub(shoulder), w = r.end.clone().sub(r.mid), hinge = new V().crossVectors(u, w).normalize();
    const du = between(s.u0, s.elbow0, u, hinge), df0 = between(s.w0, s.elbow0, w, hinge), dh = between(s.f0, s.p0, m(pose.fingers).applyQuaternion(about), m(pose.palm).applyQuaternion(about));
    // The forearm takes over half of the wrist's twist, as two bones rolling over each other do.
    const rel = dh.clone().multiply(df0.clone().invert()), a = w.clone().normalize(), dot = rel.x * a.x + rel.y * a.y + rel.z * a.z; let twist = 2 * Math.atan2(dot, rel.w); if (twist > Math.PI) twist -= 2 * Math.PI; if (twist < -Math.PI) twist += 2 * Math.PI;
    const df = new Q().setFromAxisAngle(a, twist * 0.6).multiply(df0);
    const local = (p, d) => p.clone().invert().multiply(d);
    return { clav: local(D[n('Neck')], dc), up: local(dc, du), fore: local(du, df), hand: local(df, dh), curl: Array.isArray(pose.curl) ? pose.curl : [pose.curl, pose.curl, pose.curl * 1.12, pose.curl * 1.25], thumb: pose.thumb ?? 0.25, tuck: pose.tuck || 0, spread: pose.spread || 0 };
  }
  const mix = (a, b, k) => ({ clav: a.clav.clone().slerp(b.clav, k), up: a.up.clone().slerp(b.up, k), fore: a.fore.clone().slerp(b.fore, k), hand: a.hand.clone().slerp(b.hand, k), curl: a.curl.map((x, i) => x + (b.curl[i] - x) * k), thumb: a.thumb + (b.thumb - a.thumb) * k, tuck: a.tuck + (b.tuck - a.tuck) * k, spread: a.spread + (b.spread - a.spread) * k });

  function putArm(s, j) {
    let d = D[n('Neck')]; const names = [['Clavicle', j.clav], ['UpperArm', j.up], ['Forearm', j.fore], ['Hand', j.hand]];
    for (const [k, q] of names) { d = d.clone().multiply(q); place(s.b(k), d); write(s.b(k)); }
    const hand = D[s.b('Hand')], roll = (a) => new Q().setFromAxisAngle(s.curlAxis, a), fan = (a) => new Q().setFromAxisAngle(s.p0, a * s.x);
    FINGERS.forEach((f, i) => { let a = 0; for (const [part, most] of [['', 1.2], ['1', 1.6], ['2', 1.1]]) { const b = s.b(`Finger${f}${part}`); a += j.curl[i] * most; place(b, hand.clone().multiply(fan((1.5 - i) * j.spread)).multiply(roll(a))); write(b); } });
    let a = 0; for (const part of ['0', '01', '02']) { const b = s.b(`Finger${part}`); a += j.thumb * (part === '0' ? 0.4 : 0.8); place(b, hand.clone().multiply(fan(-j.tuck)).multiply(roll(a))); write(b); }
  }

  const base = STANCES[stance], free = base.free ?? 'right', way = (side) => ARMS[base[side]].way, slower = (x) => SLOWER[GESTURES[x.name].both ? way('left') ?? way('right') : way(x.arm ?? free)] ?? 1;
  const arm = (side) => ({ ...ARMS[base[side]], ...fit[side] });

  /**
   * Puts the body in its pose for time t. events: [{ name, at, hold?, arm?, dir? }] from GESTURES; interruptAt drops them.
   * nods: [{ t, size }]. energy: 0 to 1, how loud. toward: how far the chest turns to whoever is talking, radians. calm: reduced motion, nothing below the neck moves.
   * Gives how far the head nods, in radians.
   */
  function pose(t, { calm = false, events = [], interruptAt = null, nods = [], energy = 0, toward = 0 } = {}) {
    const k = calm ? 0 : 1, breath = Math.sin(t * 1.55 * pace + phase[9]) * k, sway = drift(t, 0) * k, over = weight(t, slot, seed) * k, lean = base.lean + (0.006 * sway + over) * size;
    const live = calm ? [] : events.map((x) => ({ x, g: GESTURES[x.name], u: t - x.at, k: reach(x, t, interruptAt, slower(x)) })).filter((q) => q.k > 0), most = (f) => live.reduce((a, q) => Math.max(a, (q.g[f] || 0) * q.k), 0);
    let nod = 0; const dip = (u, size) => { if (u > 0 && u < 0.62) nod += size * Math.sin(u / 0.62 * Math.PI) ** 2; };
    if (!calm) { for (const q of nods) dip(t - q.t, q.size); for (const q of live) for (let i = 0; i < (q.g.nods || 0); i++) dip(q.u - 0.25 - i * 0.5, 0.11 - i * 0.03); }
    const reachOut = live.reduce((a, q) => a + q.k * (q.g.both ? 0 : (q.x.arm ?? free) === 'left' ? -1 : 1), 0);
    for (const key of Object.keys(P)) delete P[key];
    D[n('Pelvis')] = axis(0, 1, 0, 0.02 * drift(t, 1) * k).multiply(axis(0, 0, 1, (base.lean + over) * -1.3 - 0.004 * sway)); const pelvis = D[n('Pelvis')];
    const legs = sides.map((s, i) => { const f = base.feet[i], foot = P0[s.b('Foot')]; return new V(foot.x + f[0] * s.x, foot.y, foot.z + f[1]); });
    // hips drop just enough for the standing leg to reach, with the knee not quite locked
    const at = new V(hips.x + lean, hips.y, hips.z + 0.004 * drift(t, 2) * k); let drop = 0;
    sides.forEach((s, i) => { const h = P0[s.b('Thigh')].clone().sub(hips).applyQuaternion(pelvis).add(at), flat = Math.hypot(h.x - legs[i].x, h.z - legs[i].z), reach = (s.leg[0] + s.leg[1]) * 0.996; drop = Math.max(drop, h.y - legs[i].y - Math.sqrt(reach * reach - flat * flat)); });
    at.y -= drop + 0.002;
    P[n('Pelvis')] = at;
    const up = new Q().copy(R0[parent[n('Pelvis')]] ?? new Q()).invert(); B[n('Pelvis')].position.copy(pelvisHome).add(at.clone().sub(hips).applyQuaternion(up)); write(n('Pelvis'));
    const [cy, cr, cb] = base.chest, turn = cy + 0.025 * drift(t, 3) * k + 0.05 * reachOut + toward * k, tilt = cr + 0.012 * drift(t, 4) * k, stoop = cb - 0.008 * breath + energy * 0.03 * k;
    place(n('Spine'), pelvis.clone()); write(n('Spine'));
    [['Spine1', 0.4], ['Spine2', 0.75], ['Neck', 1]].forEach(([b, w]) => { place(n(b), axis(0, 1, 0, turn * w).multiply(axis(0, 0, 1, tilt * w)).multiply(axis(1, 0, 0, stoop * w)).multiply(pelvis.clone().slerp(new Q(), w))); write(n(b)); });
    place(n('Head'), axis(0, 0, 1, most('tilt')).multiply(axis(1, 0, 0, nod)).multiply(D[n('Neck')].clone().slerp(new Q(), 0.5))); write(n('Head'));
    sides.forEach((s, i) => {
      const th = s.b('Thigh'), ca = s.b('Calf'), fo = s.b('Foot'), out = base.feet[i][2] * s.x, hip = P0[th].clone().sub(P0[n('Spine')]).applyQuaternion(D[n('Spine')]).add(P[n('Spine')]);
      const r = bend(hip, legs[i], new V(Math.sin(out * 0.8), 0, 1), ...s.leg), across = new V(Math.cos(out * 0.8), 0, -Math.sin(out * 0.8));
      place(th, between(P0[ca].clone().sub(P0[th]), new V(1, 0, 0), r.mid.clone().sub(hip), across)); write(th);
      place(ca, between(P0[fo].clone().sub(P0[ca]), new V(1, 0, 0), r.end.clone().sub(r.mid), across)); write(ca);
      place(fo, axis(0, 1, 0, out)); write(fo);
    });
    // The waist goes round with the chest part of the way, and hands resting on it go along.
    const chest = D[n('Neck')], waist = axis(0, 1, 0, 0.45 * (turn - cy)).multiply(pelvis);
    sides.forEach((s, i) => {
      const wob = (c) => 0.004 * drift(t, c + i * 2) * k, p = arm(s.x > 0 ? 'left' : 'right'), rest = armPose(s, { ...p, lift: (p.lift || 0) + 0.012 * breath, wrist: p.from === 'shoulder' ? [p.wrist[0] + wob(5) + 0.004 - 0.6 * s.x * over, p.wrist[1], p.wrist[2] + wob(6) * 2] : p.wrist }, chest, waist);
      let j = rest; const side = s.x > 0 ? 'left' : 'right';
      if (change?.arm === side) { const u = t % change.every, c = smooth(change.from, change.from + 1.1, u) * (1 - smooth(change.till, change.till + 1.1, u)); if (c > 0) { const [a, b, d] = [rest, armPose(s, WIDE, chest, waist), armPose(s, { ...ARMS[change.to], ...change.fit }, chest, waist)]; j = mix(mix(a, b, c), mix(b, d, c), c); } }
      for (const q of live) if (q.g.both || (q.x.arm ?? free) === side) { const go = armPose(s, q.g.at(q.u, q.x), chest, waist), via = (WAYS[way(side)] ?? [WIDE]).map((p) => armPose(s, p, chest, waist)); let row = [j, ...via, go]; while (row.length > 1) row = row.slice(1).map((b, i) => mix(row[i], b, q.k)); j = row[0]; }
      putArm(s, j);
    });
    root.updateMatrixWorld(true);
    return nod;
  }

  return { pose, base };
}
