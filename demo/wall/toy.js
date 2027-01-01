// The 3D body: a VRM 1.0 character that stands where it is and talks. Its mouth and gestures come from the recording;
// breathing is its own; where it looks and when it blinks come from the page, the same as for the other bodies. The only file here that touches three.js.

import * as THREE from '../3d/vendor/three.module.js';
import { GLTFLoader } from '../3d/vendor/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '../3d/vendor/three-vrm.module.min.js';
import { fetchModel } from '../3d/fetch-model.js';
import { EXPRESSION, planSpeech, smoothstep } from './motion.js';

const REST = [0, 0.3, 0.2], TALK = [-0.62, 0.34, 1.05]; // an arm, in radians from hanging straight: forward, to the side, elbow
const GROUND = 0xbfe0ef;
const EMOTIONS = ['happy', 'surprised', 'relaxed', 'sad', 'angry'];

async function loadCharacter(url, integrity) {
  // A model file can name outside images and buffers. Refuse every address except the blob: ones made for pictures inside
  // the file, and decode those through an <img>, which the page's policy allows.
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((u) => { if (!u.startsWith('blob:')) throw new Error('the model names a file outside itself'); return u; });
  const loader = new GLTFLoader(manager);
  loader.register((parser) => { parser.textureLoader = new THREE.TextureLoader(manager); return new VRMLoaderPlugin(parser); });
  const { userData: { vrm } } = await loader.parseAsync(await fetchModel(url, { integrity }), '');
  if (!vrm) throw new Error('not a VRM file');
  VRMUtils.removeUnnecessaryVertices(vrm.scene);
  return vrm;
}

/**
 * Returns draw(s, t, { reduced, gaze, wide, blink, plain, turn, emotion, pose, place }), which says whether the mouth is open or moving: s is Performance.at()
 * for the agent, t the moment in milliseconds, gaze where to look (-1 to 1 each way), wide how wide the eyes are.
 * With plain it does not smile: its mouth is level, a little concerned, and its hand stays down.
 * turn is how far the whole body is turned, in radians (to its left is more). emotion is one of EMOTIONS, held until it
 * changes, in place of the page's own smile and brows; it goes on talking and blinking.
 * pose(vrm, { reduced }) may change the pose and the face before they are drawn (demo/3d/vrma.js).
 * place is where it stands, and the camera: { x, z, camera: { eye, target } } (demo/3d/roam.js), in place of `shot`.
 * `shot` frames it another way: [metres from top to bottom, height of the middle].
 * `integrity` is the model's hash in its package's manifest; without one it is not checked.
 */
