// The 3D demo page: state, mood and event buttons, reduced motion, theme, and the model's size. It knows
// nothing about three.js; vrm-stage.js draws. The page loads exactly one model, by a fixed path: no URL
// parameter, file picker or drag-and-drop can change it.

import { createStage } from './vrm-stage.js';

const PACKAGE = '../../packages/polybot-l3/';
const MODEL = 'polybot.vrm';
// The 2D package shown beside it as a card: Disc, the smallest L0 package. It declares no card.height, so 1.6.
const CARD = { height: 1.6, src: (face) => `../../packages/minimal-l0/disc-${face}-512.png` };
const NAME = 'Polybot';
const $ = (id) => document.getElementById(id);
const all = (selector) => [...document.querySelectorAll(selector)];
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
    console.error('3D demo:', err);
    $('status').classList.add('failed');
    $('status').textContent = "The 3D model didn't load. Reload the page to try again.";
    return;
  }

  // A mood shows only while the state is idle, so choosing one sets the state to idle, and choosing a state clears
  // the mood: a pressed button is always one whose effect is on screen.
  const show = (nextState, nextMood) => {
    state = nextState;
    mood = nextMood;
    stage.setState(state, mood);
    for (const b of all('[data-state]')) b.setAttribute('aria-pressed', String(b.dataset.state === state));
    for (const b of all('[data-mood]')) b.setAttribute('aria-pressed', String(b.dataset.mood === mood));
    label();
  };
  for (const b of all('[data-state]')) b.addEventListener('click', () => show(b.dataset.state, null));
  for (const b of all('[data-mood]')) b.addEventListener('click', () => show('idle', mood === b.dataset.mood ? null : b.dataset.mood));
  for (const b of all('[data-event]')) b.addEventListener('click', () => stage.play(b.dataset.event));

  $('walk').addEventListener('change', () => stage.setWalking($('walk').checked));
  $('card').addEventListener('change', () => stage.setCard($('card').checked));
  stage.setCard($('card').checked);

  // Reduced motion stops the walk and the events, and holds each state's pose.
  const applyReduced = () => {
    const on = osReduced.matches || $('reduced').checked;
    stage.setReducedMotion(on);
    if (on) $('walk').checked = false;
    $('walk').disabled = on;
    $('reduced').disabled = osReduced.matches; // the system setting always wins, so the box cannot be unticked
    for (const b of all('[data-event]')) b.disabled = on;
  };
  applyReduced();
  $('reduced').addEventListener('change', applyReduced);
  osReduced.addEventListener('change', () => { if (osReduced.matches) $('reduced').checked = true; applyReduced(); });
  const applyTheme = () => stage.setTheme(isDark(), ground());
  new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  osDark.addEventListener('change', applyTheme);

  label();
  canvas.setAttribute('role', 'img');
  canvas.removeAttribute('aria-hidden');
  $('status').textContent = '';
  $('controls').disabled = false;
  stage.preloadCard([...all('[data-state]').map((b) => b.dataset.state), ...all('[data-mood]').map((b) => b.dataset.mood)]);

  const s = stage.stats();
  $('stats').textContent = `${s.triangles.toLocaleString('en')} triangles · ${s.skinnedMeshes} skinned mesh · ${s.materials} material`;
}

main();
