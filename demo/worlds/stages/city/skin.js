// Skin, eyes, mouth, hair and cloth for the four adults on the street, for three's node materials.
// The characters come from the Microsoft Rocketbox library, copyright Microsoft Corporation, MIT licence.
// This file holds no art: load a character with GLTFLoader, then call upgrade(root, look) once, before the first frame.

import * as THREE from '../../vendor/three.webgpu.js';
import {
  F_Schlick, Fn, attribute, clearcoatRoughness, diffuseColor, diffuseContribution, float, frontFacing, instanceIndex, mix, normalGeometry, normalLocal,
  normalMap, normalView, normalWorldGeometry, positionGeometry, positionLocal, positionView, positionViewDirection, positionWorld, property, specularColor, specularF90, texture,
  texture3D, textureSize, uniform, uv, varying, vec2, vec3, vec4,
} from '../../vendor/three.tsl.js';

/**
 * stance: how they stand, and fit: small changes so that their hands clear their clothes (body.js).
 * place: whose turn it is to shift weight.
 * clips: which set of movements fits the skeleton. walk: their own gait, and its speed. height: scale of the whole body;
 * walking speed scales with it. rest: what their face needs to look at ease (perform.js). look goes to upgrade().
 */
export const CAST = {
  robin: { stance: 'hip', place: 0, change: { arm: 'right', to: 'hang', every: 40, from: 14.6, till: 30, fit: { wrist: [0.144, -0.426, 0.049], elbow: [0.53, 0, -0.97] } }, fit: { left: { wrist: [0.144, -0.426, 0.049], elbow: [0.53, 0, -0.97] }, right: { wrist: [0.228, 0.125, -0.06], elbow: [0.9, 0, -0.4] } }, seed: 11, start: 3, rest: { inner: 0.04, outer: 0.3, smile: 0.85 }, clips: 'female', height: 0.98, walk: { clip: 'walk', rate: 1.04 }, look: { cropped: { height: 0.0046 } } },
  walter: { stance: 'back', place: 1, fit: { left: { wrist: [0.102, 0.1, -0.144], elbow: [1.59, 0, -0.78] }, right: { wrist: [0.105, 0.111, -0.169], elbow: [1.32, 0, -0.47] } }, seed: 28, start: 9.5, rest: { inner: 0.3, outer: 0.3, smile: 0.8, lean: 0.3, lid: 0, wide: 0.4 }, clips: 'male', height: 1, walk: { clip: 'stroll', rate: 0.92 }, look: { cropped: { height: 0.0036, dark: false }, trim: 0.95, tint: [0.84, 1.03, 1.08] } },
  sam: { stance: 'easy', place: 2, fit: { left: { wrist: [0.022, -0.435, 0.071], elbow: [0.2, 0, -1.05] }, right: { wrist: [0.105, -0.407, 0.087], elbow: [0.1, 0, -0.94] } }, seed: 119, start: 17, rest: { inner: 0.3, outer: 0.25, smile: 0.95 }, clips: 'male', height: 1.03, walk: { clip: 'walk', rate: 1 }, look: { cropped: { height: 0.0028, dark: false }, skin: [0.07, 0.12], dye: { colour: [0.36, 0.82, 1.9], below: 0.5, amount: 0.85, shine: 0.6 } } },
  dana: { stance: 'front', place: 3, fit: { left: { wrist: [0.139, 0.116, 0.176], elbow: [0.8, 0, -0.89] }, right: { wrist: [0.11, 0.091, 0.215], elbow: [0.77, 0, -0.76] } }, seed: 18, start: 14, rest: { inner: 0.3, outer: 0.3, smile: 0.8, lid: 0, wide: 0.45 }, clips: 'female', height: 1, walk: { clip: 'stroll', rate: 1.12 }, look: { strands: {}, skin: [0.14, 0.22], dye: { colour: [0.3, 0.55, 1.5], below: 0.16, amount: 1, base: 0.007, shine: 0.12 } } },
};

// ---------- small tools for the shaders ----------

// smoothstep that may also run downhill: WGSL leaves smoothstep undefined when its edges are the wrong way round.
const ramp = (a, b, x) => { const t = float(x).sub(a).div(float(b).sub(a)).clamp(); return t.mul(t).mul(t.mul(-2).add(3)); };
const grey = (c, r, g, b) => c.dot(vec3(r, g, b));
const ratio = (a, b) => a.div(b.max(0.001));

// Smooth noise over the resting body. Its random numbers wait in a small block of 64 by 64 by 64, so one look-up does
// what eight sums did: a face asks for noise nine times per pixel. Finer patterns repeat every few centimetres, unseen.
const SIDE = 64;
const fract = (v) => v - Math.floor(v);
const block = (() => {
  const data = new Uint8Array(SIDE ** 3);
  for (let z = -SIDE / 2; z < SIDE / 2; z += 1) for (let y = 0; y < SIDE; y += 1) for (let x = -SIDE / 2; x < SIDE / 2; x += 1) {
    const p = [x, y, z].map((v) => fract(v * 0.1031));
    const d = p[0] * (p[2] + 31.32) + p[1] * (p[1] + 31.32) + p[2] * (p[0] + 31.32);
    const [a, b, c] = p.map((v) => v + d);
    data[(((z + SIDE) % SIDE) * SIDE + y) * SIDE + ((x + SIDE) % SIDE)] = Math.round(fract((a + b) * c) * 255);
  }
  const t = new THREE.Data3DTexture(data, SIDE, SIDE, SIDE);
  Object.assign(t, { format: THREE.RedFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, wrapR: THREE.RepeatWrapping, unpackAlignment: 1, needsUpdate: true });
  return t;
})();
const noise = (at) => {
  const f = at.fract();
  return texture3D(block, at.floor().add(f.mul(f).mul(f.mul(-2).add(3))).add(0.5).div(SIDE)).level(0).r;
};

