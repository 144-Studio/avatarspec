// The Wall: one recorded conversation on five bodies. <as-talk> plays the file, captions it and takes the interruption;
// on every frame each body below is handed the same moment of it, the same place to look and the same blink, and draws
// them its own way.

import '../../voice/as-talk.js';
import { dress } from '../voice/look.js';
import { middle, pointing } from '../voice/pointer.js';
import { captionPages, cutShort } from '../../voice/live.js';
import { Face, blinksAt } from '../../voice/face.js';
import { SETS } from '../../voice/mouth.js';
import { FORMAT, Performance } from '../../voice/performance.js';
import { Look, glanceAt, place } from '../../voice/turn.js';

const AGENT = 'juno', ANSWER = 'w3', PAUSE = 500; // the line Juno says after a cut, and the silence before it
const $ = (selector) => document.querySelector(selector);
/** Loads something, and tries once more if that fails: one dropped connection should not cost a body or the conversation. */
const twice = (load, first = load()) => first.catch(() => new Promise((r) => { setTimeout(r, 500); }).then(load));
const wall = $('#wall'), act = $('#act'), actNote = $('#act-note'), talk = $('as-talk'), still = matchMedia('(prefers-reduced-motion: reduce)'), file = talk.getAttribute('src');

// The big button above the wall starts, cuts in and starts again. The player keeps Pause and Captions, in the site's style.
const { play, interrupt, replay, save } = talk.buttons;
interrupt.hidden = replay.hidden = save.hidden = true;
dress(talk);
talk.classList.add('dressed');

/* ---------- the bodies ---------- */

/** A face file with its eyes taken out, so that the page can draw them, and its mouth shut while it listens. */
const EYES = new Set(['eye', 'white', 'pupil', 'lid']);
const blind = (data) => {
  const { turn } = data, { sil } = SETS[data.set], looks = Object.fromEntries(Object.entries(turn.looks).map(([k, l]) => [k, l.filter((p) => !EYES.has(turn.parts[p].kind))]));
  looks.listening = looks[sil] ?? looks[`${sil}.0`];
  return { ...data, lid: undefined, turn: { ...turn, looks } };
};
const face = async (name, change) => {
  const res = await fetch(new URL(`../voice/faces/${name}.json`, import.meta.url), { mode: 'same-origin' });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const f = new Face(change(await res.json()), AGENT);
  await f.ready;
  return f;
};
const open = (f) => !['idle', 'listening', f.closed].includes(f.now.split(' ')[0]);
/** A mouth shape for the bodies that have no face file. */
const shapeNow = (s) => (s.talking && s.playing ? talk.tracks.shape('shapes-6', s.utterance, s.position).shape : 'closed');

/** A line of text: a face made of characters, and the sentence as it is said. */
function textLine(figure) {
  const [left, mouth, right] = figure.querySelectorAll('.eyes i span'), words = figure.querySelector('.words');
  const MOUTH = { closed: '-', teeth: '=', open: 'o', wide: 'O', round: 'o', pucker: '.' };
  const narrow = matchMedia('(max-width: 720px)'), TILE = 50, LINE = 25; // on a phone it is one line: the last few words
  const set = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  const move = (el, x, y) => { el.style.transform = `translate(${x.toFixed(2)}ch, ${y.toFixed(3)}em)`; };
  return (s, t, { look: { eyes, head }, wide, blink }) => {
    const shape = shapeNow(s), cut = s.ended?.reason === 'interrupted', eye = blink ? '-' : wide ? 'O' : '•';
    set(left, eye);
    set(right, eye);
    set(mouth, s.talking ? MOUTH[shape] : cut || wide ? '_' : '‿');
    for (const el of [left, right]) move(el, eyes[0] * 0.24 + head[0] * 0.14, eyes[1] * 0.1 + head[1] * 0.05);
    move(mouth, head[0] * 0.2, head[1] * 0.07);
    const c = talk.live.caption(AGENT, t), said = c.cut ? cutShort(c.words, s.ended.heard) : c.words, now = s.talking ? c.now : said.length - 1; // it ends like the caption
    const page = captionPages(s.utterance?.words ?? [], TILE).find((p) => p.some(([, i]) => i === now)) ?? []; // every word of the line, so a cut moves no break
    let text = page.filter(([, i]) => i <= now).map(([, i]) => said[i].word).join(' ');
    if (narrow.matches && text.length > LINE) text = text.slice(-LINE).replace(/^\S*\s/, '');
    set(words, text);
    return shape !== 'closed';
  };
}

