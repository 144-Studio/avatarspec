// The page: keys and thumbs in, the game's rules (game.js), the choice of clip (pose.js), the drawing (render.js),
// and the panels that say which picture is showing. No inline script or style (strict CSP), nothing fetched but this
// folder's own files, and no code from a package is ever run.

import { cleanName, labelFor } from '../../component/as-avatar.js';
import { steer } from '../steer.js';
import { TICKS, createWorld, movement, parseLevel, step } from './game.js';
import { ROWS } from './level.js';
import { loadPackage } from './package.js';
import { createPoser, describeMove } from './pose.js';
import { createReplay, pictureFor, withoutJumpClips } from './replay.js';
import { createView } from './render.js';

const $ = (id) => document.getElementById(id);
const game = $('game');
const canvas = $('view');
const say = $('say');
const STATES = ['idle', 'listening', 'thinking', 'working', 'speaking', 'needs-you', 'error', 'offline'];
const WORDS = { e: 'right', w: 'left' };

const view = createView(canvas);
const level = parseLevel(ROWS);
const packages = new Map(); // folder → loaded package
const osReduced = matchMedia('(prefers-reduced-motion: reduce)');

let world = createWorld(level);
let poser = createPoser(TICKS);
let pkg = null; // the package on screen, with the jump clips taken away if that box is ticked
let state = 'idle';
let reduced = osReduced.matches;
let replay = null; // a recording being played, or null
let recording = null; // recording.json, once fetched
let picture = null;
let move = movement(world);
let startedAt = null; // the tick of the first key, to time a round

// ---------- keys and thumbs ----------

// Left, right and Shift come from the demos' shared steering (../steer.js), on its sideways axis only. Jump is this
// game's own: it must know how long the key is held, and W and the up arrow mean "jump" here.
const held = { left: false, right: false, run: false, jump: false }; // the jump keys, and the buttons for thumbs
const KEYS = { KeyW: 'jump', ArrowUp: 'jump', Space: 'jump' };
let way = { x: 0, run: false }; // what the keyboard says, from steer()
steer(game, { axes: 'x', onchange: (next) => { if (next.x) stopReplay(); way = next; } });
const input = () => ({ x: Math.sign(way.x + (held.right ? 1 : 0) - (held.left ? 1 : 0)), run: way.run || held.run, jump: held.jump });
function release() {
  for (const k of Object.keys(held)) held[k] = false;
  for (const b of $('pad').querySelectorAll('button')) b.classList.remove('down');
  $('pad').querySelector('[data-key="run"]').setAttribute('aria-pressed', 'false');
}

game.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey) { release(); return; } // a shortcut, and a Mac never reports the key coming up
  if (e.target !== game) return; // a key on one of the game's own buttons belongs to the button
  if (e.code === 'Escape') { game.blur(); return; } // the keys go back to the page
  const digit = /^Digit([1-8])$/.exec(e.code);
  if (digit) { e.preventDefault(); if (!e.repeat) chooseState(STATES[digit[1] - 1]); return; }
  const key = KEYS[e.code];
  if (!key) return;
  e.preventDefault(); // the up arrow and Space would scroll the page
  stopReplay();
  held[key] = true;
});
// Anywhere on the page: a key that comes up after the focus moved must not stay held.
document.addEventListener('keyup', (e) => { const key = KEYS[e.code]; if (key) held[key] = false; });
game.addEventListener('focusout', (e) => { if (!game.contains(e.relatedTarget)) release(); });
window.addEventListener('blur', release);
document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });

