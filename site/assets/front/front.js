// The home page's stage: one agent, seven bodies. A name redraws the five that can be drawn from one, and a state changes
// all seven at once. The page itself, and everything it starts with, comes from site/front/front.mjs.
import { drawer, seedOf, warmOn } from '/assets/draw/draw.js';
import './crowd.js';

// Parts of the old home page that live elsewhere now. What follows the # never reaches the server, so it is forwarded here.
const MOVED = { '#wall': '/gallery/voice/#wall', '#wall-title': '/gallery/voice/#wall-title', '#act': '/gallery/voice/#act', '#levels-title': '/spec/#6-1-the-four-levels' };
const forward = () => { if (Object.hasOwn(MOVED, location.hash)) location.replace(MOVED[location.hash]); };
forward();
addEventListener('hashchange', forward);

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const [photo, input, say, meet, heard, trouble] = ['photo', 'name', 'say', 'meet', 'heard', 'trouble'].map($);
const play = document.querySelector('.play');
const data = JSON.parse(photo.dataset.home);
const cast = [...photo.querySelectorAll('.one')];
const buttons = [...document.querySelectorAll('.doing button')];
const slot = (b) => Number(b.dataset.slot);
const front = () => cast.find((b) => slot(b) === 0);
const pause = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
let name = data.name;
let state = 'idle';
let touched = false; // whether anybody has used the stage
let turn = 0; // the newest drawing asked for: an older one that comes back late is dropped

// ---------- drawing ----------

const getJson = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return r.json(); };
let kept = null;
/** The first name in every state, so the first press is instant. */
const firstName = () => (kept ??= getJson('/assets/front/cast.json').catch((e) => { kept = null; throw e; }));
/** The five that any name can be drawn for. Nothing they need is downloaded until somebody reaches for the controls. */
const drawers = new Map(cast.map((b) => b.dataset.id).filter((id) => !data.pictures[id]).map((id) => [id, drawer(id)]));
warmOn(play, ...drawers.values());

async function source(id, n, s) {
  if (data.pictures[id]) return data.pictures[id][s];
  if (n !== data.name) return drawers.get(id).picture(n, s, { transparent: true });
  const svg = (await firstName())[id][s];
  return `data:image/svg+xml,${encodeURIComponent(calm.matches ? svg.replace(/<style.*?<\/style>/gs, '') : svg)}`; // its styles are its blinking and talking
}
/** An image the browser can show at once. */
async function ready(src) {
  const img = new Image(512, 512);
  img.alt = '';
  img.src = src;
  await img.decode();
  return img;
}

/** Everybody at once: nobody changes until all of them can, so the stage never shows two names or two states. */
async function draw() {
  turn += 1;
  const me = turn;
  const [n, s] = [name, state];
  let all;
  let colour = 0;
  try {
    all = await Promise.all(cast.map(async (b) => ready(await source(b.dataset.id, n, s))));
    if (n !== data.name) colour = parseInt((await seedOf(n)).slice(0, 2), 16) % 6;
  } catch (e) {
    if (me !== turn) return false;
    console.error('draw:', e);
    trouble.textContent = 'That didn’t load. Check your connection and try again.'; // the stage keeps the name and faces it has
    return false;
  }
  if (me !== turn) return false;
  trouble.textContent = '';
  photo.dataset.state = s;
  photo.dataset.colour = colour;
  cast.forEach((b, i) => { const img = b.querySelector('img'); if (img.getAttribute('src') !== all[i].getAttribute('src')) img.replaceWith(all[i]); });
  say.querySelector('b').textContent = n;
  say.querySelector('span').textContent = data.say[s];
  robot?.set(s);
  link(n);
  return true;
}
let shown = data.name; // the name on the stage
function link(n = shown) {
  shown = n;
  const { id } = front().dataset;
  meet.firstChild.textContent = `Meet ${data.titles[id]} `;
  meet.href = `/packages/${id}/${drawers.has(id) && n !== data.name ? `#name=${encodeURIComponent(n)}` : ''}`;
}
let telling = 0;
/** Says who the agent is and what it is doing, once typing rests. */
const tell = () => { clearTimeout(telling); telling = setTimeout(() => { heard.textContent = `${name} ${data.say[state]}.`; }, 400); };
const hop = (b, delay = 0) => {
  if (calm.matches) return;
  b.querySelector('.pose').animate([{ scale: '1 1' }, { scale: '0.98 1.08', easing: 'cubic-bezier(0.4, 0, 0.6, 1)' }, { scale: '1 1' }], { duration: 380, delay, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
};

async function be(s, { quiet = false } = {}) {
  state = s;
  for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.state === s));
  if (!await draw()) return;
  if (s === 'glad') for (const b of cast) hop(b, Math.abs(slot(b)) * 40);
  if (!quiet) tell();
}
let hello = 0;
for (const b of buttons) b.addEventListener('click', () => { touched = true; clearTimeout(hello); be(b.dataset.state); });

