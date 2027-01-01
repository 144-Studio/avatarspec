// A 3D body: walk it around with the keys or a tap, drag to turn it, wave, and hear it talk. The scene is the site's own (demo/3d/vrm-stage.js).
import { createRoamer } from '/gallery/3d/roam.js';
import { createStage } from '/gallery/3d/vrm-stage.js';
import { steer } from '/gallery/steer.js';
import { $, all, calm, data, getJson, hush, say, states, talks } from './page.js';
import { turning } from './turn.js';

const box = $('stage');
const canvas = box.querySelector('canvas');
const base = `/packages/${data.slug}/`;
const walk = document.querySelector('[data-do="walk"]');
const TALL = 1.6; // m: what the stage makes of any model
let stage = null;
const roamer = createRoamer({ tall: TALL, half: 0.42, speed: 0.8, fov: 24, yaw: Math.PI / 12, home: { tall: TALL * 1.36, y: TALL * 0.56 }, talk: { tall: TALL * 0.62, y: TALL * 0.77 } });
let wanted = 'idle';
const set = (s) => { wanted = s; if (data.moods.includes(s)) stage?.setState('idle', s); else stage?.setState(s); };
/** It stops, and turns to you if it had walked off: what it does next is in its face. */
const stand = () => { roamer.stop(); button(); roamer.attend(); };
const mark = states((s) => { stand(); set(s); for (const i of all('.sizes img')) i.src = data.stills[s]; });

/** The Walk button sends it round by itself, until it is pressed again or somebody steers. */
function button() {
  const on = roamer.strolling;
  if (walk.getAttribute('aria-pressed') === String(on)) return;
  walk.setAttribute('aria-pressed', String(on));
  walk.textContent = on ? data.say.stop : data.say.walk;
}
/** Before it walks: it stops talking, and is idle. */
const free = () => { hush(); if (wanted !== 'idle') { mark('idle'); set('idle'); } box.classList.add('used'); };

try {
  const [manifest, clips] = await Promise.all([getJson(`${base}avatar.json`), getJson('/gallery/3d/clips.json')]);
  const [model] = Object.keys(manifest.integrity).filter((f) => /^[a-z0-9-]+\.vrm$/.test(f));
  stage = await createStage(canvas, { modelUrl: base + model, integrity: manifest.integrity[model], body: manifest.body, clips, ground: getComputedStyle(box).backgroundColor, reducedMotion: calm.matches, dark: false, framing: { size: 1.36, y: 0.56 } });
  set(wanted);
  const follow = turning(canvas, roamer, { sweep: 2, slider: $('spin'), used: () => box.classList.add('used'), sent: free });
  stage.setRoamer(roamer);
  let steered = false;
  steer(canvas, {
    onchange: (way) => {
      const on = Boolean(way.x || way.y);
      if (on && !steered) free();
      steered = on;
      roamer.point(way);
    },
    actions: { Space: () => { hush(); roamer.attend(); stage.play('greet'); } },
  });
  const frame = () => { requestAnimationFrame(frame); follow(); button(); };
  frame();
  for (const b of all('[data-do]')) b.addEventListener('click', () => {
    hush();
    if (b !== walk) { roamer.attend(); stage.play(b.dataset.do); return; }
    if (roamer.strolling) { stand(); return; }
    free();
    roamer.stroll();
  });
  // Reduced motion: no gestures, and every state holds its pose. Steered, it goes in steps.
  const still = () => {
    stage.setReducedMotion(calm.matches);
    for (const b of all('[data-do]')) b.disabled = calm.matches;
  };
  calm.addEventListener('change', still);
  still();
  box.classList.add('ready');
} catch (e) {
  console.error('3D:', e);
  say(data.say.failed);
  canvas.hidden = true; // its picture stays
  for (const b of all('[data-do]')) b.disabled = true;
}

// A VRM model has five mouth shapes; the fifteen sounds share them.
const SHAPE = { aa: 'aa', E: 'ee', ih: 'ih', oh: 'oh', ou: 'ou', RR: 'oh', kk: 'ih', nn: 'ih', DD: 'ih', SS: 'ee', CH: 'ou', TH: 'ih' };
const SMALL = new Set(['kk', 'nn', 'DD', 'SS', 'CH', 'TH']);
let mouth = {};
let last = 0;
talks({
  start: () => {
    if (!stage) throw new Error('no model');
    stand();
    roamer.talk(true);
    mark('speaking');
    set('speaking');
    stage.setMouth(mouth); // the voice moves the mouth, not the state's own loop
    last = 0;
    box.classList.add('used');
  },
  frame: (s, tracks, t) => {
    const cue = s.playing ? s.utterance.cues.findLast((c) => c.t <= s.position) : null;
    const here = cue && s.position < cue.t + (cue.d ?? 90) + 40 ? cue : null;
    const now = here && SHAPE[here.viseme] ? { [SHAPE[here.viseme]]: here.weight * (SMALL.has(here.viseme) ? 0.45 : 1) } : {};
    const k = 1 - Math.exp(-(t - last) / 45);
    last = t;
    mouth = Object.fromEntries(['aa', 'ih', 'ou', 'ee', 'oh'].map((n) => [n, (mouth[n] ?? 0) + ((now[n] ?? 0) - (mouth[n] ?? 0)) * k]));
    stage.setMouth(mouth);
  },
  end: () => { roamer.talk(false); mouth = {}; stage?.setMouth(null); mark('idle'); set('idle'); },
});
