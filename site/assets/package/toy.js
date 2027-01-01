// A 3D body with a face that shows emotions: walk it around with the keys or a tap, drag to turn it, choose how it feels, and hear it talk. The body is the one from
// the site's own wall (demo/wall/toy.js); its states are the package's own clips.
import { createRoamer } from '/gallery/3d/roam.js';
import { createClips } from '/gallery/3d/vrma.js';
import { createToy } from '/gallery/wall/toy.js';
import { steer } from '/gallery/steer.js';
import { blinksAt } from '/voice/face.js';
import { $, all, calm, data, getJson, hush, say, states, talks } from './page.js';
import { turning } from './turn.js';

const box = $('stage');
const canvas = box.querySelector('canvas');
const base = `/packages/${data.slug}/`;
const feelings = all('[data-emotion]');
const QUIET = { state: 'idle', talking: false, playing: false, utterance: null, position: 0, ended: null, userSpeaking: false };
let clips = null;
let mode = 'idle';
let emotion = null;
let speech = null; // [what the recording says now, its time]
const TALL = 1.225; // m: Understudy's height in its file
const SHOT = [1.72, 0.68]; // its poster shows the same
const CYCLE = [0.9, 0.42 * TALL]; // its walk clip: seconds, and metres that the feet cover (the package's README)
const view = { tall: SHOT[0], y: SHOT[1], lift: 0.16 }; // as toy.js frames it
const roamer = createRoamer({ tall: TALL, half: 0.36, speed: CYCLE[1] / CYCLE[0], fov: 22, yaw: 0.2, home: view, talk: view });
let legs = false; // the walk clip is on
let stride = 0; // seconds into it

function feel(name) {
  emotion = name;
  for (const b of feelings) b.setAttribute('aria-pressed', String(b.dataset.emotion === (name ?? 'none')));
}
/** Standing still, it moves by itself, so only the other states play a clip. */
function play(s) {
  mode = s;
  clips?.show(s === 'idle' ? null : s).catch((e) => { console.error('3D:', e); if (mode === s) say(data.say.failed); });
}
/** It stops, and turns to you if it had walked off: what it does next is in its face. */
const stand = () => { roamer.stop(); legs = false; roamer.attend(); };
/** Before it walks: it stops talking, and is idle. What it feels stays. */
const free = () => { hush(); if (mode !== 'idle') { mark('idle'); play('idle'); } box.classList.add('used'); };
const mark = states((s) => { stand(); say(); feel(null); play(s); for (const i of all('.sizes img')) i.src = data.stills[s]; });
for (const b of feelings) b.addEventListener('click', () => {
  if (mode !== 'idle' && !speech) { mark('idle'); play('idle'); }
  roamer.attend();
  feel(b.dataset.emotion === 'none' ? null : b.dataset.emotion);
});

try {
  const manifest = await getJson(`${base}avatar.json`);
  const draw = await createToy(canvas, base + manifest.body.model.file, { shot: SHOT, integrity: manifest.integrity[manifest.body.model.file] ?? '' });
  clips = createClips(base, manifest);
  if (mode !== 'idle') play(mode); // chosen while it was loading
  clips.ready('locomotion.walk').catch((e) => console.error('3D:', e)); // so its first step isn't a slide
  const follow = turning(canvas, roamer, { sweep: 1.5, slider: $('spin'), used: () => box.classList.add('used'), sent: free });
  let steered = false;
  steer(canvas, {
    onchange: (way) => {
      const on = Boolean(way.x || way.y);
      if (on && !steered) free();
      steered = on;
      roamer.point(way);
    },
  });
  let seen = true;
  new IntersectionObserver((entries) => { seen = entries.at(-1).isIntersecting; }).observe(box);
  let last = performance.now();
  const frame = () => {
    requestAnimationFrame(frame);
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!seen) return;
    roamer.step(dt, canvas.clientWidth / canvas.clientHeight, calm.matches);
    follow();
    stride += (dt * roamer.speed * CYCLE[0]) / CYCLE[1]; // the feet keep pace with the floor
    if (roamer.moving !== legs) {
      legs = roamer.moving;
      if (legs) { stride = 0; clips.show('locomotion.walk', { at: () => stride }).catch((e) => console.error('3D:', e)); } else play(mode);
    }
    const [s, t] = speech ?? [QUIET, 0], reduced = calm.matches;
    draw(s, t, { reduced, turn: roamer.facing, place: roamer, emotion, blink: !reduced && !emotion && blinksAt(data.slug, performance.now()), pose: clips.pose });
  };
  frame();
  requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('ready')));
} catch (e) {
  console.error('3D:', e);
  clips = null;
  say(data.say.failed);
  canvas.hidden = true; // its picture stays
  for (const b of feelings) b.disabled = true;
}

talks({
  start: () => {
    if (!clips) throw new Error('no model');
    const felt = emotion;
    stand();
    roamer.talk(true);
    mark('speaking');
    play('idle'); // the recording moves its mouth and hands, not the clip of its speaking state
    feel(felt);
    speech = [QUIET, 0];
  },
  frame: (s, tracks, t) => { speech = [s, t]; },
  end: () => { roamer.talk(false); speech = null; mark('idle'); play('idle'); },
});