// ---------- the name ----------

let roll = 0; // the newest name asked for
const call = (n) => { name = n; return draw(); };
input.addEventListener('focus', () => { touched = true; input.select(); });
input.addEventListener('input', () => {
  touched = true;
  roll += 1;
  call(input.value.replace(/\p{C}/gu, '').trim() || data.name).then((ok) => { if (ok) tell(); });
});
input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });

const bag = [];
/** Every name in the pool comes up once before any comes up again. */
const next = () => {
  if (!bag.length) bag.push(...data.pool.filter((n) => n !== name).map((n) => [Math.random(), n]).sort(([a], [b]) => a - b).map(([, n]) => n));
  return bag.pop();
};
$('shuffle').addEventListener('click', async () => {
  touched = true;
  roll += 1;
  const me = roll;
  // Three casts go by and the fourth stays. Typing, or another press, takes over at once.
  for (let left = calm.matches ? 0 : 3; left >= 0; left--) {
    const n = next();
    input.value = n;
    const ok = await call(n);
    if (me !== roll) return;
    if (!ok && trouble.textContent) return;
    if (left) await pause(70);
    if (me !== roll) return;
  }
  for (const b of cast) hop(b, Math.abs(slot(b)) * 30);
  tell();
});

// ---------- who stands in front ----------

function bring(by) {
  const half = (cast.length - 1) / 2;
  for (const b of cast) {
    let to = slot(b) - by;
    const round = Math.abs(to) > half; // round the back, from one end of the row to the other
    if (round) { to -= Math.sign(to) * cast.length; b.classList.add('away'); }
    b.dataset.slot = to;
    b.style.setProperty('--wait', `${Math.abs(to) * 30}ms`);
    b.setAttribute('aria-label', to ? `Bring ${data.titles[b.dataset.id]} to the front` : 'Say hi');
    if (round) { b.getBoundingClientRect(); requestAnimationFrame(() => b.classList.remove('away')); }
  }
  link();
  heard.textContent = `${data.titles[front().dataset.id]} is in front.`;
  stand();
}
let dragged = false;
for (const b of cast) {
  b.style.setProperty('--wait', `${Math.abs(slot(b)) * 30}ms`); // a state starts in front and reaches the ends a moment later
  b.addEventListener('click', () => {
    touched = true;
    if (slot(b)) { bring(slot(b)); return; }
    if (robot) robot.greet(); else hop(b);
    if (state !== 'idle') return;
    be('glad', { quiet: true }); // it says hi back
    clearTimeout(hello);
    hello = setTimeout(() => { if (state === 'glad') be('idle', { quiet: true }); }, 1400);
  });
}
photo.addEventListener('keydown', (e) => {
  const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!by || !e.target.closest('.one')) return;
  e.preventDefault();
  touched = true;
  bring(by);
  front().focus();
});
// A swipe brings the next one round. A drag that turned the 3D one, or a swipe, is not also a press.
let swipe = null;
photo.addEventListener('pointerdown', (e) => { dragged = false; if (e.pointerType === 'touch' && !e.target.closest('canvas')) swipe = e.clientX; });
photo.addEventListener('pointerup', (e) => {
  if (swipe === null) return;
  const d = e.clientX - swipe;
  swipe = null;
  if (Math.abs(d) <= 36) return;
  touched = dragged = true;
  bring(d < 0 ? 1 : -1);
});
photo.addEventListener('pointercancel', () => { swipe = null; });
photo.addEventListener('click', (e) => { if (dragged && e.detail && e.target.closest('.one')) { e.stopPropagation(); e.preventDefault(); } }, true);

// ---------- they lean towards the pointer ----------