const rest = positionGeometry; // where a point sits on the resting body, so patterns stick to the skin
const tone = () => mix(vec3(0.95, 0.92, 0.91), vec3(1.05, 1.03, 1.02), noise(rest.mul(26)));
const blotch = () => ramp(0.45, 0.8, noise(rest.mul(14).add(3))).mul(0.5);

/** Diffuse light that reaches a little past the shadow's edge, further in red. */
const soften = (ndl, wrap) => ndl.add(wrap).div(wrap.add(1).mul(wrap.add(1))).clamp();

/** How far skin lets that light bleed. A lamp behind somebody gets less, and hardly redder, or necks and jaws glow. */
const bleed = (r, g, b, dir) => mix(vec3(r, g, b), vec3(b, b * 0.9, b * 0.8), ramp(0.1, -0.5, positionViewDirection.dot(dir)));

// What the pixel is made of. Each material fills these in first and its light reads them later.
const skinK = property('float', 'skinK');
const eyeK = property('float', 'eyeK');
const mouthK = property('float', 'mouthK');
const socketK = property('float', 'socketK');
const hairK = property('float', 'hairK');
const clothK = property('float', 'clothK');

/** Three's physical light with its plain diffuse part taken out, so a material can put its own in. */
class SkinLight extends THREE.PhysicalLightingModel {
  constructor({ coat = false, strands = false, enters = null, diffuse, shine = null, after = null }) {
    super(coat, false, false, strands);
    this.enters = enters;
    this.diffuse = diffuse;
    this.shine = shine;
    this.after = after;
  }

  direct({ lightDirection, lightColor, reflectedLight }, builder) {
    const light = this.enters ? lightColor.mul(this.enters(lightDirection)).toVar() : lightColor;
    super.direct({ lightDirection, lightColor: light, reflectedLight: { directSpecular: { addAssign: (v) => reflectedLight.directSpecular.addAssign(this.shine ? v.mul(this.shine) : v) }, directDiffuse: { addAssign() {} } } }, builder);
    const half = lightDirection.add(positionViewDirection).normalize();
    const kept = F_Schlick({ f0: specularColor, f90: specularF90, dotVH: positionViewDirection.dot(half).clamp() }).oneMinus();
    const ndl = normalView.dot(lightDirection).toVar();
    // Where light only just reaches the skin, its own colour counts for less: a warm lamp on top of red skin and red
    // bleeding would end up orange.
    const pale = mix(light, vec3(grey(light, 0.3, 0.55, 0.15)), ramp(0.7, 0, ndl).mul(skinK).mul(socketK.oneMinus()).mul(0.85));
    reflectedLight.directDiffuse.addAssign(pale.mul(this.diffuse(ndl, lightDirection)).mul(diffuseContribution).mul(1 / Math.PI).mul(kept));
  }

  finish(builder) {
    super.finish(builder);
    this.after?.(builder.context.outgoingLight);
  }
}

// ---------- the head ----------

const headForward = uniform(new THREE.Vector3(0, 0, 1)).onObjectUpdate(({ object, camera }, self) => {
  const { skeleton } = object;
  if (!skeleton) return;
  let i = object.userData.headBone;
  if (i === undefined) { i = Math.max(skeleton.bones.findIndex((b) => b.name === 'Bip01_Head'), 0); object.userData.headBone = i; }
  const e = turn.multiplyMatrices(skeleton.bones[i].matrixWorld, skeleton.boneInverses[i]).multiply(object.bindMatrix).premultiply(camera.matrixWorldInverse).elements;
  self.value.set(e[8], e[9], e[10]).normalize();
});
const turn = new THREE.Matrix4();

/**
 * One head mesh holds skin, eyeballs, teeth and tongue, so `part` (x eye, y inside of mouth) says which is which.
 * Skin: light bleeds past the shadow edge in red, pores break up the shine, thin parts glow from behind.
 * Eyes: wet and smooth, darker under the upper lid. Mouth: dark, and darker the deeper it goes.
 */
class HeadMaterial extends THREE.MeshPhysicalNodeMaterial {
  static get type() { return 'CityHeadMaterial'; }

  constructor(src, { shine, layout, fine, scalp, tint }) {
    super({ map: src.map, roughness: 0.6, specularIntensity: 0.6, side: THREE.DoubleSide, shadowSide: THREE.BackSide });
    this.name = src.name;
    this.fine = fine;
    const part = attribute('part', 'vec4');
    this.part = part;
    this.place = uniform(new THREE.Vector3(...layout)); // eye height, mouth height, eye to eye
    this.scalp = uniform(scalp ? 1 : 0);
    this.tint = uniform(new THREE.Vector3(...tint));
    const isEye = ramp(0.5, 0.6, part.x);
    const isMouth = ramp(0.5, 0.6, part.y);
    this.masks = [isEye, isMouth];

    this.normalNode = Fn(() => {
      const smooth = normalView;
      const n = mix(normalMap(texture(src.normalMap), vec2(0.8)), smooth, isEye).normalize().toVar();
      if (!fine) return n;
      // Pores: a small bump from noise in the resting pose, so it sticks to the face. Gone before it can shimmer.
      const pore = ramp(0.62, 0.95, noise(rest.mul(900))).mul(-0.7).sub(ramp(0.6, 0.95, noise(rest.mul(1900).add(7))).mul(0.45)).add(noise(rest.mul(330)).mul(0.35)).toVar();
      const fade = ramp(0.0006, 0.0022, rest.fwidth().length()).oneMinus().mul(isEye.oneMinus()).mul(isMouth.oneMinus());
      const px = positionView.dFdx().toVar();
      const py = positionView.dFdy().toVar();
      const r1 = py.cross(n).toVar();
      const det = px.dot(r1).toVar();
      const slope = r1.mul(pore.dFdx()).add(n.cross(px).mul(pore.dFdy())).mul(det.sign()).mul(0.00008);
      return n.mul(det.abs()).sub(slope.mul(fade)).normalize();
    })();

    const r = float(0.6).add(noise(rest.mul(42)).sub(0.5).mul(0.22));
    const rough = fine ? r.add(noise(rest.mul(150)).sub(0.5).mul(0.16)).add(noise(rest.mul(420)).sub(0.5).mul(0.2)) : r;
    this.roughnessNode = mix(rough.clamp(0.4, 0.92), 0.34, eyeK.max(mouthK));
    const dry = socketK.mul(-0.65).add(1); // shiny rings round the eyes read as a pair of glasses
    this.dry = dry;
    this.shineK = property('float', 'shineK');
    this.shine = mix(texture(shine).r.mul(6).add(0.3).clamp(0.3, 1.25).mul(fine ? mix(0.7, 1.15, noise(rest.mul(230))) : 0.925), 1, eyeK);
    this.clearcoatNode = mix(this.shineK.mul(this.shineK).mul(0.045).mul(dry), 1, eyeK).mul(hairK.oneMinus()).mul(mouthK.mul(-0.7).add(1)).mul(frontFacing.select(1, 0));
    this.clearcoatRoughnessNode = float(0.32);
  }