const eyeImage = (art) => { const img = new Image(); img.alt = ''; img.className = 'eye'; img.draggable = false; img.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -10 20 20" width="256" height="256">${art}</svg>`)}`; return img; };

/** A face file that looks around, with eyes that can go wide. `at` is where each eye is, in hundredths of the drawing. */
async function drawnFace(selector, name, { at, art, wideArt = art, grow = 1 }) {
  const f = await face(name, blind), eyes = at.map(([x, y]) => ({ kind: 'eye', box: [x - 10, y - 10, 20, 20] }));
  const pairs = at.map(([x, y]) => [art, wideArt].map((a) => { const img = eyeImage(a); img.style.left = `${x - 10}%`; img.style.top = `${y - 10}%`; f.element.append(img); return img; }));
  await Promise.all(pairs.flat().map((i) => i.decode()));
  wall.querySelector(`${selector} .body`).append(f.element);
  return (s, t, { reduced, look, wide, blink }) => {
    f.look = look;
    f.draw(s, talk.tracks, t, { reduced });
    if (s.ended?.reason === 'interrupted') f.element.style.transform = ''; // it freezes, like the others
    const size = wide ? grow : 1;
    for (const [i, [normal, big]] of pairs.entries()) {
      const to = place(eyes[i], f.data.turn.face, look.eyes, look.head), move = `translate(${(to.x * 5).toFixed(1)}%, ${(to.y * 5).toFixed(1)}%) scale(${(size * to.wide).toFixed(3)}, ${blink ? 0.1 : size})`;
      normal.style.visibility = wide ? 'hidden' : 'visible';
      big.style.visibility = wide ? 'visible' : 'hidden';
      normal.style.transform = big.style.transform = move;
    }
    return open(f);
  };
}

/** Real pixel art, 16 across. Everything moves a whole pixel at a time, the pupils too. */
async function sprite(canvas) {
  const DOWN = 'M0 0v1h3v1h1V1H3V0z', ROW = 100 / 16;
  const f = await face('pixel-art', (d) => blind({ ...d, turn: { ...d.turn, parts: d.turn.parts.map((p) => (p.art.includes(DOWN) ? { ...p, box: [p.box[0], p.box[1] - ROW, p.box[2], p.box[3] + ROW], art: p.art.replace(DOWN, 'M0 0h3v1H0zM3-1h1v1H3z') } : p)) } })), /* at rest the corner of its mouth turns up, not down */ c = canvas.getContext('2d'), PX = canvas.width / 16;
  const big = new OffscreenCanvas(canvas.width, canvas.height), step = (v) => (v < -0.33 ? -1 : v > 0.33 ? 1 : 0);
  // Its pupils have two rows. Below the middle they sit low in between and rise at the sides, which is all the arc that whole pixels can show.
  const dot = (colour, x, y, w = 1, h = 1) => { c.fillStyle = colour; c.fillRect(x * PX, y * PX, w * PX, h * PX); };
  let before = '';
  return (s, t, { reduced, look: { eyes }, wide, blink }) => {
    f.draw(s, talk.tracks, t, { reduced });
    const hop = reduced || !open(f) ? 0 : 1, x = step(eyes[0]), y = eyes[1] > 0.45 ? 1 : 0, key = [f.now, hop, x, y, wide, blink].join();
    if (key === before) return open(f);
    before = key;
    f.paint(big);
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.drawImage(big, 0, -hop * PX);
    dot('#ffc425', 2, 15, 12); // the shirt fills the row the hop leaves
    for (const left of [4, 9]) {
      if (blink) { dot('#603a14', left, 6 - hop, 3); continue; }
      dot('#ffffff', left, (wide ? 4 : 5) - hop, 3, wide ? 4 : 2); // taller eyes: it heard you
      dot('#3b2a22', left + 1 + x, (wide ? 5 : 5 + y) - hop, 1, wide ? 2 : 1);
    }
    return open(f);
  };
}

const bodies = new Map([['line', textLine(wall.querySelector('.line'))]]);
/** Adds a body when it is ready. One that does not load stays a plain tile, and the others carry on without it. */
const add = (name, make) => twice(make).then((draw) => { bodies.set(name, draw); }, (e) => { console.warn(`${name} stays blank:`, e); });

/* ---------- one mind: where to look, and when to blink ---------- */

const tiles = Object.fromEntries(['toy', 'line', 'buddy', 'drawn', 'pixels'].map((n) => [n, wall.querySelector(`.${n} .body`)]));
const gazes = Object.fromEntries(Object.keys(tiles).map((n) => [n, { x: 0, y: 0 }]));
const looks = Object.fromEntries(Object.keys(tiles).map((n) => [n, new Look()]));
let since = null, cutAt = null, startled = false, before = performance.now(), started = false;

/** Everybody looks at the same thing: the pointer, or else whatever goes by, or the invitation until somebody comes. */
function attend(now) {
  const ease = 1 - Math.exp(-Math.min(100, now - before) / 80), to = pointing(now), glance = to ? null : glanceAt(AGENT, now - (since ??= now) - 3000), at = to ?? (glance || started ? null : middle(act)), seen = {};
  before = now;
  for (const [name, g] of Object.entries(gazes)) {
    if (startled || talk.reduced) { g.x = g.y = 0; looks[name].reset(); seen[name] = looks[name].at(now, null); continue; } // straight at you, all on the same frame
    let [x, y] = glance ?? [0, 0];
    if (at) { const [cx, cy] = middle(tiles[name]); x = Math.tanh((at[0] - cx) / 220); y = Math.tanh((at[1] - cy) / 180); }
    seen[name] = looks[name].at(now, [x, y]);
    g.x += (x - g.x) * ease;
    g.y += (y - g.y) * ease;
  }
  return seen;
}

let last = {}, seen = true; // whether any of the wall is on screen
new IntersectionObserver((all) => { for (const e of all) seen = e.isIntersecting; }).observe(wall);
function frame() {
  requestAnimationFrame(frame);
  if (!talk.live) return;
  const now = performance.now(), t = talk.now, s = talk.live.at(AGENT, t), reduced = talk.reduced, cut = s.ended?.reason === 'interrupted';
  if (cut && !startled) { startled = true; cutAt = now; }
  if (startled && !cut && !waiting) startled = false; // it is talking again, or back at the start
  if (!seen) { label(s); return; } // nobody can see the bodies: draw nothing
  const look = attend(now);
  const blink = !startled && !reduced && blinksAt(AGENT, now), moving = {};
  for (const [name, draw] of bodies) moving[name] = draw(s, t, { reduced, gaze: gazes[name], look: look[name], wide: startled ? 1 : 0, blink });
  const dip = startled && !reduced && now - cutAt < 200 ? 1 - 0.02 * Math.sin((Math.PI * (now - cutAt)) / 200) : 1;
  for (const tile of Object.values(tiles)) tile.style.transform = dip === 1 ? '' : `scale(${dip.toFixed(4)})`;
  label(s);
  last = { t, talking: s.talking, moving, blink, startled, gaze: Object.fromEntries(Object.entries(gazes).map(([n, g]) => [n, [g.x, g.y]])), costMs: performance.now() - now };
}

/* ---------- starting, and cutting in ---------- */

let whole, answer, base, answered = false, waiting = false, trouble = false, trying = false; // trouble: the conversation did not load
const [word, key] = act.children;
function label(s) {
  const loading = trying || talk.loading, cutting = !loading && (talk.playing || waiting), text = loading ? 'Loading' : trouble ? 'Try again' : cutting ? 'Cut in' : talk.finished ? 'Hear it again' : talk.offset > 0 ? 'Resume' : 'Hear Juno';
  if (word.textContent !== text) { word.textContent = text; key.hidden = !cutting; }
  const idle = String(loading || (startled && !waiting && !s.talking)); // it has stopped already, or is loading
  if (act.getAttribute('aria-disabled') !== idle) act.setAttribute('aria-disabled', idle);
  const pausable = started && talk.playing && !waiting; // whenever the big button starts the sound, it is the only one that does
  if (play.hidden === pausable) {
    if (!pausable && talk.shadowRoot.activeElement === play) act.focus(); // somebody pressed Pause with a key
    play.hidden = !pausable;
  }
}

/** The last line on its own: what Juno says when it was you who cut in. */
function answerFile(script) {
  const { start } = script.utterances.get(ANSWER), p = new Performance({ ...script.header, durationMs: Math.round(script.duration - start) });
  for (const f of script.frames) if (f.at >= start) p.add({ ...f, at: f.at - start });
  return p.toString();
}

/** Loads another part of the same conversation. The sounds it has already unpacked stay, so Juno never waits for the network to answer. */
async function swap(text) {
  const kept = new Map();
  await Promise.all([...talk.sounds].map(([name, sound]) => sound.then(() => kept.set(name, sound), () => {}))); // one that failed is tried again
  await talk.load(text, base);
  talk.sounds = kept;
}

async function cutIn() {
  const at = performance.now();
  if (!talk.interrupt() || answered) return;
  answered = waiting = true;
  const { textContent: said } = talk.note;
  await new Promise((r) => { setTimeout(r, PAUSE - 10 - (performance.now() - at)); }); // starting takes the player a moment
  try { await swap(answer); talk.note.textContent = said; await talk.play(); if (talk.silent) talk.note.textContent = said; } finally { waiting = false; }
}

/** On a small screen part of the wall can be out of view: bring in the button, all five bodies and the captions. */
function show() {
  if (talk.captions.getBoundingClientRect().bottom > innerHeight || act.getBoundingClientRect().top < 0) act.scrollIntoView({ block: 'start', behavior: still.matches ? 'auto' : 'smooth' });
}

async function press() {
  if (trouble && !trying) {
    trying = true;
    actNote.textContent = 'Trying again.';
    await converse(true);
    trying = false;
  }
  if (waiting || !whole) return;
  if (talk.playing) { cutIn(); return; }
  if (talk.finished || (answered && !talk.offset)) { answered = false; await swap(whole); }
  started = true;
  show();
  talk.play();
}

/** The first press, when it came before the wall could answer it. `sound` was opened during that press. */
export async function begin(sound) {
  if (trouble) { sound?.close().catch(() => {}); return; } // the button now offers to try again
  talk.context ??= sound;
  trying = started = true;
  show();
  try { await talk.play(); } finally { trying = false; }
}

act.addEventListener('click', press);
wall.addEventListener('click', () => { if (talk.playing || !talk.finished) press(); });
// The space bar cuts in at once, on the way down. The button would also answer it on the way up: that one is dropped.
let held = false;
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { talk.stop(); return; }
  if (e.key !== ' ' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (held) { e.preventDefault(); return; }
  const on = e.composedPath()[0];
  if (on !== act && on.closest?.('button, a, input, select, textarea')) return; // Pause and Captions keep their own space bar
  if ((!talk.playing && !waiting) || !seen) return; // out of sight, the space bar scrolls the page as usual
  e.preventDefault();
  held = true;
  if (!e.repeat) press();
});
addEventListener('keyup', (e) => { if (e.key === ' ' && held) { e.preventDefault(); held = false; } });
addEventListener('blur', () => { held = false; });

