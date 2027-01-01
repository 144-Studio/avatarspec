// The courtyard page: loads the recording and the faces, builds the stage, and plays.
// For measuring: ?webgl forces the fallback, ?ao=0 drops ambient occlusion, ?ratio=1 fixes the resolution, ?t=12 starts there.
// ?show=walk plays the first recording, six people crossing the courtyard; ?show=live what tools/worlds/bridge.mjs saved.
// ?face=cats puts another gallery avatar in the picture.
// "Walk around" puts the visitor in it too: stroll.js.

import * as THREE from './vendor/three.webgpu.js';
import { asked, smoothstep, within } from './runtime/math.js';
import { rocking } from './stages/block/climb.js';
import { soundAddress } from '../../voice/performance.js';
import { openPerformance } from './runtime/performance.js';
import { COURTYARD, LEVER } from './stages/block/place.js';
import { gripAt } from './stages/block/things.js';
import { createBlockStage } from './stages/block/stage.js';
import { loadModel } from './stages/block/figure.js';
import { LOOKS, SLOT, dressed } from './stages/block/looks.js';
import { loadFace } from './stages/block/face.js';
import { createPlayer } from './player.js';
import { LEVER_SHOTS, LEVER_UPRIGHT, SHOTS, followTalk } from './cuts.js';
import { createCaptions } from './captions.js';
import { createGallery, loadTiles } from './gallery.js';
import { createCamera } from './shots.js';
import { createSound } from './sound.js';
import { company, createStroll } from './stroll.js';
import { createView } from './view.js';

const query = new URLSearchParams(location.search);
const file = (path) => new URL(path, import.meta.url).href; // from here, whichever page this runs on
const marks = { start: performance.now() };
const mark = (name) => { marks[name] = Math.round(performance.now()); };

const WIDE = [{ at: 0, across: 8, from: [[0, 1.6, 11.5], [0, 0.9, -0.3]], to: [[0, 1.6, 11.5], [0, 0.9, -0.3]] }];