  setupDiffuseColor(builder) {
    super.setupDiffuseColor(builder);
    const { part, place: at } = this;
    const c = diffuseColor.rgb;
    eyeK.assign(this.masks[0]);
    mouthK.assign(this.masks[1]);
    skinK.assign(eyeK.oneMinus().mul(mouthK.oneMinus()));
    c.mulAssign(mix(vec3(1), tone().mul(mix(vec3(1), vec3(1.09, 0.93, 0.9), blotch())), skinK));
    // Lips get deeper, the thin skin round the eyes less red; both fade out softly.
    const lips = vec2(rest.x.div(at.z.mul(0.46)), rest.y.sub(at.y).div(at.z.mul(0.24))).length();
    const eyes = vec2(rest.x.abs().sub(at.z.mul(0.42)).div(at.z.mul(0.62)), rest.y.sub(at.x).div(at.z.mul(0.5))).length().toVar();
    socketK.assign(skinK.mul(ramp(1.15, 0.35, eyes)));
    const red = ramp(1.75, 2.5, ratio(c.r, c.g)).mul(skinK).toVar();
    c.mulAssign(mix(vec3(1), vec3(0.84, 0.66, 0.68), red.mul(ramp(1, 0.55, lips)).mul(0.7)));
    c.mulAssign(mix(vec3(1), vec3(0.84, 1.12, 1.14), skinK.mul(ramp(1, 0.1, eyes)).mul(0.8)));
    // The photo has its own shadow painted into the socket: lift the mid-dark reds, leave lashes, brows and the lid line.
    const lum = grey(c, 0.3, 0.5, 0.2).toVar();
    const lift = ramp(0.06, 0.16, lum).mul(ramp(0.46, 0.26, lum)).mul(socketK);
    c.assign(mix(c, vec3(0.5, 0.3, 0.215).mul(lum.mul(1.2).add(0.55)), lift.mul(0.6)));
    // Bare scalp that flat hair used to cover, on the crown and at the very back, takes the hair's colour.
    const up = rest.y.sub(at.x).div(at.z);
    const bare = ramp(1.5, 1.62, up).max(ramp(-0.085, -0.1, rest.z).mul(ramp(-1.2, -1, up))).mul(ramp(0.03, 0.07, c.r)).mul(skinK).mul(this.scalp);
    c.assign(mix(c, vec3(0.022, 0.013, 0.009), bare));
    // A solid hairdo is hair, not lacquer: the dark part on top and behind loses most of its shine.
    hairK.assign(ramp(0.1, 0.05, grey(c, 0.3, 0.5, 0.2)).mul(ramp(0.75, 0.95, up).max(ramp(0.04, 0.02, rest.z))).mul(skinK).mul(this.scalp));
    c.mulAssign(mix(vec3(1), this.tint.mul(vec3(0.93, 0.9, 0.9)), skinK));
    c.mulAssign(mix(vec3(1), mix(vec3(0.12), vec3(0.95), ramp(0.02, 0.5, grey(c, 0.33, 0.33, 0.33))), eyeK));
    c.mulAssign(mix(vec3(1), vec3(0.74, 0.69, 0.62), mouthK));
    // The upper lid shades the top of the eyeball; part.z is height on the ball, -1 to 1, part.w sideways.
    c.mulAssign(mix(1, mix(0.2, 0.96, ramp(0.46, -0.02, part.z)).mul(mix(0.62, 1, ramp(0.95, 0.45, part.w.abs()))), eyeK));
    this.shineK.assign(this.shine);
  }

  setupVariants(builder) {
    super.setupVariants(builder);
    clearcoatRoughness.assign(mix(0.32, 0.035, eyeK)); // the wet eye keeps its small sharp light, however fast the ball curves
  }

  setupSpecular(builder) {
    super.setupSpecular(builder);
    const dull = hairK.mul(-0.7).add(1);
    specularColor.mulAssign(this.shineK.mul(dull));
    specularF90.mulAssign(dull);
  }