/* ---------- starting up ---------- */

const NOTHING = JSON.stringify({ type: 'performance', format: FORMAT, cast: { [AGENT]: { name: 'Juno' } } });
/** Loads the conversation. Without it the bodies still come to life, silent, and the button offers to try again. */
async function converse(again = false) {
  const load = () => { talk.removeAttribute('src'); talk.setAttribute('src', file); return talk.ready; };
  try {
    await twice(load, again ? load() : talk.ready); // the player has already begun the first one
    base = talk.base;
    answer = answerFile(talk.script);
    whole = talk.script.toString();
    trouble = false;
    actNote.textContent = '';
  } catch (e) {
    console.warn('the conversation did not load:', e);
    trouble = true;
    if (!talk.live) await talk.load(NOTHING);
    talk.note.textContent = ''; // the big button says it, where it can be seen
    actNote.textContent = 'This conversation didn’t load.';
  }
}

/** Settles once the button can answer a press. */
export const loaded = converse().then(frame);
const ready = Promise.all([
  loaded,
  add('buddy', () => drawnFace('.buddy', 'gritty-sphinx', {
    at: [[54.67, 33.33], [78.67, 33.33]], art: '<circle r="7.5" fill="#1d1721"/>', grow: 1.22,
  })),
  add('drawn', () => drawnFace('.drawn', 'bears', {
    at: [[38, 44.1], [61.2, 43.1]],
    art: '<circle r="3.9" fill="#fff"/><circle r="3.2" fill="#2b201d"/><circle cx="-1.1" cy="-1.2" r="1.1" fill="#fff"/>',
    wideArt: '<circle r="5" fill="#fff"/><circle r="3.3" fill="#2b201d"/><circle cx="-1.1" cy="-1.2" r="1.1" fill="#fff"/>',
  })),
  add('pixels', () => sprite(wall.querySelector('.pixels canvas'))),
]);
// The 3D body is the only heavy one, so the page never waits for it: a picture of its first frame stands in.
const toy = ready.then(() => twice(() => import('./toy.js'))).then(({ createToy }) => twice(() => createToy(wall.querySelector('.toy canvas'), new URL('understudy-stack.vrm', import.meta.url)))).then((draw) => {
  bodies.set('toy', draw);
  requestAnimationFrame(() => requestAnimationFrame(() => wall.querySelector('.toy').classList.add('ready')));
}, (e) => { console.warn('the 3D character stays a picture:', e); });

/** For the checks and the film. */
window.wall = { talk, act, ready: Promise.all([ready, toy]), get last() { return last; } };
