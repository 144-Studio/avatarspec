// The only file in the 3D demo that touches three.js and three-vrm. Everything library-specific lives here, behind
// createStage(); site/assets/package/body.js drives it by state, mood and event names and never imports a library.
//
// Poses and motion come from clips.json through clips.js. A change of state, mood, event or walk
// never rebuilds the scene and never snaps: the difference between the old and the new pose decays over about
// 200 ms, 150 ms under reduced motion (SPEC §8.2). Under reduced motion every state holds its pose: no breathing,
// no blink, no mouth cycle, no events, no walk.

import * as THREE from './vendor/three.module.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from './vendor/three-vrm.module.min.js';
import { clipFor, motionAt, poseOf } from './clips.js';
import { fetchModel } from './fetch-model.js';

const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'leftShoulder', 'rightShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm',
  'rightLowerArm', 'rightHand', 'leftUpperLeg', 'leftLowerLeg', 'rightUpperLeg', 'rightLowerLeg'];

// A walking body plays locomotion.walk; a state other than idle keeps its upper body on top (SCENE §5).
const LEGS = ['hips', 'leftUpperLeg', 'leftLowerLeg', 'rightUpperLeg', 'rightLowerLeg'];

// Walk demo: a circle that starts and ends where the character stands. Locomotion follows the measured speed,
// with a gap between the start and stop thresholds so it cannot flicker.
const WALK = { radius: 0.75, start: 0.2, stop: 0.1 };

const CARD_FADE = 150; // ms to cross-fade the card between two faces (SPEC §8.2: at most 200, or 150 under reduced motion)

// A soft round contact shadow, drawn once to a canvas (no image file, no network).
function shadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function contactShadow(tex, radius, opacity) {
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.002;
  return mesh;
}

function roundedSquare(size, r) {
  const s = new THREE.Shape();
  s.moveTo(r, 0);
  s.lineTo(size - r, 0);
  s.absarc(size - r, r, r, -Math.PI / 2, 0);
  s.lineTo(size, size - r);
  s.absarc(size - r, size - r, r, 0, Math.PI / 2);
  s.lineTo(r, size);
  s.absarc(r, size - r, r, Math.PI / 2, Math.PI);
  s.lineTo(0, r);
  s.absarc(r, r, r, Math.PI, Math.PI * 1.5);
  return s;
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} opts
 * @param {string} opts.modelUrl
 * @param {string} [opts.integrity] the model's sha256 from the manifest. Required, except in manual mode: the tool that
 *   draws the fallbacks also writes that hash, so it has to load a model the manifest does not match yet.
 * @param {object} opts.body the package's body block: clips and expressions
 * @param {object} opts.clips the clip source, clips.json
 * @param {string | null} opts.ground background colour, or null for a transparent one
 * @param {boolean} [opts.reducedMotion]
 * @param {boolean} [opts.dark]
 * @param {{ height: number, ground: string, src: (face: string) => string }} [opts.card] a 2D package to
 *   show as a billboard (SPEC §6.4); a face is a state, or a mood while idle
 * @param {boolean} [opts.manual] no clock and no loop: the caller draws exact frames with drawAt()
 * @param {{ size: number, y: number }} [opts.framing] view size and centre, as fractions of the model's height
 */
