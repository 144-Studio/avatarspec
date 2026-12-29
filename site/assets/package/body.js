// A 3D body: drag to turn it, walk it, wave, and hear it talk. The scene is the site's own (demo/3d/vrm-stage.js).
import { createStage } from '/gallery/3d/vrm-stage.js';
import { $, all, calm, data, getJson, hush, say, states, talks } from './page.js';
import { turning } from './turn.js';

const box = $('stage');
const canvas = box.querySelector('canvas');
const base = `/packages/${data.slug}/`;
const walk = document.querySelector('[data-do="walk"]');
let stage = null;
let wanted = 'idle';
const set = (s) => { wanted = s; if (data.moods.includes(s)) stage?.setState('idle', s); else stage?.setState(s); };
const mark = states((s) => { set(s); for (const i of all('.sizes img')) i.src = data.stills[s]; });

function walking(on) {
  walk.setAttribute('aria-pressed', String(on));
  walk.textContent = on ? data.say.stop : data.say.walk;
  stage.setWalking(on);
}

try {
  const [manifest, clips] = await Promise.all([getJson(`${base}avatar.json`), getJson('/gallery/3d/clips.json')]);
  const [model] = Object.keys(manifest.integrity).filter((f) => /^[a-z0-9-]+\.vrm$/.test(f));
  stage = await createStage(canvas, { modelUrl: base + model, integrity: manifest.integrity[model], body: manifest.body, clips, ground: getComputedStyle(box).backgroundColor, reducedMotion: calm.matches, dark: false, framing: { size: 1.36, y: 0.56 } });
  set(wanted);
  turning(canvas, 2, (a) => { stage.setSpin(a); box.classList.add('used'); });
  for (const b of all('[data-do]')) b.addEventListener('click', () => {
    hush();
    if (b !== walk) { stage.play(b.dataset.do); return; }
    const on = walk.getAttribute('aria-pressed') !== 'true';
    if (on) { mark('idle'); set('idle'); }
    walking(on);
  });
  // Reduced motion: no walk and no gestures, and every state holds its pose.
  const still = () => {
    if (calm.matches) walking(false);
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
    walking(false);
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
  end: () => { mouth = {}; stage?.setMouth(null); mark('idle'); set('idle'); },
});