const lean = cast.map((b) => ({ b, el: b.querySelector('.lean'), tilt: 0, near: 0 }));
let point = null;
let looking = false;
function look() {
  const { width } = photo.getBoundingClientRect();
  const boxes = lean.map(({ b }) => b.getBoundingClientRect()); // measured together, before anything moves
  looking = false;
  lean.forEach((l, i) => {
    const x = point ? (point - boxes[i].left - boxes[i].width / 2) / width : 0;
    const near = point ? Math.max(0, 1 - Math.abs(x) * 5) : 0;
    const tilt = point ? Math.max(-1, Math.min(1, x * 2.4)) * 5 * (1 - near * 0.6) : 0;
    l.tilt += (tilt - l.tilt) * 0.16;
    l.near += (near - l.near) * 0.16;
    if (Math.abs(tilt - l.tilt) > 0.02 || Math.abs(near - l.near) > 0.02) looking = true;
    l.el.style.setProperty('--tilt', l.tilt.toFixed(2));
    l.el.style.setProperty('--sink', (Math.abs(l.tilt) * 0.9).toFixed(2));
    l.el.style.setProperty('--near', (1 + l.near * 0.04).toFixed(3));
  });
  if (looking) requestAnimationFrame(look);
}
const see = (x) => { point = x; if (!looking) { looking = true; requestAnimationFrame(look); } };
photo.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch' && !calm.matches) see(e.clientX); });
photo.addEventListener('pointerleave', () => see(null));

// ---------- the 3D one: its model loads only when it steps to the front ----------

const BODY = 'polybot-l3';
let robot = null;
let asked = 0;
async function stand() {
  const b = front();
  asked += 1;
  const me = asked;
  if (robot && robot.b !== b) { robot.end(); robot = null; }
  if (robot || b.dataset.id !== BODY) return;
  await pause(320); // after the move
  if (me !== asked) return;
  const base = `/packages/${BODY}/`;
  const canvas = document.createElement('canvas');
  b.querySelector('.pose').append(canvas);
  let stage;
  try {
    const [{ createStage }, manifest, clips] = await Promise.all([import('/gallery/3d/vrm-stage.js'), getJson(`${base}avatar.json`), getJson('/gallery/3d/clips.json')]);
    if (me !== asked) { canvas.remove(); return; }
    const model = Object.keys(manifest.integrity).find((f) => /^[a-z0-9-]+\.vrm$/.test(f));
    stage = await createStage(canvas, { modelUrl: base + model, integrity: manifest.integrity[model], body: manifest.body, clips, ground: null, reducedMotion: calm.matches, dark: false });
  } catch (e) {
    console.warn('3D: its picture stays:', e);
    canvas.remove();
    return;
  }
  if (me !== asked) { stage.dispose(); canvas.remove(); return; }
  const set = (s) => (s === 'glad' ? stage.setState('idle', 'glad') : stage.setState(s));
  let from = null;
  let angle = 0;
  canvas.addEventListener('pointerdown', (e) => { from = [e.clientX, angle]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!from) return;
    const d = e.clientX - from[0];
    if (Math.abs(d) > 4) dragged = true;
    angle = from[1] + (d / canvas.clientWidth) * Math.PI * 1.6;
    stage.setSpin(angle);
  });
  for (const end of ['pointerup', 'pointercancel']) canvas.addEventListener(end, () => { from = null; });
  const still = () => stage.setReducedMotion(calm.matches);
  calm.addEventListener('change', still);
  set(photo.dataset.state ?? 'idle');
  robot = {
    b, set,
    greet: () => stage.play('greet'),
    end: () => { calm.removeEventListener('change', still); b.classList.remove('in-3d'); setTimeout(() => { stage.dispose(); canvas.remove(); }, 350); },
  };
  await new Promise((ok) => { requestAnimationFrame(() => requestAnimationFrame(ok)); });
  if (robot?.b === b) b.classList.add('in-3d');
}

// ---------- the opening: once, under six seconds, showing what the buttons do. Any use of the stage ends it. ----------

async function opening() {
  await Promise.all([firstName(), document.fonts.ready]);
  await pause(900);
  for (const [s, ms] of [['thinking', 1100], ['working', 1000], ['needs-you', 1200], ['glad', 1000], ['idle', 0]]) {
    if (touched) return;
    if (document.hidden || calm.matches) { if (state !== 'idle') be('idle', { quiet: true }); return; }
    await be(s, { quiet: true });
    await pause(ms);
  }
}
if (!calm.matches && !document.hidden && scrollY < 200) opening().catch(() => {}); else firstName().catch(() => {});
calm.addEventListener('change', () => { see(null); draw(); });