  setupLightingModel() {
    const { part } = this;
    // Light only gets into a mouth from in front of the face, never through the cheek.
    const enters = (dir) => mix(1, ramp(-0.05, 0.4, headForward.dot(dir)), mouthK);
    const diffuse = (ndl, dir) => {
      const wrap = mix(bleed(0.2, 0.115, 0.085, dir), vec3(0.5, 0.45, 0.42), socketK).mul(skinK);
      const through = positionViewDirection.dot(dir.add(normalView.mul(0.35)).normalize()).negate().clamp().pow(5);
      const back = through.mul(normalView.dot(positionViewDirection).abs().oneMinus().max(0).pow(1.5)).mul(ramp(0.15, -0.35, ndl)).mul(skinK);
      return soften(ndl, wrap).add(back.mul(vec3(0.75, 0.24, 0.13)));
    };
    // Eyes get a little light of their own, and a small bright point from beside the camera: without it dark ones are holes.
    const lamp = normalView.dot(vec3(-0.16, 0.12, 0.98));
    const after = (out) => {
      out.addAssign(diffuseColor.rgb.mul(0.24).add(ramp(0.9935, 0.998, lamp).mul(0.6)).mul(eyeK));
      out.assign(frontFacing.select(out, vec3(0.022, 0.006, 0.005)));
      // The lips shade everything behind them: the further back, the darker.
      out.mulAssign(mix(1, ramp(0.05, 1.15, part.z).oneMinus().pow(1.2).mul(1.15).add(0.12), mouthK));
      out.addAssign(vec3(0.05, 0.014, 0.012).mul(mouthK).mul(ramp(0.1, 0.75, part.z).mul(-0.75).add(1)));
      // The tongue catches a little light near the front, so an open mouth has something in it.
      out.addAssign(diffuseColor.rgb.mul(vec3(0.3, 0.2, 0.19)).mul(mouthK).mul(ramp(1.35, 1.9, ratio(diffuseColor.r, diffuseColor.g))).mul(ramp(0.15, 0.7, part.z).oneMinus()));
      out.b.assign(mix(out.b, out.b.min(out.g.mul(0.92)), mouthK)); // no blue street light in there
    };
    return new SkinLight({ coat: true, enters, diffuse, shine: this.dry, after });
  }
}

// ---------- hair ----------

/** Hair cards are drawn twice: a solid core that writes depth, then soft edges on top. */
class HairMaterial extends THREE.MeshPhysicalNodeMaterial {
  static get type() { return 'CityHairMaterial'; }

  constructor(src, soft) {
    super({ map: src.map, roughness: 0.46, specularIntensity: 0.55, side: THREE.DoubleSide, ...(soft ? { transparent: true, depthWrite: false, alphaTest: 0.03 } : { alphaTest: 0.62 }) });
    this.name = src.name;
    this.anisotropyNode = vec2(0, 0.6); // the shine is stretched along the strands
    // Alpha is lifted in small mips, or hair thins out with distance.
    const q = uv().mul(vec2(textureSize(texture(src.map), 0)));
    const mip = q.dFdx().dot(q.dFdx()).max(q.dFdy().dot(q.dFdy())).max(1).log2().mul(0.5);
    // Cards lie on top of each other: without a step outwards each one stands in the next one's shadow.
    this.receivedShadowPositionNode = positionWorld.add(normalWorldGeometry.mul(0.025));
    this.receivedShadowNode = Fn(([shadow]) => mix(0.3, 1, shadow)); // and some light always finds its way through hair
    this.opacityNode = mip.mul(0.28).add(1).min(float(1).div(diffuseColor.a.max(0.001)));
  }

  setupSpecular(builder) {
    super.setupSpecular(builder);
    // A card is flat where hair is round: seen edge-on with a lamp behind, it would flash white like a pane of glass.
    specularF90.assign(0.06);
    skinK.assign(0);
    socketK.assign(0);
  }

  setupLightingModel() { return new SkinLight({ strands: true, diffuse: (ndl) => soften(ndl, float(0.35)) }); }
}

/**
 * Short hair painted on a scalp gets real thickness: thin shells over the skin, each keeping only the strands that reach
 * that high. The photo is the height map: light strands stand up, dark roots stay down, and it tapers to nothing at the
 * hairline. The lowest quarter is left out: that close, it and the skin flicker through each other as dark cracks. All the
 * shells are one draw: the same patch of scalp again and again, a little higher each time.
 */
class ShellMaterial extends THREE.MeshStandardNodeMaterial {
  static get type() { return 'CityShellMaterial'; }

  constructor({ map, normalMap: bumps }, layout, { layers, height, dark }) {
    super({ roughness: 0.62, transparent: true, alphaTest: 0.12, normalMap: bumps });
    this.height = uniform(height);
    this.level = float(instanceIndex).add(Math.ceil(layers * 0.25)).div(layers);
    const shell = varying(this.level, 'vShell');
    const brow = uniform(layout[0] + layout[2] * 0.62);
    const isDark = uniform(dark ? 1 : 0);
    this.colorNode = Fn(() => {
      const c = texture(map).rgb.toVar();
      const lum = grey(c, 0.3, 0.55, 0.15).toVar();
      const gold = ratio(c.g, c.r);
      // Hair is yellower or much darker than the skin beside it; averaged a little, so a strand keeps its gaps.
      const wide = texture(map).bias(4).rgb.toVar();
      const low = mix(0.66, 0.56, isDark);
      const hair = ramp(low, low.add(0.14), ratio(wide.g, wide.r)).max(ramp(0.26, 0.14, grey(wide, 0.3, 0.55, 0.15)).mul(isDark))
        .mul(ramp(brow, brow.add(0.012), rest.y.add(rest.z.negate().max(0).mul(1.2))));
      const grain = noise(rest.mul(vec3(900, 500, 500))).sub(0.5).mul(0.4).mul(ramp(0.0005, 0.0018, rest.fwidth().length()).oneMinus());
      const strand = lum.mul(1.35).add(gold.sub(0.6).mul(0.5)).add(grain).clamp();
      const a = ramp(shell.sub(0.16), shell.add(0.1), strand.mul(hair));
      return vec4(c.mul(mix(mix(0.62, 0.95, ramp(0.12, 0.35, lum)), 1.08, shell)), a);
    })();
  }

  setupPosition(builder) {
    // Lifted on the resting head, before the face moves and the neck turns, so the hair goes along with both.
    positionLocal.addAssign(normalGeometry.normalize().add(vec3(0, 0.1, -0.55).mul(this.level)).mul(this.level).mul(this.height));
    return super.setupPosition(builder);
  }
}