/** slow(ms, scale): is it too slow to watch? Then giveUp(). loaded(): every file is here. `webgl`: do not try WebGPU. See open.js. */
export async function start({ slow, audio, loaded, giveUp, webgl = query.has('webgl') }) {
  const want = query.get('show');
  const name = ['walk', 'live', 'unplugged'].includes(want) ? want : 'lever';
  const text = await fetch(file(`performances/${name === 'walk' ? 'courtyard-walk' : name}.ndjson`)).then((r) => r.text());
  const show = openPerformance(text);
  const place = show.header.place === LEVER.id ? LEVER : COURTYARD;
  const looks = structuredClone(place === LEVER ? LOOKS.lever : LOOKS.walk);
  const wish = query.get('face');
  if (place === LEVER && /^[a-z0-9-]{1,40}$/.test(wish || '')) looks.scout.face = wish;
  const canvas = document.getElementById('view');
  const [faces, models, tiles] = await Promise.all([
    Promise.all(Object.values(looks).map((l) => l.face && loadFace(file(`faces/${l.face}.json`)))),
    Promise.all(Object.keys(SLOT).map(async (s) => [s, Object.values(looks).some((l) => l.shape === s) && await loadModel(file(`bodies/understudy-${s}.vrm.gz`))])).then(Object.fromEntries),
    place === LEVER ? loadTiles() : [],
  ]);
  mark('loaded');
  loaded();
  const stage = createBlockStage(place, faces[Object.keys(looks).indexOf('scout')]);
  const bodies = new Map();
  const make = (id, look, face, picture) => dressed(id, look, models[look.shape], face, picture);
  const people = await Promise.all(Object.entries(looks).map(([id, look], i) => make(id, look, faces[i], place.picture)));
  for (const body of people) { bodies.set(body.id, body); stage.scene.add(body.group); }
  mark('built');

  const view = await createView(canvas, [stage], { webgl, occlusion: query.get('ao') !== '0', ratio: asked(query.get('ratio'), 0.5, 2) });
  mark('renderer');
  const player = createPlayer(show, bodies, place, (object, slot, state) => gripAt(place.machine, slot, state.angle));
  player.seek(asked(query.get('t'), 0, show.duration) ?? 0);

  const wide = { lever: LEVER_SHOTS, unplugged: LEVER_SHOTS, walk: SHOTS, live: place === LEVER ? followTalk(show) : WIDE }[name];
  const tall = name === 'live' && place === LEVER ? followTalk(show, { upright: true }) : place === LEVER ? LEVER_UPRIGHT : null;
  const camera = createCamera(wide, show.duration, tall);
  const calmly = matchMedia('(prefers-reduced-motion: reduce)');
  const aim = (t) => { camera(view.camera, t, calmly.matches); for (const b of bodies.values()) b.seenFrom(view.camera.position); };
  // Asked every frame rather than waiting for its change event, which a browser skips once the answer has been read.
  const setCalm = () => player.setCalm(calmly.matches);
  setCalm();

  const sound = createSound({ machine: place.machine || { x: 2.75, z: -2.7 }, audio });
  const voiced = sound.loadVoices(show, (agent) => bodies.get(agent).eyes(), (u) => soundAddress(u.audio, file('performances/'))); // nothing outside this folder
  const captions = createCaptions(document.getElementById('caption'), document.getElementById('scene'), show, { cuts: () => (tall && view.camera.aspect < 0.8 ? tall : wide) });
  player.on((e) => {
    if (e.type === 'scene.event') sound.event(e.data.name);
    if (e.type === 'act.result' && e.data.reason === 'needs-two') sound.event('stuck');
    if (e.type === 'scene.form') { const p = player.poses.get(e.agent); sound.event('step', p.x, p.z); }
  });
  let turned = 0;
  function things(dt) {
    const state = show.thingAt('machine', player.time);
    if (!state) return;
    const out = show.last('scene.form', 'scout', player.time);
    const rock = out && !calmly.matches ? rocking(player.time - out.at / 1000, out.data.ms) : 0;
    stage.things(state, player.awake, dt, calmly.matches, rock);
    bodies.get('scout').leaning(rock);
    if (Math.abs(state.angle - turned) < 1) sound.turn(state.angle, turned);
    turned = state.angle;
  }

  // ---------- walking around ----------
  // The visitor is the third shape of body, the one nobody in this recording has, and comes in where the audience is.
  const stroll = createStroll({
    place,
    starts: [{ x: 0.2, z: 2.7 }, { x: -1.6, z: 2.7 }, { x: 2, z: 2.7 }, { x: -4, z: 2 }],
    async make() {
      const you = await dressed('you', { shape: 'notch' }, models.notch || await loadModel(file('bodies/understudy-notch.vrm.gz')), null);
      you.group.position.y = -50; // out of sight until everything it needs is ready
      stage.scene.add(you.group);
      await view.compile();
      you.group.position.y = 0;
      return [you];
    },
    others: company(show, player),
    calm: () => calmly.matches,
    playing: () => !paused, // after the end too: the bodies go on living
    answer: (id, seconds) => bodies.get(id).gesture('wave', seconds, undefined, 0, player.time),
    steps: (landings) => sound.steps(landings),
    onchange() { if (stroll.active && gallery.shown && !gallery.place()) leave(); },
  });
  const follow = (shot) => {
    const eye = view.camera;
    eye.fov = shot.fov;
    eye.position.fromArray(shot.position);
    eye.lookAt(...shot.target);
    eye.updateProjectionMatrix();
    eye.updateMatrixWorld();
    for (const b of [...bodies.values(), ...stroll.shapes]) b.seenFrom(eye.position);
  };

  const stats = { stroll, gallery: () => gallery, choosing: () => choosing(), backend: view.backend, frames: [], cpu: [], marks, player, view, bodies, THREE, stage, aim, sound, captions, things };
  window.__world = stats;
  // ---------- who's next ----------
  const world = document.getElementById('world');
  const asks = show.events.find((e) => e.type === 'voice.start' && /who's next/i.test(e.data.text))?.at / 1000;
  const greets = show.events.find((e) => e.type === 'voice.start' && e.agent === 'scout')?.at / 1000;
  // A tile that was pressed is a flat thing in the world from then on: first exactly where it was on the page, just in
  // front of the camera, then across the courtyard into the empty frame, where it goes on like the first one did.
  let spot = null;
  const FLY = 1.1; // seconds
  const hang = () => {
    const r = gallery.place();
    if (!r || !spot) return;
    const box = canvas.getBoundingClientRect();
    const eye = view.camera;
    const far = 1.2;
    const tall = 2 * Math.tan((eye.fov * Math.PI) / 360) * far;
    const p = new THREE.Vector3(((r.left + r.width / 2 - box.left) / box.width - 0.5) * tall * eye.aspect, (0.5 - (r.top + r.height / 2 - box.top) / box.height) * tall, -far).applyMatrix4(eye.matrixWorld);
    const k = calmly.matches ? 1 : smoothstep(greets - 0.2, greets - 0.2 + FLY, player.time);
    const home = place.picture;
    const go = (from, to) => from + (to - from) * k;
    Object.assign(spot, { x: go(p.x, home.x), up: go(p.y, home.up) + Math.sin(k * Math.PI) * 0.12, z: go(p.z - 0.035, home.z), size: go((r.width / box.height) * tall, home.size), tile: 1 - k });
    if (k === 1) leave();
  };
  const gallery = createGallery(document.getElementById('gallery'), tiles, async (face) => {
    const next = { ...place.picture, tile: 1 };
    const drawn = await loadFace(file(`faces/${face}.json`));
    const body = await make('scout', looks.scout, drawn, next);
    body.group.position.y = -50; // out of sight until everything it needs is ready
    stage.scene.add(body.group);
    await view.compile();
    const before = bodies.get('scout');
    bodies.set('scout', body);
    before.dispose();
    body.group.position.y = 0;
    stage.paper(drawn.edge);
    spot = next;
    player.setCalm(false); // the new body starts from the same settings
    player.seek(greets - 0.35);
    setCalm();
    paused = false;
    over = false;
    aim(player.time);
    gallery.lend(face);
    if (wanted) hear(!document.hidden); else label();
  });
  const leave = () => { world.classList.remove('choosing'); if (gallery.hide()) document.getElementById('pause').focus(); };
  function choosing() {
    if (Number.isNaN(asks) || asks === undefined || !tiles.length) return;
    if (gallery.place()) hang(); else if (player.time >= asks && !gallery.shown && !dismissed) { world.classList.add('choosing'); gallery.show(); }
    if (player.time < asks) dismissed = false;
  }
  let dismissed = false;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && gallery.shown && !gallery.place()) { dismissed = true; leave(); } });

  let paused = false;
  let over = false;
  let was = null;
  let elapsed = 0;
  // One update before the first picture, so everybody is already standing properly.
  player.advance(1 / 60);
  things(0);
  captions.at(player.time);
  aim(player.time);
  await view.compile();
  if (audio) await within(voiced, 5000); // the first word is said at once, unless a voice is very late
  mark('compiled');
  let unseen = 2; // pictures nobody sees, with everything in them: whoever climbs out later has been drawn before

  view.renderer.setAnimationLoop((now) => {
    if (unseen) { unseen -= 1; for (const b of bodies.values()) b.unpack(); view.draw(); return; }
    const ms = was === null ? 16.7 : now - was;
    was = now;
    const dt = Math.min(ms / 1000, 1); // after a hiccup the picture catches up with the voices
    const begin = performance.now();
    setCalm();
    if (!paused) {
      elapsed += dt;
      for (let left = dt; left > 1e-6; left -= 0.05) sound.steps(player.advance(Math.min(left, 0.05)));
      things(dt);
      captions.at(player.time);
      if (!calmly.matches) stage.update(elapsed);
      sound.update(view.camera, dt, player.time);
      if (player.ended !== over) { over = player.ended; label(); }
    }
    const shot = stroll.frame(dt, view.camera.aspect); // the visitor walks while the recording is paused too
    if (shot) follow(shot); else aim(player.time);
    if (!shot || gallery.place()) choosing(); // nobody is asked to choose while they walk
    view.draw();
    stats.cpu.push(performance.now() - begin);
    stats.frames.push(ms);
    if (!marks.first) { mark('first'); document.getElementById('world').classList.add('live'); }
    view.pace(ms);
    if (slow(ms, view.scale)) { view.renderer.setAnimationLoop(null); wanted = false; sound.set(false); stroll.stop(); giveUp(); }
  });
  new ResizeObserver(() => view.resize()).observe(canvas.parentElement);

  const button = (id, press) => {
    const b = document.getElementById(id);
    b.disabled = false;
    b.addEventListener('click', () => press(b));
  };
  let wanted = Boolean(audio); // sound, while nothing is paused
  function label() { // each button says what pressing it does
    document.getElementById('pause').textContent = over ? 'Play again' : paused ? 'Play' : 'Pause';
    document.getElementById('sound').textContent = wanted ? 'Mute' : 'Unmute';
    document.getElementById('captions').textContent = captions.shown ? 'Hide captions' : 'Show captions';
  }
  /** Sound on or off. Where the browser does not start it, the button offers it again. */
  async function hear(on) {
    label();
    if (!await sound.set(on) && wanted) { wanted = false; sound.set(false); label(); }
  }
  button('pause', () => {
    if (over) { over = false; leave(); player.seek(0); } else paused = !paused;
    if (wanted) hear(!paused); else label();
  });
  button('sound', () => { wanted = !wanted; hear(wanted && !paused); });
  button('captions', () => { captions.shown = !captions.shown; label(); });
  // A hidden page stops drawing but not speaking, so it stops both.
  document.addEventListener('visibilitychange', () => { was = null; if (wanted) hear(!document.hidden && !paused); });
  stroll.open();
  if (audio) hear(!document.hidden); else label();
}