export async function createStage(canvas, opts) {
  if (!opts.integrity && !opts.manual) throw new Error('the manifest has no hash for the model');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: opts.ground === null, preserveDrawingBuffer: !!opts.manual });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(opts.manual ? 1 : Math.min(window.devicePixelRatio || 1, 2));

  const scene = new THREE.Scene();
  // A soft key from the upper left, a low fill, and a faint rim from behind so the visor and chest panel separate.
  const hemi = new THREE.HemisphereLight(0xffffff, 0xd8d4cc, 1.1);
  const key = new THREE.DirectionalLight(0xffffff, 1.7);
  key.position.set(-1.6, 2.4, 1.8);
  const rim = new THREE.DirectionalLight(0xffffff, 0.7);
  rim.position.set(0.8, 1.8, -2.4);
  scene.add(hemi, key, rim);
  const LIGHTS = [[hemi, 1.1], [key, 1.7], [rim, 0.7]];

  const camera = new THREE.PerspectiveCamera(24, 1, 0.05, 60);
  const tex = shadowTexture();

  // A model file can name outside images and buffers, and GLTFLoader would fetch them. Refuse every URL except the
  // blob: ones it makes for images inside the file, so this holds on a page with a looser CSP too.
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    if (!url.startsWith('blob:')) throw new Error('the model names a file outside itself');
    return url;
  });
  const loader = new GLTFLoader(manager);
  loader.register((parser) => {
    // GLTFLoader decodes embedded images with fetch(blob:) by default, which the page's connect-src refuses.
    // Decode them through an <img> instead, which img-src blob: allows, so the CSP stays as it is.
    const tl = new THREE.TextureLoader(parser.options.manager);
    tl.setPriority(parser.options.priority);
    tl.setCache(parser.options.cache);
    tl.setCrossOrigin(parser.options.crossOrigin);
    tl.setWithCredentials(parser.options.withCredentials);
    tl.setRequestHeader(parser.options.requestHeader);
    parser.textureLoader = tl;
    return new VRMLoaderPlugin(parser);
  });
  // Fetch the whole model first, then parse the bytes; the manager above stops any further fetch.
  const gltf = await loader.parseAsync(await fetchModel(opts.modelUrl, { integrity: opts.integrity ?? null }), '');
  const vrm = gltf.userData.vrm;
  if (!vrm) throw new Error('not a VRM file');
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  VRMUtils.rotateVRM0(vrm); // VRM 0.x faces -Z; turn it to face the camera
  vrm.scene.traverse((o) => { o.frustumCulled = false; });

  const actor = new THREE.Group();
  actor.add(vrm.scene);
  scene.add(actor);

  // Stand it as tall as a default card (SPEC §6.4), so a 3D body and a 2D package share the scene as equals.
  const height = 1.6;
  const box = new THREE.Box3().setFromObject(vrm.scene);
  vrm.scene.scale.multiplyScalar(height / (box.max.y - box.min.y));
  const shadow = contactShadow(tex, height * 0.32, 0.22);
  actor.add(shadow);

  const em = vrm.expressionManager;
  const presets = em ? Object.keys(em.expressionMap) : [];
  const setExpr = (n, v) => { if (presets.includes(n)) em.setValue(n, v); };

  // Model numbers the budget table (SPEC §8.4) is checked against.
  let triangles = 0, skinned = 0;
  const materials = new Set();
  vrm.scene.traverse((o) => {
    if (o.isSkinnedMesh) skinned++;
    if (o.isMesh) {
      const g = o.geometry;
      triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => materials.add(m));
    }
  });

  const nodes = Object.fromEntries(BONES.map((b) => [b, vrm.humanoid.getNormalizedBoneNode(b)]));
  // Clips are written for VRM 1.0, whose bodies face +z. A VRM 0.x body faces -z: the same turn has x and z negated.
  const facing = vrm.meta.metaVersion === '0' ? -1 : 1;
  const clip = (name) => clipFor(opts.body, opts.clips, name);
  const idleClip = clip('idle');
  const expressions = opts.body.expressions || {};

  let state = 'idle', mood = null, event = null;
  let reduced = !!opts.reducedMotion;
  let clock = 0, stateAt = 0, eventAt = 0; // seconds
  let wantWalk = false, walking = false, speed = 0, lap = 0, stride = 0, turn = 0;
  let lightScale = 1;
  let spin = 0; // a turn from outside, on top of the way it faces, in radians
  let spoken = null; // mouth shapes from outside, in place of the state's own
  let roamer = null; // where somebody steers it, in place of the circle and the spin

  // ---------- pose ----------

  // The whole pose for this moment: { bones, blink, mouth, mouthWeight, lift, light }.
  function sample() {
    const main = (state === 'idle' && mood && clip(mood)) || clip(state) || idleClip;
    const pose = poseOf(opts.clips, main);
    const still = { bones: {}, blink: 0, mouth: null, mouthWeight: 0, lift: 0 };
    const m = reduced ? still : motionAt(main, clock - stateAt);
    const out = { ...m, light: main.light ?? 1, bones: {} };
    const walk = walking && !reduced ? motionAt(clip('locomotion.walk'), stride) : null;
    const ev = event && !reduced ? clip(event) : null;
    const evMotion = ev && motionAt(ev, clock - eventAt);
    for (const b of BONES) {
      let base = pose[b] || [0, 0, 0], add = m.bones[b];
      if (walk && (state === 'idle' || LEGS.includes(b)) && walk.bones[b]) add = walk.bones[b];
      if (ev && (ev.pose[b] || evMotion.bones[b])) { base = ev.pose[b] || base; add = evMotion.bones[b]; }
      out.bones[b] = add ? [base[0] + add[0], base[1] + add[1], base[2] + add[2]] : [...base];
    }
    out.lift = (walk ? walk.lift : 0) + (evMotion ? evMotion.lift : 0);
    return out;
  }

  const shown = sample().bones; // what is on screen
  const offset = Object.fromEntries(BONES.map((b) => [b, [0, 0, 0]])); // old pose minus new pose, decaying to zero

  // Make a change without a snap: keep what is on screen and let the difference fade.
  function change(fn) {
    fn();
    const next = sample().bones;
    for (const b of BONES) for (let i = 0; i < 3; i++) offset[b][i] = shown[b][i] - next[b][i];
  }

  function apply(p, keep) {
    for (const b of BONES) {
      for (let i = 0; i < 3; i++) {
        offset[b][i] *= keep;
        shown[b][i] = p.bones[b][i] + offset[b][i];
      }
      if (nodes[b]) nodes[b].rotation.set(shown[b][0] * facing, shown[b][1], shown[b][2] * facing);
    }
    for (const n of presets) setExpr(n, 0);
    if (spoken) for (const [n, w] of Object.entries(spoken)) setExpr(n, w);
    else if (p.mouth) setExpr(p.mouth, p.mouthWeight);
    const face = state === 'idle' && mood ? mood : state;
    if (Object.hasOwn(expressions, face)) for (const [n, w] of expressions[face]) setExpr(n, w);
    if (p.blink > 0) setExpr('blink', p.blink);
    actor.position.y = p.lift * height;
    shadow.position.y = 0.002 - actor.position.y; // the shadow stays on the ground
    lightScale = p.light + (lightScale - p.light) * keep;
    for (const [light, base] of LIGHTS) light.intensity = base * lightScale;
  }

  // ---------- walk ----------

  function step(dt) {
    if (roamer) {
      const { x, z, facing: way, speed: pace, moving } = roamer.step(dt, canvas.clientWidth / canvas.clientHeight, reduced);
      if (moving !== walking) change(() => { if (moving) stride = 0; walking = moving; });
      stride += (dt * pace) / clip('locomotion.walk').speed; // feet keep pace with the ground
      actor.position.x = x;
      actor.position.z = z;
      actor.rotation.y = way;
      return;
    }
    const goal = wantWalk && !reduced && state !== 'offline' ? clip('locomotion.walk').speed : 0;
    speed += (goal - speed) * (1 - Math.exp(-dt / 0.15));
    if (goal === 0 && speed < 0.01) speed = 0;
    lap += (speed * dt) / WALK.radius;
    const [x, z] = [actor.position.x, actor.position.z];
    actor.position.x = (Math.cos(lap) - 1) * WALK.radius; // toward the viewer first, on the side away from the card
    actor.position.z = Math.sin(lap) * WALK.radius;
    const vx = (actor.position.x - x) / dt, vz = (actor.position.z - z) / dt; // the velocity a scene would send
    const v = Math.hypot(vx, vz);
    if (!walking && v > WALK.start) change(() => { walking = true; stride = 0; });
    else if (walking && v < WALK.stop) change(() => { walking = false; });
    stride += (dt * speed) / clip('locomotion.walk').speed; // feet keep pace with the ground
    // Face the way it moves, and the viewer when it stops.
    const face = walking ? Math.atan2(vx, vz) : 0;
    const d = Math.atan2(Math.sin(face - turn), Math.cos(face - turn));
    turn += d * (reduced ? 1 : 1 - Math.exp(-dt / 0.12));
    actor.rotation.y = turn + spin;
  }

  // ---------- 2D package as a card ----------

  let card = null, cardWanted = '';
  const cardImages = new Map(); // face -> <img>: same origin, no script, no DOM
  function cardImage(face) {
    let img = cardImages.get(face);
    if (!img) {
      img = new Image();
      img.onerror = () => cardImages.delete(face); // the next change to this face asks again
      img.src = opts.card.src(face);
      cardImages.set(face, img);
    }
    return img;
  }

  function showCard(on) {
    if (!opts.card) return;
    const appearing = on && !card?.group.visible;
    if (!card) {
      const h = opts.card.height, px = 512;
      const face = document.createElement('canvas');
      face.width = face.height = px;
      const map = new THREE.CanvasTexture(face);
      map.colorSpace = THREE.SRGBColorSpace;
      map.repeat.set(1 / h, 1 / h); // ShapeGeometry's texture coordinates are its own x and y
      // Rounded in geometry, so the card is opaque and its corners have no alpha fringe.
      const quad = new THREE.Mesh(new THREE.ShapeGeometry(roundedSquare(h, h * 0.12)), new THREE.MeshBasicMaterial({ map, toneMapped: false }));
      quad.position.set(-h / 2, 0.03, 0);
      const under = contactShadow(tex, h * 0.4, shadow.material.opacity);
      card = { group: new THREE.Group(), face, map, under, before: document.createElement('canvas'), shown: null, fade: null };
      card.before.width = card.before.height = px;
      card.group.add(quad, under);
      card.group.position.set(height * 0.56 + h * 0.5, 0, 0);
      scene.add(card.group);
    }
    card.group.visible = on;
    if (appearing) card.shown = card.fade = null; // it comes up with the right face, not a fade from an old one
    paintCard();
  }

  function paintCard() {
    if (!card || !card.group.visible) return;
    const face = state === 'idle' && mood ? mood : state;
    cardWanted = face;
    const img = cardImage(face);
    img.decode().then(() => {
      if (cardWanted !== face || card.shown === face) return;
      if (card.shown === null) return drawCard(img, face, 1);
      // Fade from exactly what is up now, so a change in the middle of a fade does not jump.
      card.before.getContext('2d').drawImage(card.face, 0, 0);
      card.fade = { img, start: performance.now() };
      card.shown = face;
    }, () => {}); // a missing image leaves the last face up
  }

  // The new face at `k` of full strength over the one before it. Both are opaque, so the card never thins out.
  function drawCard(img, face, k) {
    const c = card.face.getContext('2d'), n = card.face.width;
    if (k < 1) {
      c.globalAlpha = 1;
      c.drawImage(card.before, 0, 0);
    }
    card.next ||= Object.assign(document.createElement('canvas'), { width: n, height: n });
    const x = card.next.getContext('2d');
    x.fillStyle = opts.card.ground;
    x.fillRect(0, 0, n, n);
    x.drawImage(img, n * 0.08, n * 0.08, n * 0.84, n * 0.84);
    c.globalAlpha = k;
    c.drawImage(card.next, 0, 0);
    card.map.needsUpdate = true;
    card.shown = face;
  }

  function fadeCard(now) {
    if (!card?.fade) return;
    const k = Math.min(1, Math.max(0, (now - card.fade.start) / CARD_FADE));
    drawCard(card.fade.img, card.shown, k);
    if (k === 1) card.fade = null;
  }

  // ---------- camera and theme ----------

  const view = { x: 0, y: 0, w: 0, h: 0 }; // what the camera frames, in metres
  function wantedView() {
    const f = spoken ? { size: 0.62, y: 0.77 } : opts.framing || { size: 1.25, y: 0.52 }; // talking is a close-up
    let left = -height * f.size / 2, right = -left, h = height * f.size;
    if (card && card.group.visible) right = card.group.position.x + opts.card.height * 0.62;
    if (wantWalk || speed > 0 || Math.abs(Math.sin(lap / 2)) > 0.02) left = Math.min(left, -WALK.radius * 2 - height * 0.4);
    if (card && card.group.visible) h = Math.max(h, opts.card.height * 1.2);
    return { x: (left + right) / 2, y: height * f.y, w: right - left, h };
  }

  function frame(k) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    if (roamer) {
      const { eye, target } = roamer.camera;
      camera.position.set(...eye);
      camera.lookAt(...target);
      return;
    }
    const want = wantedView();
    for (const n of Object.keys(view)) view[n] += (want[n] - view[n]) * k;
    const tan = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const dist = Math.max(view.h, view.w / camera.aspect) / tan;
    const yaw = THREE.MathUtils.degToRad(15); // a little toward three-quarter view
    camera.position.set(view.x + Math.sin(yaw) * dist, view.y, Math.cos(yaw) * dist);
    camera.lookAt(view.x, view.y, 0);
    if (card) card.group.rotation.y = Math.atan2(camera.position.x - card.group.position.x, camera.position.z - card.group.position.z);
  }

  function setTheme(dark, ground) {
    if (ground !== null) scene.background = new THREE.Color(ground);
    hemi.groundColor.set(dark ? 0x2a2a30 : 0xd8d4cc);
    LIGHTS[0][1] = dark ? 0.9 : 1.1;
    shadow.material.opacity = dark ? 0.32 : 0.22;
    if (card) card.under.material.opacity = shadow.material.opacity;
  }
  setTheme(!!opts.dark, opts.ground);
  frame(1);

  // ---------- loop ----------

  const timer = new THREE.Timer();
  let next = 0;
  function tick() {
    next = requestAnimationFrame(tick);
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.1);
    clock += dt;
    if (event && clock - eventAt > clip(event).seconds) change(() => { event = null; });
    if (dt > 0) step(dt);
    apply(sample(), Math.exp(-dt / (reduced ? 0.03 : 0.045)));
    frame(reduced ? 1 : 1 - Math.exp(-dt / 0.25));
    vrm.update(dt);
    fadeCard(performance.now());
    renderer.render(scene, camera);
  }
  if (!opts.manual) tick();

  return {
    stats: () => ({ triangles: Math.round(triangles), skinnedMeshes: skinned, materials: materials.size }),
    /** A mood shows only while the state is idle. */
    setState(s, m = null) {
      change(() => { state = clip(s) ? s : 'idle'; mood = m && clip(m) ? m : null; stateAt = clock; });
      paintCard();
    },
    /** Fetch and decode the card's faces ahead of use, so the first change to each is as quick as the next. */
    preloadCard(faces) { if (opts.card) for (const f of faces) cardImage(f).decode().catch(() => {}); },
    play(e) { if (!reduced && clip(e)) change(() => { event = e; eventAt = clock; }); },
    setWalking(on) { wantWalk = !!on; },
    setCard: showCard,
    /** Hands its place, its facing and the camera to a body from roam.js. Not together with a card, setWalking() or setSpin(). */
    setRoamer(r) { roamer = r; },
    /** Turns the body by this many radians, on top of the way it faces. */
    setSpin(radians) { spin = radians; },
    /** Mouth shapes by the model's own names, such as { aa: 0.8 }, and a closer view of the face; null gives both back. */
    setMouth(shapes) { spoken = shapes; },
    setReducedMotion(r) { change(() => { reduced = !!r; if (reduced) { event = null; walking = false; wantWalk = false; speed = 0; lap = 0; turn = 0; actor.position.x = actor.position.z = 0; } }); }, // back where the walk began, or the jump there would count as a step
    setTheme,
    /** Stops drawing and gives the graphics memory back. The canvas can't be used again. */
    dispose() {
      cancelAnimationFrame(next);
      VRMUtils.deepDispose(scene);
      renderer.dispose();
      renderer.forceContextLoss(); // a browser keeps only a few of these, and frees them late
    },
    /** Manual mode: draw one exact frame, with no easing. t is seconds into the state's (or mood's) clip. */
    drawAt(s, m, t) {
      state = s; mood = m; stateAt = 0; clock = t;
      for (const b of BONES) offset[b].fill(0);
      apply(sample(), 0);
      frame(1);
      vrm.update(0);
      renderer.render(scene, camera);
    },
  };
}
