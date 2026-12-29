// A 3D body with a face that shows emotions: drag to turn it, choose how it feels, and hear it talk. The body is the one from
// the site's own wall (demo/wall/toy.js); its states are the package's own clips.
import { createClips } from '/gallery/3d/vrma.js';
import { createToy } from '/gallery/wall/toy.js';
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
let turn = 0;

function feel(name) {
  emotion = name;
  for (const b of feelings) b.setAttribute('aria-pressed', String(b.dataset.emotion === (name ?? 'none')));
}
/** Standing still, it moves by itself, so only the other states play a clip. */
function play(s) {
  mode = s;
  clips?.show(s === 'idle' ? null : s).catch((e) => { console.error('3D:', e); if (mode === s) say(data.say.failed); });
}
const mark = states((s) => { say(); feel(null); play(s); for (const i of all('.sizes img')) i.src = data.stills[s]; });
for (const b of feelings) b.addEventListener('click', () => {
  if (mode !== 'idle' && !speech) { mark('idle'); play('idle'); }
  feel(b.dataset.emotion === 'none' ? null : b.dataset.emotion);
});

try {
  const manifest = await getJson(`${base}avatar.json`);
  const draw = await createToy(canvas, base + manifest.body.model.file, { shot: [1.72, 0.68], integrity: manifest.integrity[manifest.body.model.file] ?? '' });
  clips = createClips(base, manifest);
  if (mode !== 'idle') play(mode); // chosen while it was loading
  turning(canvas, 1.5, (a) => { turn = a; box.classList.add('used'); });
  let seen = true;
  new IntersectionObserver((entries) => { seen = entries.at(-1).isIntersecting; }).observe(box);
  const frame = () => {
    requestAnimationFrame(frame);
    if (!seen) return;
    const [s, t] = speech ?? [QUIET, 0], reduced = calm.matches;
    draw(s, t, { reduced, turn, emotion, blink: !reduced && !emotion && blinksAt(data.slug, performance.now()), pose: clips.pose });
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
    mark('speaking');
    play('idle'); // the recording moves its mouth and hands, not the clip of its speaking state
    feel(felt);
    speech = [QUIET, 0];
  },
  frame: (s, tracks, t) => { speech = [s, t]; },
  end: () => { speech = null; mark('idle'); play('idle'); },
});
