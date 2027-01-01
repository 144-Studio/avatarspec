// The street corner page: one recording, two worlds. Four people talk on a street at night; on the other side of a line
// the same four, saying the same words, are made of blocks and stand in the sun.
// For measuring: ?webgl forces the fallback, ?quality=low or high, ?ao=0, ?ratio=1 fixes the resolution, ?t=12 starts there,
// ?split=0.5 holds the line. "Walk around" puts the visitor on the corner too: stroll.js.

import * as THREE from './vendor/three.webgpu.js';
import { asked, within } from './runtime/math.js';
import { soundAddress } from '../../voice/performance.js';
import { openPerformance } from './runtime/performance.js';
import { COURTYARD } from './stages/block/place.js';
import { createBlockStage } from './stages/block/stage.js';
import { loadModel } from './stages/block/figure.js';
import { LOOKS, dressed } from './stages/block/looks.js';
import { loadFace } from './stages/block/face.js';
import { CORNER } from './stages/city/place.js';
import { createCityStage } from './stages/city/stage.js';
import { createPerson } from './stages/city/person.js';
import { createPlayer } from './player.js';
import { CORNER_SHOTS, CORNER_UPRIGHT } from './cuts.js';
import { createCaptions } from './captions.js';
import { createCamera } from './shots.js';
import { createLine } from './line.js';
import { createSound } from './sound.js';
import { company, createStroll } from './stroll.js';
import { createView } from './view.js';

const query = new URLSearchParams(location.search);
const file = (path) => new URL(path, import.meta.url).href; // from here, whichever page this runs on
const marks = {};
const mark = (name) => { marks[name] = Math.round(performance.now()); };
const INK = { nova: '#f5d27a', moss: '#f59aa8', juniper: '#a3b8ff', scout: '#b9ea6a' }; // names in their owner's colour: hair, shirt, suit, face
const GLOW = 24; // candela
const PEOPLE = { nova: 'robin', moss: 'walter', juniper: 'dana', scout: 'sam' };

/** The full picture needs WebGPU and a computer; everything else gets the lighter one. */
async function pick(webgl) {
  if (query.has('quality')) return query.get('quality') === 'low' ? 'low' : 'high';
  if (webgl || matchMedia('(pointer: coarse)').matches) return 'low';
  return await navigator.gpu?.requestAdapter().catch(() => null) ? 'high' : 'low';
}