function hairShells(mesh, photo, layout, { layers = 10, height = 0.0046, dark = true } = {}) {
  const g = mesh.geometry;
  const { position: pos, part } = g.attributes;
  const idx = g.index.array;
  const floor = layout[0] + layout[2] * 0.3;
  const hairy = (i) => pos.getY(i) > floor - (pos.getZ(i) < 0 ? 0.09 : 0) && part.getX(i) < 0.5 && part.getY(i) < 0.5;
  // Only the scalp's own points come along: every shell moves all of them through every face shape.
  const seen = new Map();
  const index = [];
  for (let t = 0; t < g.drawRange.count; t += 3) {
    if (!hairy(idx[t]) || !hairy(idx[t + 1]) || !hairy(idx[t + 2])) continue;
    for (let k = 0; k < 3; k += 1) { const i = idx[t + k]; if (!seen.has(i)) seen.set(i, seen.size); index.push(seen.get(i)); }
  }
  const pick = (a) => {
    const out = new a.array.constructor(seen.size * a.itemSize);
    for (const [from, to] of seen) for (let k = 0; k < a.itemSize; k += 1) out[to * a.itemSize + k] = a.array[from * a.itemSize + k];
    const b = new THREE.BufferAttribute(out, a.itemSize, a.normalized);
    b.name = a.name;
    return b;
  };
  const scalp = new THREE.InstancedBufferGeometry();
  scalp.instanceCount = layers + 1 - Math.ceil(layers * 0.25);
  for (const [name, a] of Object.entries(g.attributes)) if (name !== 'part') scalp.setAttribute(name, pick(a));
  for (const [name, list] of Object.entries(g.morphAttributes)) scalp.morphAttributes[name] = list.map(pick);
  scalp.morphTargetsRelative = g.morphTargetsRelative;
  scalp.setIndex(index);
  const o = twin(mesh, new ShellMaterial(photo, layout, { layers, height, dark }), scalp);
  o.name = `${mesh.name}_hair`;
  o.receiveShadow = true;
  o.renderOrder = 1;
  mesh.parent.add(o);
}

/** Lashes and loose hair share one mesh of flat cards. This keeps the lashes and gives back where the hair was. */
function onlyLashes(cards, eyes) {
  const g = cards.geometry;
  const p = g.attributes.position;
  const idx = g.index.array;
  const level = (i) => Math.abs(p.getY(i) - eyes) < 0.03;
  let front = -Infinity;
  for (let i = 0; i < p.count; i += 1) if (level(i)) front = Math.max(front, p.getZ(i));
  const keep = [];
  const hair = new Set();
  for (let t = 0; t < idx.length; t += 3) {
    const v = [idx[t], idx[t + 1], idx[t + 2]];
    if (v.every((i) => level(i) && p.getZ(i) > front - 0.025)) keep.push(...v); else v.forEach((i) => hair.add(i));
  }
  cards.geometry = g.clone();
  cards.geometry.setIndex(keep);
  return [...hair].map((i) => new THREE.Vector3().fromBufferAttribute(p, i));
}

/**
 * Cuts flat hair cards off above a height. On a short haircut their tops stand up behind the crown and show a dark side
 * when the head turns; lower down they give a soft edge. Towards the cut they sink into the scalp, so no cut end shows.
 */
function trimCards(cards, top) {
  const { index, attributes: { position: p } } = cards.geometry;
  const kept = [];
  for (let t = 0; t < index.count; t += 3) {
    const corners = [0, 1, 2].map((k) => index.getX(t + k));
    if (corners.every((i) => p.getY(i) <= top)) kept.push(...corners);
  }
  const sunk = p.clone();
  for (let i = 0; i < sunk.count; i += 1) {
    const k = Math.min(Math.max((p.getY(i) - top + 0.035) / 0.03, 0), 1) * 0.009;
    const r = Math.hypot(p.getX(i), p.getZ(i)) || 1;
    sunk.setXYZ(i, p.getX(i) * (1 - k / r), p.getY(i), p.getZ(i) * (1 - k / r));
  }
  cards.geometry = cards.geometry.clone();
  cards.geometry.setIndex(kept);
  cards.geometry.setAttribute('position', sunk);
}