for (const button of $('pad').querySelectorAll('button')) {
  const key = button.dataset.key;
  const set = (on) => { held[key] = on; button.classList.toggle('down', on); };
  button.addEventListener('contextmenu', (e) => e.preventDefault()); // a long press
  if (key === 'run') { // a switch: thumbs are busy with the other three
    button.addEventListener('click', () => { stopReplay(); held.run = !held.run; button.setAttribute('aria-pressed', String(held.run)); });
    continue;
  }
  button.addEventListener('pointerdown', (e) => { e.preventDefault(); stopReplay(); button.setPointerCapture(e.pointerId); set(true); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, () => set(false));
}

// ---------- choices ----------

function chooseState(next) {
  state = next;
  for (const radio of document.querySelectorAll('input[name="state"]')) radio.checked = radio.value === next;
  label();
}
$('states').addEventListener('change', (e) => { stopReplay(); chooseState(e.target.value); });
$('characters').addEventListener('change', (e) => { stopReplay(); show(e.target.value); });
$('reduced').checked = reduced;
$('reduced').addEventListener('change', (e) => { stopReplay(); reduced = e.target.checked; });
osReduced.addEventListener('change', () => { reduced = osReduced.matches; $('reduced').checked = reduced; });
$('without').addEventListener('change', () => { stopReplay(); dress(); });
$('again').addEventListener('click', () => { stopReplay(); restart(); game.focus(); });
$('replay').addEventListener('click', () => (replay ? stopReplay('Recording stopped.') : startReplay()));

function restart() {
  world = createWorld(level);
  poser = createPoser(TICKS);
  startedAt = null;
  say.textContent = '\u00a0';
}

const folder = () => document.querySelector('input[name="character"]:checked').value;

// The package as the game uses it: whole, or without the three clips this example adds.
function dress() {
  const whole = packages.get(folder());
  if (!whole) return;
  pkg = $('without').checked ? { ...whole, body: withoutJumpClips(whole.body) } : whole;
  poser = createPoser(TICKS);
  drawSheet(true);
  label();
}

async function show(dir) {
  try {
    if (!packages.has(dir)) packages.set(dir, await loadPackage(`characters/${dir}/avatar.json`));
    if (folder() !== dir) return; // another one was chosen meanwhile
    for (const [id, path] of [['file-manifest', 'avatar.json'], ['file-sheet', 'body/sheet.png'], ['file-atlas', 'body/sheet.json'], ['file-still', 'l0/idle.png'], ['file-licence', 'LICENCES.md']]) $(id).href = `characters/${dir}/${path}`;
    dress();
    game.classList.add('ready');
    schedule();
  } catch (error) {
    game.classList.add('failed');
    $('load').textContent = `Pocket could not be loaded: ${cleanName(error.message)}`;
  }
}

// ---------- what the page says ----------

const name = () => cleanName(pkg.manifest.name) || 'Avatar';
let labelled = '';
function label() {
  if (!pkg) return;
  const text = `${labelFor(pkg.manifest, state, state, name())}; ${describeMove(move)}, facing ${WORDS[move.facing]}`;
  if (text !== labelled) { labelled = text; canvas.setAttribute('aria-label', text); }
}

function announce(did) {
  for (const what of did) {
    if (what === 'letter') say.textContent = `Letter ${world.letters} of ${level.letters.length}.`;
    if (what === 'fell') say.textContent = 'Back to where you last stood.';
    if (what === 'delivered') {
      const seconds = Math.round((world.tick - (startedAt ?? 0)) / TICKS);
      const all = world.letters === level.letters.length;
      say.textContent = `Delivered ${world.letters} of ${level.letters.length} letters in ${seconds} seconds.${all ? ' Every one of them!' : ' Start again to find the rest.'}`;
    }
  }
}

// The sheet, half its size on a canvas of its own, with the frame on screen outlined.
const sheet = $('sheet');
const sheetCtx = sheet.getContext('2d');
let outlined = '';
function drawSheet(force = false) {
  if (!pkg || !picture) return;
  const key = `${picture.frame} ${picture.flip} ${picture.clip} ${state} ${describeMove(move)}`;
  if (key === outlined && !force) return;
  outlined = key;
  const { bitmap } = pkg;
  if (sheet.width !== bitmap.width / 2 || sheet.height !== bitmap.height / 2) { sheet.width = bitmap.width / 2; sheet.height = bitmap.height / 2; }
  sheetCtx.imageSmoothingEnabled = false;
  sheetCtx.clearRect(0, 0, sheet.width, sheet.height);
  sheetCtx.drawImage(bitmap, 0, 0, sheet.width, sheet.height);
  const r = picture.rect;
  sheetCtx.lineWidth = 4;
  sheetCtx.strokeStyle = getComputedStyle(sheet).getPropertyValue('--accent').trim() || '#2a50b8';
  sheetCtx.strokeRect(r.x / 2 + 2, r.y / 2 + 2, r.w / 2 - 4, r.h / 2 - 4);

  const why = picture.from === 'fallback' ? ' The package has no clip for this, so it shows its resting pose.' : picture.from === 'state' ? ' It is standing still, so the agent\'s state chooses the clip.' : '';
  $('trace-body').textContent = `${describeMove(move)}, facing ${WORDS[move.facing]}. The game asks for the clip ${picture.clip}.${why}`;
  $('trace-picture').textContent = `Animation ${picture.animation}, frame ${picture.frame}, at x ${r.x}, y ${r.y} on the sheet, ${pkg.body.fps} a second.${picture.flip ? ' Flipped by the game to face left.' : ''}`;
  $('trace-agent').textContent = state === 'idle' ? 'Idle: no label and no badge.'
    : `${labelFor(pkg.manifest, state, state, name())}. The label over Pocket says so whatever the body does${['needs-you', 'error', 'offline'].includes(state) ? ', and the badge is the host\'s own' : ''}.`;
}

// ---------- the recording ----------

const checks = $('checks');
const variant = () => `${folder()}${$('without').checked ? ', without the jump clips' : ''}${reduced ? ', reduced motion' : ''}`;

async function startReplay() {
  if (!pkg) return;
  try {
    if (!recording) {
      const res = await fetch('recording.json', { credentials: 'same-origin', mode: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      recording = await res.json();
    }
  } catch (error) {
    say.textContent = `The recording could not be loaded: ${cleanName(error.message)}`;
    return;
  }
  release();
  restart();
  const expected = recording.expected[variant()] ?? null;
  replay = { run: createReplay(recording, ROWS, pkg, { reduced }), expected, right: 0, seen: 0 };
  world = replay.run.world;
  checks.replaceChildren(...recording.checkpoints.map((c) => {
    const li = document.createElement('li');
    const mark = document.createElement('span');
    const time = document.createElement('span');
    const text = document.createElement('span');
    time.className = 'time';
    time.textContent = `${(c.tick / TICKS).toFixed(1)} s`;
    text.textContent = c.name;
    li.append(mark, time, text);
    return li;
  }));
  $('replay').textContent = 'Stop the recording';
  say.textContent = expected ? 'Playing the recording.' : 'Playing the recording. It has no expected pictures for this combination of choices, so nothing is compared.';
}

function stopReplay(message) {
  if (!replay) return;
  replay = null;
  $('replay').textContent = 'Play the recording';
  if (message) say.textContent = message;
}

function replayTick() {
  const now = replay.run.next();
  if (!now) {
    const { expected, right, seen } = replay;
    stopReplay(expected ? `The recording is over: ${right} of ${seen} pictures were the expected ones.` : 'The recording is over.');
    return null;
  }
  if (now.state !== state) chooseState(now.state);
  const i = recording.checkpoints.findIndex((c) => c.tick === now.tick);
  if (i !== -1) {
    const li = checks.children[i];
    const want = replay.expected?.[i];
    const got = now.picture;
    const same = !want || (want.clip === got.clip && want.frame === got.frame && want.flip === got.flip);
    replay.seen += 1;
    if (same) replay.right += 1;
    for (const other of checks.children) other.classList.remove('now');
    li.classList.add('now');
    li.firstChild.textContent = want ? (same ? '✓' : '✗') : '·';
    li.firstChild.className = same ? '' : 'bad';
    li.lastChild.textContent = `${recording.checkpoints[i].name}: ${got.frame}${got.flip ? ', flipped' : ''}${same ? '' : ` (expected ${want.frame}${want.flip ? ', flipped' : ''})`}`;
  }
  return now;
}

// ---------- the loop: whole ticks of 1/60 s, however often the screen draws ----------

let raf = 0;
let last = 0;
let owed = 0;
let visible = true;

function tick() {
  if (replay) {
    const now = replayTick();
    if (now) { move = now.move; picture = now.picture; announce(now.did); return; }
  }
  const keys = input();
  if (startedAt === null && (keys.x || keys.jump)) startedAt = world.tick;
  announce(step(world, keys));
  move = movement(world);
  picture = pictureFor(pkg, poser.next(world.tick, move, state, pkg.body, { reduced }), move.facing);
}

function frame(now) {
  raf = 0;
  owed = Math.min(owed + (now - last) / 1000, 0.1); // a long pause is not made up for
  last = now;
  while (owed >= 1 / TICKS) { tick(); owed -= 1 / TICKS; }
  if (!picture) tick();
  view.draw({ world, pkg, picture, state, reduced });
  const count = `Letters ${world.letters} of ${level.letters.length}`;
  if ($('count').textContent !== count) $('count').textContent = count;
  drawSheet();
  label();
  schedule();
}
function schedule() {
  if (!raf && pkg && visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); }
}

new ResizeObserver(() => { view.resize(); if (pkg && picture) view.draw({ world, pkg, picture, state, reduced }); }).observe(game);
new IntersectionObserver((entries) => { visible = entries.at(-1).isIntersecting; schedule(); }).observe(game);
document.addEventListener('visibilitychange', schedule);
view.resize();
show(folder());
