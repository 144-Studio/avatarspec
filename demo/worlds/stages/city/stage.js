// A street corner at night, just after rain. A stage is only a place and its light: who stands in it comes from
// elsewhere. It is a set, built for the cameras in ../../cuts.js; from anywhere else you would see where it ends.

import * as THREE from '../../vendor/three.webgpu.js';
import { attribute, context, faceDirection, lights as lit, mix, reflector, texture, uv, vec2, vec3 } from '../../vendor/three.tsl.js';
import { mergeGeometries } from '../../vendor/BufferGeometryUtils.js';
import { random } from '../../runtime/math.js';
import { createKit } from './kit.js';
import { createAir, createGround, createSurfaces, loadTextures } from './surfaces.js';
import { LAMPS, buildStreet, groundShapes } from './street.js';
import { buildShop } from './shop.js';

const QUALITY = {
  high: { mirror: 0.4, taps: 5, shadow: 2048, second: 1024, sharp: 8, glass: 512, spill: true, lens: true },
  low: { mirror: 0.25, taps: 3, shadow: 1024, second: 512, sharp: 2, glass: 256, spill: false, lens: false },
};

/** Resolves when the pictures it needs are there. `quality`: 'high', or 'low' for weaker machines. */
export async function createCityStage(place, { quality = 'high' } = {}) {
  const q = QUALITY[quality] || QUALITY.high;
  const scene = new THREE.Scene();
  const rand = random(2114);
  const tex = await loadTextures(q.sharp);

  // What the glass reflects: one picture of the street, taken from in front of the shop when the stage starts.
  const around = new THREE.CubeRenderTarget(q.glass, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const surfaces = createSurfaces(tex, { glass: around.texture });
  const tint = attribute('color', 'vec3');
  const cloth = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.6 });
  const soiled = texture(tex.noise, uv().mul(vec2(0.35, 0.21))).b.mul(0.75).add(texture(tex.noise, uv().mul(1.3)).g.mul(0.35)).add(0.12);
  cloth.colorNode = tint.mul(soiled);
  cloth.emissiveNode = tint.mul(soiled).mul(mix(0.1, 0.55, faceDirection.lessThan(0).select(1, 0))).mul(vec3(1, 0.62, 0.32)); // the shop's light comes through it
  const leaf = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.52 });
  leaf.colorNode = tint;

  const kit = createKit(rand);
  buildStreet(kit, rand);
  buildShop(kit, rand);
  const set = new THREE.Group();
  set.name = 'street';
  const [front, step] = [surfaces.paint.clone(), surfaces.stone.clone()];
  const meshes = kit.meshes({ ...surfaces, front, step, glass: surfaces.shopGlass, cloth, leaf });
  for (const [name, mesh] of meshes) {
    const solid = !/^(pane|inside|lamp|glass)/.test(name);
    mesh.castShadow = solid && !name.includes(':far') && name !== 'leaf';
    mesh.receiveShadow = solid;
    mesh.matrixAutoUpdate = false;
    set.add(mesh);
  }
  scene.add(set);

  // ---------- the wet ground ----------

  const mirror = reflector({ resolutionScale: q.mirror, generateMipmaps: true, bounces: false });
  mirror.target.rotateX(-Math.PI / 2);
  scene.add(mirror.target);
  const wet = createGround(tex, mirror, { taps: q.taps });
  const shapes = groundShapes();
  for (const g of shapes.paving) { // turned to face up
    const i = g.index.array;
    for (let k = 0; k < i.length; k += 3) [i[k], i[k + 1]] = [i[k + 1], i[k]];
    const n = g.attributes.normal;
    for (let k = 0; k < n.count; k += 1) n.setXYZ(k, 0, 1, 0);
  }
  const ground = new THREE.Group();
  ground.name = 'ground';
  ground.add(new THREE.Mesh(shapes.road, wet.road), new THREE.Mesh(mergeGeometries(shapes.paving), wet.paving));
  for (const m of ground.children) m.receiveShadow = true;
  scene.add(ground);

  // ---------- air and light ----------

  const air = createAir(LAMPS);
  scene.backgroundNode = air.background;
  scene.fogNode = air.fog;

  const spot = (hex, power, from, to, { angle, soft = 1, reach = 0, size = 0, near = 0.5, far = 14, blur = 3 }) => {
    const light = new THREE.SpotLight(hex, power, reach, angle, soft, 2);
    light.position.set(...from);
    light.target.position.set(...to);
    if (size) {
      light.castShadow = true;
      light.shadow.mapSize.set(size, size);
      Object.assign(light.shadow.camera, { near, far });
      light.shadow.bias = -0.0006;
      light.shadow.normalBias = 0.02;
      light.shadow.radius = blur;
    }
    scene.add(light, light.target);
    return light;
  };
  // The key: a tall lamp across the front road, over the audience's right shoulder. Never in the picture.
  const key = spot('#fff0de', 430, [4.4, 4.9, 6.6], [-0.3, 1.1, -0.2], { angle: 0.52, size: q.shadow, near: 2, far: 13 });
  // The street lamp behind them: an edge of light on hair and shoulders.
  const rim = spot('#ffd2a0', 260, [2.72, 3.55, -5.6], [0, 0.9, 0.4], { angle: 0.75, size: q.second, near: 0.9, far: 12 });
  // The shop, through its windows: warm from the left and behind, and window shapes on the wet paving. The low setting
  // leaves it out: a light behind people has to cast shadows, and every shadow draws everybody again.
  const shop = q.spill && spot('#ffb067', 300, [-4.3, 2.9, -7.3], [-1.2, 0.2, 1.2], { angle: 0.72, size: q.second, near: 2.2, far: 14, blur: 5 });
  // Cool light from the open sky over the road fills the shadows from the audience's left.
  const fill = new THREE.DirectionalLight('#93b8d8', 0.8);
  fill.position.set(-5, 4, 8);
  const sky = new THREE.HemisphereLight('#5f8aa6', '#5a4230', 0.8);
  // Another lamp across the junction lights the crossing and the houses to the east. It does not reach the people.
  const across = spot('#ffdcb4', 420, [13.5, 6, 6.5], [9, 0, -5], { angle: 0.62 });
  scene.add(fill, sky);
  // Warm light as if from the shop window, on whoever stands at the kerb. A shot asks for it (../../cuts.js); otherwise it is off.
  const glow = spot('#ffbe82', 0, [-3.6, 2.1, 2.9], [-0.7, 0.75, 1.5], { angle: 0.32 });
  // From inside, the shop's light only grazes the edges of its own woodwork, thinner than its shadows can draw: that
  // would leave rows of bright dashes. So it does not light the shopfront, nor the leaves below it.
  if (shop) front.lightsNode = step.lightsNode = leaf.lightsNode = lit([key, rim, across, fill, sky]);
  const lights = { key, rim, shop, fill, sky, glow };

  // The mirror is drawn inside the picture's own frame. It must not use the picture's soft corner shade, which belongs
  // to other pixels, and it can use the shadows as they were a moment ago.
  const plain = context({});
  const base = mirror.reflector;
  const reflect = base.updateBefore.bind(base);
  let drawn = 0;
  base.updateBefore = (frame) => {
    const { renderer } = frame;
    const own = renderer.contextNode;
    const cast = [key, rim, shop].filter(Boolean);
    renderer.contextNode = plain;
    ground.visible = false;
    if (drawn > 2) for (const l of cast) l.shadow.autoUpdate = false;
    try { return reflect(frame); } finally {
      drawn += 1;
      for (const l of cast) l.shadow.autoUpdate = true;
      ground.visible = true;
      renderer.contextNode = own;
    }
  };

  /** Photographs the street once, for the glass and for the soft light everything gets from all sides. `rehearse`: see view.js. */
  async function environment(renderer, rehearse) {
    const others = scene.children.filter((o) => o.visible && !o.isLight && o !== set);
    for (const o of others) o.visible = false;
    const stand = new THREE.Mesh(new THREE.PlaneGeometry(60, 80).rotateX(-Math.PI / 2).translate(0, -0.05, -27), new THREE.MeshStandardNodeMaterial({ color: '#17181a', roughness: 0.5 }));
    scene.add(stand);
    const panes = [...meshes].filter(([name]) => name.startsWith('pane')).map(([, m]) => m);
    for (const m of panes) m.material = surfaces.paneOnly;
    meshes.get('glass').visible = meshes.get('lamp:signal').visible = false; // a red light in the door would draw the eye
    const eye = new THREE.CubeCamera(0.2, 90, around);
    eye.position.set(-0.6, 1.9, 0.6);
    scene.add(eye);
    const tone = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    let soft = null;
    const photograph = () => { eye.update(renderer, scene); soft = pmrem.fromCubemap(around.texture, soft); };
    await rehearse(photograph);
    photograph();
    scene.environment = soft.texture;
    scene.environmentIntensity = 1.15;
    pmrem.dispose();
    renderer.toneMapping = tone;
    scene.remove(eye, stand);
    stand.geometry.dispose();
    stand.material.dispose();
    for (const m of panes) m.material = surfaces.pane;
    meshes.get('glass').visible = meshes.get('lamp:signal').visible = true;
    for (const o of others) o.visible = true;
  }

  return {
    scene, sun: key, lights, environment, place,
    exposure: 1,
    // How the camera finishes the picture (view.js). The page sets `focus` to the distance of whoever the shot is about.
    finish: { bloom: { strength: 0.16, radius: 0.55, threshold: 0.9 }, focus: null, aperture: q.lens ? 2.4 : null, occlusion: q.lens && 8 },
    camera: { fov: 26, near: 0.3, far: 95 },
    /** The only thing that moves by itself: rings in the puddles by the kerb where drops still fall. Left out, all is still. */
    update(time) { wet.clock.value = time % 3600; },
  };
}