/** slow(ms, scale): is it too slow to watch? Then giveUp(). loaded(): every file is here. `webgl`: do not try WebGPU. See open.js. */
export async function start({ slow, audio, loaded, giveUp, webgl = query.has('webgl') }) {
  const show = openPerformance(await fetch(file('performances/corner.ndjson')).then((r) => r.text()));
  const quality = await pick(webgl);
  const looks = LOOKS.corner;
  const shapes = [...new Set(Object.values(looks).map((l) => l.shape))];
  const [city, night, models, faces] = await Promise.all([
    createCityStage(CORNER, { quality }),
    Promise.all(Object.entries(PEOPLE).map(([id, name]) => createPerson(id, name, show, { base: file('people/'), quality, company: PEOPLE }))),
    Promise.all(shapes.map(async (s) => [s, await loadModel(file(`bodies/understudy-${s}.vrm.gz`))])).then(Object.fromEntries),
    Promise.all(Object.values(looks).map((l) => l.face && loadFace(file(`faces/${l.face}.json`)))),
  ]);
  mark('loaded');
  loaded();
  const court = createBlockStage(COURTYARD, null);
  const day = await Promise.all(Object.entries(looks).map(([id, look], i) => dressed(id, look, models[look.shape], faces[i])));
  const bodies = [night, day].map((list, i) => { for (const b of list) [city, court][i].scene.add(b.group); return new Map(list.map((b) => [b.id, b])); });
  mark('built');

  const canvas = document.getElementById('view');
  const view = await createView(canvas, [city, court], { webgl, occlusion: query.get('ao') !== '0', ratio: asked(query.get('ratio'), 0.5, 2) });
  mark('renderer');
  const worlds = bodies.map((b) => createPlayer(show, b, CORNER)); // the same clock twice, one for each cast
  const [player] = worlds;
  for (const w of worlds) w.seek(asked(query.get('t'), 0, show.duration) ?? 0);

  const camera = createCamera(CORNER_SHOTS, show.duration, CORNER_UPRIGHT);
  const calmly = matchMedia('(prefers-reduced-motion: reduce)');
  const spare = new THREE.PerspectiveCamera();
  const viewer = (t) => { spare.aspect = view.camera.aspect; camera(spare, t, calmly.matches); return spare.position; };
  for (const p of night) p.seenFrom((t) => (stroll.active ? view.camera.position : viewer(t)));
  const spoken = [...show.voice.utterances.values()].map((u) => [u.start / 1000 - 0.25, u.agent]);
  const shots = () => (view.camera.aspect < 0.8 ? CORNER_UPRIGHT : CORNER_SHOTS);
  const words = document.getElementById('caption');
  const { fill, glow } = city.lights;
  const soft = fill.intensity;
  let sharp = null; // { shot, metres }: what the lens is on
  function aim(t) {
    let shot = 0;
    for (const layer of view.layers) shot = camera(layer.camera, t, calmly.matches);
    const { match } = shots()[shot];
    if (match) { const { camera: other } = view.layers[1]; other.position.addScaledVector(new THREE.Vector3().setFromMatrixColumn(other.matrixWorld, 0), match); other.updateMatrixWorld(true); }
    for (const b of day) b.seenFrom(view.camera.position);
    words.classList.toggle('aside', !!shots()[shot].aside);
    fill.intensity = soft * (shots()[shot].light ?? 1);
    glow.intensity = GLOW * (shots()[shot].glow ?? 0);
    if (!city.finish) return;
    // The lens is on whoever talks or just did, if this shot is about them; between two people it takes a moment.
    const { who, also = [] } = shots()[shot];
    const seen = [...who, ...also];
    const speaker = spoken.findLast(([at]) => at <= t)?.[1];
    const on = seen.includes(speaker) ? speaker : seen[0];
    if (!on || who.length > 2) { city.finish.focus = 0; sharp = null; return; } // everybody is in it: all of it is sharp
    const metres = bodies[0].get(on).eyes().distanceTo(view.camera.position);
    sharp = sharp?.shot === shot && !calmly.matches ? { shot, metres: sharp.metres + (metres - sharp.metres) * 0.12 } : { shot, metres };
    city.finish.focus = sharp.metres;
  }
  // ---------- walking around ----------
  // The visitor is made of blocks on both sides of the line: nobody else on the street is, so nobody is there twice.
  let paused = false;
  let over = false;
  const stroll = createStroll({
    place: CORNER,
    starts: [{ x: 0.3, z: 1.75 }, { x: -2.6, z: 1.6 }, { x: 1.4, z: 1.7 }, { x: -4.5, z: 1 }],
    async make() {
      const model = await loadModel(file('bodies/understudy-notch.vrm.gz'));
      const two = await Promise.all([city, court].map(() => dressed('you', { shape: 'notch' }, model, null)));
      two.forEach((you, i) => { you.group.position.y = -50; [city, court][i].scene.add(you.group); }); // out of sight until everything they need is ready
      await view.compile();
      for (const you of two) you.group.position.y = 0;
      return two;
    },
    others: company(show, player),
    calm: () => calmly.matches,
    playing: () => !paused && !over,
    answer: (id, seconds) => { for (const cast of bodies) cast.get(id).gesture('wave', seconds, undefined, 0, player.time); },
    steps: (landings) => sound.steps(landings),
  });
  /** Both worlds from behind the visitor, all of it sharp. */
  function follow(shot) {
    for (const { camera: eye } of view.layers) {
      eye.fov = shot.fov;
      eye.position.fromArray(shot.position);
      eye.lookAt(...shot.target);
      eye.updateProjectionMatrix();
      eye.updateMatrixWorld();
    }
    for (const b of [...day, ...stroll.shapes]) b.seenFrom(view.camera.position);
    words.classList.remove('aside');
    fill.intensity = soft;
    glow.intensity = 0;
    if (city.finish) city.finish.focus = 0;
    sharp = null;
  }
  const setCalm = () => { for (const w of worlds) w.setCalm(calmly.matches); };
  setCalm();

  const sound = createSound({ drips: [{ x: -3, z: -1.4 }, { x: -5.5, z: -1.4 }, { x: 0.8, z: -2.2 }, { x: 3.2, z: 0.4 }], audio });
  const voiced = sound.loadVoices(show, (agent) => bodies[0].get(agent).eyes(), (u) => soundAddress(u.audio, file('performances/'))); // nothing outside this folder
  const captions = createCaptions(words,document.getElementById('scene'), show, { cuts: shots, ink: INK });

  // The line comes when Moss says so, and rests on Nova, who says half a sentence on each side of it. It goes back once
  // they have seen themselves.
  const said = (words) => [...show.voice.utterances.values()].find((u) => words.test(u.text));
  const after = (words) => said(words).end.at / 1000;
  const crossing = said(/i was shorter/i);
  const [oh] = crossing.words; // the line stops in the middle of it, while the mouth is open
  const onto = (id) => () => { // with reduced motion it stays where they stand, however the head moves
    const { x, z } = player.poses.get(id);
    const face = calmly.matches ? new THREE.Vector3(x, bodies[0].get(id).eyeHeight, z) : bodies[0].get(id).eyes();
    face.addScaledVector(new THREE.Vector3().setFromMatrixColumn(view.camera.matrixWorld, 0), 0.025); // a little past the middle: then there is some mouth on both sides
    return (face.project(view.camera).x + 1) / 2;
  };
  const handle = document.getElementById('line');
  const seen = [true, false]; // which worlds are on the screen
  const line = createLine(handle, [
    { at: (crossing.start + oh.t + oh.d * 0.4) / 1000 - 1.5, to: onto(crossing.agent), for: 1.5 },
    { at: (crossing.start + crossing.words.find((w) => /shorter/i.test(w.word)).t) / 1000 - 0.45, to: 0, for: 0.75 },
    { at: after(/^and squarer\.$/i) + 0.2, to: 1, for: 2 },
  ], {
    names: ['night', 'day'],
    change(v) {
      view.split = v;
      sound.day = 1 - v;
      [v > 0, v < 1].forEach((now, i) => { if (now && !seen[i]) { worlds[i].seek(player.time); worlds[i].advance(0.001); } seen[i] = now; });
    },
  });
  // The two worlds share one time, but only the ones on the screen do any work.
  function advance(dt) {
    const steps = worlds[0].advance(dt);
    if (seen[1]) worlds[1].advance(dt);
    return steps;
  }
  const split = asked(query.get('split'), 0, 1);
  const fixed = split !== null;
  if (fixed) line.put(split);

  const update = (time) => { if (seen[0]) city.update(time); if (seen[1]) court.update(time); };
  window.__world = { stroll, backend: view.backend, quality, frames: [], cpu: [], marks, player, view, bodies: bodies[0], day: bodies[1], THREE, stage: { ...city, update }, aim, sound, captions, line, things() {}, choosing() { if (!fixed) line.follow(player.time, calmly.matches); }, advance, seek(t) { for (const w of worlds) w.seek(t); } };
  const stats = window.__world;

  let was = null;
  let elapsed = 0;
  for (const w of worlds) w.advance(1 / 60);
  captions.at(player.time);
  aim(player.time);
  await view.compile();
  if (audio) await within(voiced, 5000); // the first word is said at once, unless a voice is very late
  mark('compiled');
  handle.hidden = false;
  line.put(line.value);

  let hidden = 4; // pictures nobody sees, with both worlds in them, so that the line's first move does not have to wait
  view.renderer.setAnimationLoop((now) => {
    if (hidden) {
      hidden -= 1;
      view.split = hidden ? 0.5 : line.value;
      view.draw();
      return;
    }
    const ms = was === null ? 16.7 : now - was;
    was = now;
    const dt = Math.min(ms / 1000, 1);
    const begin = performance.now();
    setCalm();
    if (!paused) {
      elapsed += dt;
      for (let left = dt; left > 1e-6; left -= 0.05) sound.steps(advance(Math.min(left, 0.05)));
      captions.at(player.time);
      if (!calmly.matches) update(elapsed);
      sound.update(view.camera, dt, player.time);
      if (player.ended !== over) { over = player.ended; label(); }
    }
    const shot = stroll.frame(dt, view.camera.aspect); // the visitor walks while the recording is paused too
    if (shot) follow(shot); else aim(player.time);
    stats.choosing(); // after the camera: the line may rest on somebody in the picture
    view.draw();
    stats.cpu.push(performance.now() - begin);
    stats.frames.push(ms);
    if (!marks.first) { mark('first'); document.getElementById('world').classList.add('live'); }
    view.pace(ms);
    if (slow(ms, view.scale)) { view.renderer.setAnimationLoop(null); wanted = false; sound.set(false); stroll.stop(); giveUp(); }
  });
  new ResizeObserver(() => view.resize()).observe(canvas.parentElement);

  let wanted = Boolean(audio); // sound, while nothing is paused
  function label() { // each button says what pressing it does
    document.getElementById('pause').textContent = over ? 'Play again' : paused ? 'Play' : 'Pause';
    document.getElementById('sound').textContent = wanted ? 'Mute' : 'Unmute';
    document.getElementById('captions').textContent = captions.shown ? 'Hide captions' : 'Show captions';
  }
  const button = (id, press) => { const b = document.getElementById(id); b.disabled = false; b.addEventListener('click', press); };
  /** Sound on or off. Where the browser does not start it, the button offers it again. */
  async function hear(on) {
    label();
    if (!await sound.set(on) && wanted) { wanted = false; sound.set(false); label(); }
  }
  button('pause', () => {
    if (over) { over = false; line.release(); for (const w of worlds) w.seek(0); } else paused = !paused;
    if (wanted) hear(!paused); else label();
  });
  button('sound', () => { wanted = !wanted; hear(wanted && !paused); });
  button('captions', () => { captions.shown = !captions.shown; label(); });
  document.addEventListener('visibilitychange', () => { was = null; if (wanted) hear(!document.hidden && !paused); });
  stroll.open();
  if (audio) hear(!document.hidden); else label();
}