export async function createToy(canvas, url, { shot, integrity } = {}) {
  const vrm = await loadCharacter(url, integrity);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(GROUND);
  const key = new THREE.DirectionalLight(0xfff4e2, 2.6), rim = new THREE.DirectionalLight(0xffffff, 0.8);
  key.position.set(-1.1, 3.4, 1.7);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -1, right: 1, top: 1.6, bottom: -0.6, near: 0.5, far: 7 });
  key.shadow.radius = 5;
  key.shadow.normalBias = 0.02;
  rim.position.set(1.6, 1.8, -1.6);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0.2 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd6c9b4, 1.5), key, rim, floor, vrm.scene);
  vrm.scene.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.name !== 'Face';
    o.receiveShadow = !/^(Head|Face)/.test(o.name + (o.parent?.name || ''));
    o.frustumCulled = false; // a skinned mesh's bounds do not follow its bones
  });

  const bone = (name) => vrm.humanoid.getNormalizedBoneNode(name), Q = THREE.Quaternion, euler = new THREE.Euler();
  const turn = (x, y, z, order = 'XYZ') => new Q().setFromEuler(euler.set(x, y, z, order));
  const show = (name, value) => { if (vrm.expressionManager.getExpression(name)) vrm.expressionManager.setValue(name, value); };
  const hips = bone('hips').position.clone();
  const camera = new THREE.PerspectiveCamera(22, 1, 0.1, 20);
  const plans = new Map(), life = { at: performance.now(), listen: 0, clock: 0 }, felt = Object.fromEntries(EMOTIONS.map((e) => [e, 0]));
  const sway = (t, p) => Math.sin(t * 0.73 + p) * 0.6 + Math.sin(t * 1.31 + p * 2.3) * 0.4;

  function frame() {
    const w = canvas.clientWidth, h = canvas.clientHeight, ratio = renderer.getPixelRatio();
    if (canvas.width === Math.round(w * ratio) && canvas.height === Math.round(h * ratio)) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Head and shoulders, so the mouth and eyes are easy to read.
    const [tall, middle] = shot ?? (w / h > 1.2 ? [0.9, 0.834] : [1.02, 0.86]);
    const far = tall / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    camera.position.set(Math.sin(0.2) * far, middle + 0.16, Math.cos(0.2) * far);
    camera.lookAt(0, middle, 0);
    camera.updateProjectionMatrix();
  }

  return (s, t, { reduced = false, gaze = { x: 0, y: 0 }, wide = 0, blink = false, plain = false, turn: around = 0, emotion = null, pose = null, place = null } = {}) => {
    frame();
    if (place) {
      vrm.scene.position.set(place.x, 0, place.z);
      key.position.set(place.x - 1.1, 3.4, place.z + 1.7); // the light goes along, so its shadow does too
      key.target.position.set(place.x, 0, place.z);
      key.target.updateMatrixWorld();
      camera.position.set(...place.camera.eye);
      camera.lookAt(...place.camera.target);
    }
    const now = performance.now(), dt = Math.min(0.1, (now - life.at) / 1000);
    life.at = now;
    life.clock += dt;
    const c = life.clock, u = s.utterance, cut = s.ended?.reason === 'interrupted' ? s.ended : null;
    // In a live talk a line's cues and words arrive while it is being said: plan it again when there are more.
    const size = u ? u.cues.length + u.words.length : 0;
    if (u && plans.get(u)?.size !== size) plans.set(u, { size, plan: planSpeech(u) });
    const plan = u && plans.get(u).plan;
    // After a cut the line stands still; only the time since then runs on.
    const since = s.ended ? (t - s.ended.at) / 1000 : 0, second = s.position / 1000 + since;
    const talk = plan ? plan(second, cut ? cut.heard / 1000 : null) : { weights: {}, jaw: 0, nod: 0, brow: 0, tilt: 0, hand: 0 };
    if (s.talking && !s.playing) Object.assign(talk, { weights: {}, jaw: 0 }); // the sound has stalled: the mouth waits, shut
    const wants = (cut && since > 0.5) || (!cut && s.userSpeaking) || s.state === 'listening' ? 1 : 0;
    life.listen += (wants - life.listen) * (1 - Math.exp(-dt * 7));
    const ear = life.listen, calm = reduced ? 0 : smoothstep(0, 1.2, c), /* it starts from the still picture, so taking over from that never jumps */ breath = Math.sin(c * 1.6) * calm;

    vrm.scene.rotation.y = around;
    if (pose) vrm.humanoid.resetNormalizedPose(); // a clip also moves the legs, which nothing below puts back
    bone('hips').position.set(hips.x + sway(c * 0.5, 1) * 0.006 * calm, hips.y, hips.z);
    bone('spine').quaternion.copy(turn(ear * 0.06 * calm, 0, 0));
    bone('chest').quaternion.copy(turn(breath * 0.012, 0, 0));
    const yaw = 0.1 + gaze.x * 0.34 + sway(c, 0) * 0.03 * (1 - ear), roll = talk.tilt + ear * 0.13 + sway(c * 0.6, 4) * 0.02;
    bone('neck').quaternion.copy(turn(0, yaw * 0.35 * calm, 0));
    bone('head').quaternion.copy(turn((talk.nod - talk.jaw * 0.03 + gaze.y * 0.08 + sway(c * 0.8, 2) * 0.012) * calm, yaw * 0.65 * calm, roll * calm));
    for (const [side, dir] of [['left', 1], ['right', -1]]) {
      const speaking = side === 'right' && !plain ? talk.hand * calm : 0;
      const arm = REST.map((r, i) => r + (TALK[i] - r) * speaking + (i === 1 ? breath * 0.012 : 0));
      const down = turn(0, 0, (-Math.PI / 2) * dir); // the file's arms point sideways; this hangs them
      bone(`${side}UpperArm`).quaternion.copy(turn(arm[0], 0, arm[1] * dir, 'ZXY')).multiply(down);
      bone(`${side}LowerArm`).quaternion.copy(down.clone().invert()).multiply(turn(-arm[2], 0, 0)).multiply(down);
    }

    show('blink', blink ? 1 : 0);
    const own = {
      surprised: Math.max(wide * 0.9, talk.brow * 0.35),
      happy: s.talking || cut || plain ? 0 : 0.25,
      sad: plain ? 0.4 : 0, // its shut mouth curves up by itself, and this levels it
    };
    for (const e of EMOTIONS) {
      const to = e === emotion ? 1 : 0, left = to - felt[e];
      felt[e] = reduced || Math.abs(left) < 0.01 ? to : felt[e] + left * (1 - Math.exp(-dt * 12));
    }
    const rest = Math.max(0, 1 - Object.values(felt).reduce((a, b) => a + b));
    for (const e of EMOTIONS) show(e, (own[e] ?? 0) * rest + felt[e]);
    for (const [v, name] of Object.entries(EXPRESSION)) show(name, talk.weights[v] || 0);
    show('lookLeft', Math.max(0, gaze.x)); // its left is our right
    show('lookRight', Math.max(0, -gaze.x));
    show('lookUp', Math.max(0, -gaze.y));
    show('lookDown', Math.max(0, gaze.y));
    pose?.(vrm, { reduced });
    vrm.update(dt);
    renderer.render(scene, camera);
    return Object.values(talk.weights).some((w) => w > 0.03);
  };
}