/** A few fine hairs that leave a solid hairdo, so its outline is not a clean cut. Each follows the head back and down. */
function looseStrands(head, starts, { count = 70, length = 0.05, width = 0.00045, lift = 0.0035, colour = '#2a1b13' } = {}) {
  const { position: p, normal, part, skinIndex, skinWeight } = head.geometry.attributes;
  const V = THREE.Vector3;
  let seed = 7;
  const roll = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  roll();
  roll();
  const low = Math.min(...starts.map((v) => v.y)) - 0.02;
  const scalp = [];
  for (let i = 0; i < p.count; i += 1) if (p.getY(i) > low && part.getX(i) < 0.5 && part.getY(i) < 0.5) scalp.push([i, p.getX(i), p.getY(i), p.getZ(i)]);
  const nearest = (v) => { let [best, hit] = [Infinity, 0]; for (const [i, x, y, z] of scalp) { const d = (x - v.x) ** 2 + (y - v.y) ** 2 + (z - v.z) ** 2; if (d < best) { best = d; hit = i; } } return hit; };
  const out = [];
  const si = [];
  const sw = [];
  const tri = [];
  const JOINTS = 7;
  for (let k = 0; k < count; k += 1) {
    let at = starts[Math.floor(roll() * starts.length)].clone();
    at.x += (roll() - 0.5) * 0.02;
    at.z += (roll() - 0.5) * 0.02;
    const way = new V((roll() - 0.5) * 0.9, -0.5 - roll() * 0.6, -0.5 + (roll() - 0.5) * 0.7);
    const high = lift * (0.5 + roll());
    const step = (length * (0.5 + roll() * 0.7)) / JOINTS;
    const bend = (roll() - 0.5) * 0.5;
    const base = out.length / 3;
    for (let j = 0; j <= JOINTS; j += 1) {
      const i = nearest(at);
      const n = new V().fromBufferAttribute(normal, i).normalize();
      const on = at.clone().addScaledVector(n, new V().fromBufferAttribute(p, i).sub(at).dot(n));
      const go = way.clone().addScaledVector(n, -way.dot(n)).normalize();
      const side = new V().crossVectors(go, n);
      const t = j / JOINTS;
      const c = on.clone().addScaledVector(n, high * Math.sin(t * 2.3) - 0.0004);
      const w = (width * (1 - t * 0.75)) / 2;
      for (const d of [side, n]) for (const e of [-w, w]) { // two crossed ribbons, so it shows from every side
        const q = c.clone().addScaledVector(d, e);
        out.push(q.x, q.y, q.z);
        for (let b = 0; b < 4; b += 1) { si.push(skinIndex.getComponent(i, b)); sw.push(skinWeight.getComponent(i, b)); }
      }
      if (j < JOINTS) for (const o of [0, 2]) { const a = base + j * 4 + o; tri.push(a, a + 1, a + 4, a + 1, a + 5, a + 4); }
      way.addScaledVector(side, bend / JOINTS);
      at = on.addScaledVector(go, step);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(tri);
  g.computeVertexNormals();
  const m = new THREE.SkinnedMesh(g, new THREE.MeshStandardNodeMaterial({ color: colour, roughness: 0.5, side: THREE.DoubleSide }));
  m.name = `${head.name}_strands`;
  m.frustumCulled = false;
  m.receiveShadow = true;
  m.position.copy(head.position);
  m.quaternion.copy(head.quaternion);
  m.scale.copy(head.scale);
  m.bind(head.skeleton, head.bindMatrix);
  head.parent.add(m);
}

/** A second mesh on the same bones, driven by the very same list of face shapes. */
function twin(mesh, material, geometry = mesh.geometry) {
  const o = mesh.clone();
  o.geometry = geometry;
  o.material = material;
  o.morphTargetDictionary = mesh.morphTargetDictionary;
  o.morphTargetInfluences = mesh.morphTargetInfluences;
  o.castShadow = false;
  o.frustumCulled = false;
  o.bind?.(mesh.skeleton, mesh.bindMatrix);
  return o;
}

// ---------- the body ----------

/** The body mesh holds chest and hands next to clothes. Skin is found by colour: lighter and pinker than any of the clothes. */
class BodyMaterial extends THREE.MeshStandardNodeMaterial {
  static get type() { return 'CityBodyMaterial'; }

  constructor(src, { dye = null, skin = [0.3, 0.42], tint = [1, 1, 1] } = {}) {
    super();
    for (const k of ['name', 'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'metalness', 'side', 'alphaTest', 'transparent']) if (src[k] !== undefined && src[k] !== null) this[k] = src[k];
    this.color.copy(src.color);
    if (src.normalScale) this.normalScale.copy(src.normalScale);
    this.roughness = Math.max(src.roughness ?? 0.8, 0.72);
    // Settings, not code: all four people share one shader.
    this.pinkness = uniform(new THREE.Vector2(...skin));
    this.tint = uniform(new THREE.Vector3(...tint));
    this.colour = uniform(new THREE.Vector3(...(dye?.colour ?? [1, 1, 1])));
    this.dye = uniform(new THREE.Vector4(dye?.below ?? 1, dye?.amount ?? 0, dye?.base ?? 0, dye?.shine ?? 1));
  }

  setupDiffuseColor(builder) {
    super.setupDiffuseColor(builder);
    const { dye, pinkness: p } = this;
    const c = diffuseColor.rgb;
    skinK.assign(ramp(p.x, p.y, c.r).mul(ramp(1.2, 1.45, ratio(c.r, c.g))).mul(ramp(6, 4.6, ratio(c.r, c.b))));
    c.mulAssign(mix(vec3(1), tone().mul(mix(vec3(1), vec3(1.09, 0.93, 0.9), blotch())).mul(this.tint).mul(vec3(0.93, 0.9, 0.9)), skinK));
    socketK.assign(0);
    const lum = grey(c, 0.25, 0.6, 0.15).toVar();
    clothK.assign(ramp(dye.x.mul(0.75), dye.x, lum).oneMinus().mul(ramp(1.35, 1.6, ratio(c.r, c.g)).oneMinus()).mul(dye.y));
    c.assign(mix(c, this.colour.mul(lum.add(dye.z)), clothK));
  }

  setupSpecular(builder) {
    super.setupSpecular(builder);
    specularF90.mulAssign(mix(1, this.dye.w, clothK));
    specularColor.mulAssign(mix(1, this.dye.w, clothK)); // wool barely shines, or a black suit takes the colour of the lamp
  }

  setupLightingModel() {
    const after = (out) => { out.addAssign(diffuseColor.rgb.mul(vec3(0.15, 0.13, 0.115)).mul(skinK.oneMinus())); }; // cloth turned from every lamp is dark, not a hole
    return new SkinLight({ diffuse: (ndl, dir) => soften(ndl, bleed(0.2, 0.105, 0.075, dir).mul(skinK)), after });
  }
}

// ---------- the meshes ----------

/** Plain numbers out of an attribute, whatever it was packed in. */
const unpack = (a) => {
  const out = new Float32Array(a.count * a.itemSize);
  for (let i = 0; i < a.count; i += 1) for (let k = 0; k < a.itemSize; k += 1) out[i * a.itemSize + k] = a.getComponent(i, k);
  return out;
};

/** Splits every triangle in four and rounds it (Phong tessellation), carrying weights and all face shapes along. */
function smoothMesh(g, amount = 1) {
  const idx = g.index.array;
  const old = g.attributes.position.count;
  const pos = unpack(g.attributes.position);
  const nor = unpack(g.attributes.normal);
  // Points split by a seam in the picture must move together, so points in one place share one number and one normal.
  const places = new Map();
  const spot = new Int32Array(old);
  const N = new Float32Array(old * 3);
  for (let i = 0; i < old; i += 1) {
    const key = `${Math.round(pos[i * 3] * 1e6)},${Math.round(pos[i * 3 + 1] * 1e6)},${Math.round(pos[i * 3 + 2] * 1e6)}`;
    if (!places.has(key)) places.set(key, places.size);
    spot[i] = places.get(key);
    for (let k = 0; k < 3; k += 1) N[spot[i] * 3 + k] += nor[i * 3 + k];
  }
  for (let i = 0; i < places.size; i += 1) {
    const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1;
    for (let k = 0; k < 3; k += 1) N[i * 3 + k] /= l;
  }
  const pair = (a, b) => (a < b ? a * 1e6 + b : b * 1e6 + a);
  const uses = new Map();
  const mids = new Map();
  const pairs = [];
  const tri = [];
  const mid = (a, b) => {
    const k = pair(a, b);
    if (!mids.has(k)) { mids.set(k, old + pairs.length); pairs.push([a, b]); }
    return mids.get(k);
  };
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
    for (const [p, q] of [[a, b], [b, c], [c, a]]) { const k = pair(spot[p], spot[q]); uses.set(k, (uses.get(k) || 0) + 1); }
    const [ab, bc, ca] = [mid(a, b), mid(b, c), mid(c, a)];
    tri.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  const total = old + pairs.length;
  const grow = (attr) => {
    const s = attr.itemSize;
    const out = new Float32Array(total * s);
    out.set(unpack(attr));
    pairs.forEach(([a, b], p) => { for (let k = 0; k < s; k += 1) out[(old + p) * s + k] = (out[a * s + k] + out[b * s + k]) / 2; });
    const grown = new THREE.BufferAttribute(out, s);
    grown.name = attr.name;
    return grown;
  };
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) if (name !== 'skinIndex' && name !== 'skinWeight') out.setAttribute(name, grow(a));
  const round = out.attributes.position.array;
  pairs.forEach(([a, b], p) => {
    const [na, nb] = [spot[a] * 3, spot[b] * 3];
    const flat = N[na] * N[nb] + N[na + 1] * N[nb + 1] + N[na + 2] * N[nb + 2];
    if (uses.get(pair(spot[a], spot[b])) === 1) return;
    const w = amount * Math.max(0, Math.min(1, (flat - 0.35) / 0.35)); // leaves sharp edges (lid rims, lips) alone
    const o = (old + p) * 3;
    const m = [round[o], round[o + 1], round[o + 2]];
    let [da, db] = [0, 0];
    for (let k = 0; k < 3; k += 1) { da += (m[k] - pos[a * 3 + k]) * N[na + k]; db += (m[k] - pos[b * 3 + k]) * N[nb + k]; }
    for (let k = 0; k < 3; k += 1) round[o + k] = m[k] - ((da * N[na + k] + db * N[nb + k]) / 2) * w;
  });
  const si = new Uint16Array(total * 4);
  const sw = new Float32Array(total * 4);
  si.set(unpack(g.attributes.skinIndex));
  sw.set(unpack(g.attributes.skinWeight));
  pairs.forEach(([a, b], p) => {
    const w = new Map();
    for (const v of [a, b]) for (let k = 0; k < 4; k += 1) { const j = si[v * 4 + k]; w.set(j, (w.get(j) || 0) + sw[v * 4 + k]); }
    const top = [...w].sort((x, y) => y[1] - x[1]).slice(0, 4);
    const sum = top.reduce((x, y) => x + y[1], 0) || 1;
    top.forEach(([j, v], k) => { si[(old + p) * 4 + k] = j; sw[(old + p) * 4 + k] = v / sum; });
  });
  out.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  out.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  // Behind the fine triangles lie the old ones, which use the same points: shadows are drawn with those (see castPlainly).
  out.setIndex(tri.concat(Array.from(idx)));
  out.setDrawRange(0, tri.length);
  for (const [name, list] of Object.entries(g.morphAttributes)) out.morphAttributes[name] = list.map(grow);
  out.morphTargetsRelative = g.morphTargetsRelative;
  return out;
}

/** A shadow is too soft to show the rounding, and drawing it with a quarter of the points saves half its cost. */
function castPlainly(mesh) {
  const { index, drawRange: { count: fine } } = mesh.geometry;
  mesh.onBeforeShadow = () => mesh.geometry.setDrawRange(fine, index.count - fine);
  mesh.onAfterShadow = () => mesh.geometry.setDrawRange(0, fine);
}

/** Which points are eyeball, and which are inside the mouth. Eyes hang on an eye bone; the mouth has its own corner of the picture. */
function markParts(mesh) {
  const g = mesh.geometry;
  const { position: pos, uv: at, skinIndex, skinWeight } = g.attributes;
  const part = new Float32Array(pos.count * 4);
  const bones = mesh.skeleton.bones.map((b) => b.name);
  const corner = [];
  const eyes = { Bip01_LEye: [], Bip01_REye: [] };
  for (let i = 0; i < pos.count; i += 1) {
    let best = 0;
    let name = '';
    for (let k = 0; k < 4; k += 1) { const w = skinWeight.getComponent(i, k); if (w > best) { best = w; name = bones[skinIndex.getComponent(i, k)]; } }
    if (eyes[name]) { eyes[name].push(i); part[i * 4] = 1; } else if (at.getX(i) < 0.222 && at.getY(i) > 0.618) corner.push(i);
  }
  for (const list of Object.values(eyes)) for (const [k, slot] of [[1, 2], [0, 3]]) { // height on the ball, then sideways
    const v = list.map((i) => pos.getComponent(i, k));
    const [lo, hi] = [Math.min(...v), Math.max(...v)];
    list.forEach((i, n) => { part[i * 4 + slot] = (v[n] - (lo + hi) / 2) / ((hi - lo) / 2); });
  }
  // Bits of scalp and neck borrow that corner too: a mouth is below the eyes, in the front half of the head.
  const brow = eyes.Bip01_LEye.reduce((t, i) => t + pos.getY(i), 0) / eyes.Bip01_LEye.length;
  const inside = corner.filter((i) => pos.getZ(i) > 0 && pos.getY(i) < brow);
  for (const i of inside) part[i * 4 + 1] = 1;
  const depth = inside.map((i) => pos.getZ(i));
  const [near, far] = [Math.max(...depth), Math.min(...depth)];
  inside.forEach((i, n) => { part[i * 4 + 2] = (near - depth[n]) / (near - far); });
  // Face shapes must not dent the eyeballs: they only turn, on their bones.
  for (const a of g.morphAttributes.position || []) for (const list of Object.values(eyes)) for (const i of list) a.setXYZ(i, 0, 0, 0);
  g.setAttribute('part', new THREE.BufferAttribute(part, 4));
  const mean = (list, k) => list.reduce((t, i) => t + pos.getComponent(i, k), 0) / (list.length || 1);
  const front = inside.filter((i) => pos.getZ(i) > near - (near - far) * 0.3);
  return [mean(eyes.Bip01_LEye, 1), mean(front, 1), Math.abs(mean(eyes.Bip01_LEye, 0) - mean(eyes.Bip01_REye, 0))];
}

/** Pulls the body's neckline onto the head's. Each was rounded by itself, which leaves gaps of a tenth of a millimetre. */
function joinNeck(head, body, near = 0.0008) {
  const place = (m, i, v) => m.localToWorld(m.getVertexPosition(i, v));
  const cell = (x) => Math.round(x / 0.002);
  const key = (x, y, z) => (x + 5000) * 1e8 + (y + 5000) * 1e4 + z + 5000;
  const grid = new Map();
  const box = new THREE.Box3();
  const points = Array.from({ length: head.geometry.attributes.position.count }, (_, i) => {
    const v = place(head, i, new THREE.Vector3());
    const k = key(cell(v.x), cell(v.y), cell(v.z));
    if (grid.has(k)) grid.get(k).push(v); else grid.set(k, [v]);
    box.expandByPoint(v);
    return v;
  });
  if (!points.length) return;
  box.expandByScalar(near);
  const pos = body.geometry.attributes.position;
  const w = new THREE.Vector3();
  const at = (i, x, y, z) => body.localToWorld(body.applyBoneTransform(i, new THREE.Vector3(x, y, z)));
  for (let i = 0; i < pos.count; i += 1) {
    if (!box.containsPoint(place(body, i, w))) continue;
    let best = near;
    let hit = null;
    for (let a = -1; a < 2; a += 1) for (let b = -1; b < 2; b += 1) for (let c = -1; c < 2; c += 1) {
      for (const v of grid.get(key(cell(w.x) + a, cell(w.y) + b, cell(w.z) + c)) || []) { const r = v.distanceTo(w); if (r < best) { best = r; hit = v; } }
    }
    if (!hit) continue;
    // The point's own transform, read off four points, then turned round.
    const o = at(i, 0, 0, 0);
    const back = new THREE.Matrix4().makeBasis(at(i, 1, 0, 0).sub(o), at(i, 0, 1, 0).sub(o), at(i, 0, 0, 1).sub(o)).setPosition(o).invert();
    pos.setXYZ(i, ...hit.clone().applyMatrix4(back));
  }
}

const picture = async (url, colour) => {
  const t = await new THREE.TextureLoader().loadAsync(url);
  t.flipY = false;
  t.anisotropy = 8;
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

/**
 * Gives a loaded character its look. Everything in `look` is optional and differs per person (see CAST):
 * sharp: { color, normal, shine } picture addresses for a finer face. cropped: { height, dark } gives short, painted hair
 * real thickness. dye: { colour, below, amount, base, shine } recolours the darker cloth; base gives near-black cloth a
 * colour to show, shine (0 to 1) dulls it. strands: { count, length, width, lift, colour } swaps the flat hair of a solid
 * hairdo for fine loose ones; lashes stay. tint: takes some red out of a ruddy photo. skin: [low, high] red level where bare skin on the body starts.
 * quality: 'high', or 'low' for weaker machines and people far away: no hair shells, no pores, bodies not rounded.
 */
export async function upgrade(root, { sharp = null, cropped = null, strands = null, trim = null, dye = null, skin, tint = [1, 1, 1] } = {}, { quality = 'high' } = {}) {
  const fine = quality !== 'low';
  const meshes = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  root.updateMatrixWorld(true);
  const end = (o, name) => (o.material.name || '').endsWith(name);
  const [head, body] = ['_head', '_body'].map((name) => meshes.find((o) => end(o, name)));
  const reshape = (o, amount) => { o.geometry = smoothMesh(o.geometry, amount); castPlainly(o); };
  let eyes = 0;
  let starts = null;
  for (const o of [head, ...meshes.filter((m) => m !== head)].filter(Boolean)) { // the head first: it says where the eyes are
    const src = o.material;
    if (src.map) src.map.anisotropy = 8;
    o.castShadow = true;
    o.receiveShadow = true;
    o.frustumCulled = false; // the box round a resting body is not where a moving one is
    if (end(o, '_head')) {
      const layout = markParts(o);
      eyes = layout[0];
      reshape(o, 1);
      let shine;
      if (sharp) [src.map, src.normalMap, shine] = await Promise.all([picture(sharp.color, true), picture(sharp.normal), picture(sharp.shine)]);
      else { shine = new THREE.DataTexture(new Uint8Array([20, 20, 20, 255]), 1, 1); shine.needsUpdate = true; }
      o.material = new HeadMaterial(src, { shine, layout, fine, scalp: Boolean(strands && fine), tint });
      if (cropped && fine) hairShells(o, src, layout, cropped);
    } else if (end(o, '_opacity')) {
      if (strands && fine) starts = onlyLashes(o, eyes);
      if (trim) trimCards(o, trim);
      o.material = new HairMaterial(src, false);
      const edge = twin(o, new HairMaterial(src, true));
      edge.name = `${o.name}_soft`;
      edge.renderOrder = 2;
      o.parent.add(edge);
    } else {
      if (o.isSkinnedMesh && fine) reshape(o, 0.9);
      o.material = new BodyMaterial(src, { dye, skin, tint });
    }
  }
  if (head && body) joinNeck(head, body);
  if (head && starts) looseStrands(head, starts, strands);
}
