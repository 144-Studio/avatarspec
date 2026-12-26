// The 3D demo page: state, mood and event buttons, reduced motion, theme, and the frame-time readout. It knows
// nothing about three.js; vrm-stage.js draws. The page loads exactly one model, by a fixed path: no URL
// parameter, file picker or drag-and-drop can change it.

import { createStage } from './vrm-stage.js';

const PACKAGE = '../../packages/polybot-l3/';
const MODEL = 'polybot.vrm';
// The 2D package shown beside it as a card: Disc, the smallest L0 package. It declares no card.height, so 1.6.
const CARD = { height: 1.6, src: (state, mood) => `../../packages/minimal-l0/disc-${state === 'idle' && mood ? mood : state}-512.png` };
const NAME = 'Polybot';
const STATES = ['idle', 'listening', 'thinking', 'working', 'speaking', 'needs-you', 'error', 'offline'];
const MOODS = ['glad', 'curious', 'sheepish'];
const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const osReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const osDark = window.matchMedia('(prefers-color-scheme: dark)');
// The site chrome owns the theme: an explicit [data-theme] on the document wins, else the system setting.
const isDark = () => {
  const t = document.documentElement.dataset.theme;
  return t === 'dark' || (t !== 'light' && osDark.matches);
};
const token = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
const ground = () => token('--tile', '#f1efea');

let state = 'idle';
let mood = null;
let labels = {};

function button(group, text, pressed, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.setAttribute('aria-pressed', String(pressed));
  b.addEventListener('click', onClick);
  group.append(b);
  return b;
}

function press(group, text) {
  for (const b of group.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.textContent === text));
}

function label() {
  const text = labels[state].replace('{name}', NAME) + (state === 'idle' && mood ? `, ${mood}` : '');
  canvas.setAttribute('aria-label', text);
  $('label').textContent = text;
}

async function json(url) {
  const res = await fetch(url, { credentials: 'same-origin', mode: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer' });
  if (!res.ok) throw new Error(`${url.split('/').pop()} fetch failed (${res.status})`);
  return res.json();
}

async function main() {
  $('reduced').checked = osReduced.matches;
  let stage;
  try {
    const [manifest, clips] = await Promise.all([json(`${PACKAGE}avatar.json`), json('clips.json')]);
    labels = manifest.label;
    stage = await createStage(canvas, {
      modelUrl: PACKAGE + MODEL, integrity: manifest.integrity?.[MODEL], body: manifest.body, clips,
      card: { ...CARD, ground: token('--ground', '#f4f1ea') }, // light in both themes, so the card's dark marks stay visible
      ground: ground(), reducedMotion: osReduced.matches, dark: isDark(),
    });
  } catch (err) {
    $('status').textContent = `The model did not load (${String(err && err.message || err).slice(0, 120)}).`;
    return;
  }

  for (const s of STATES) {
    button($('states'), s, s === state, () => { state = s; stage.setState(s); press($('states'), s); label(); });
  }
  for (const m of MOODS) {
    button($('moods'), m, false, () => {
      mood = mood === m ? null : m;
      stage.setMood(mood);
      press($('moods'), mood || '');
      label();
    });
  }
  for (const b of document.querySelectorAll('[data-event]')) b.addEventListener('click', () => stage.play(b.dataset.event));

  $('walk').addEventListener('change', () => stage.setWalking($('walk').checked));
  $('card').addEventListener('change', () => stage.setCard($('card').checked));
  stage.setCard($('card').checked);

  // Reduced motion stops the walk and the events, and holds each state's pose.
  const applyReduced = () => {
    const on = osReduced.matches || $('reduced').checked;
    stage.setReducedMotion(on);
    if (on) $('walk').checked = false;
    $('walk').disabled = on;
    for (const b of document.querySelectorAll('[data-event]')) b.disabled = on;
  };
  applyReduced();
  $('reduced').addEventListener('change', applyReduced);
  osReduced.addEventListener('change', () => { if (osReduced.matches) $('reduced').checked = true; applyReduced(); });
  const applyTheme = () => stage.setTheme(isDark(), ground());
  new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  osDark.addEventListener('change', applyTheme);

  label();
  const show = () => {
    const s = stage.stats();
    $('stats').textContent = `${s.triangles.toLocaleString('en')} triangles · ${s.skinnedMeshes} skinned mesh · ${s.materials} material · ${s.frameMs.toFixed(1)} ms per frame`;
  };
  show();
  setInterval(show, 1000);
}

main();
