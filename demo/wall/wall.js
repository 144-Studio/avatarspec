// The Wall: one recorded conversation on five bodies. <as-talk> plays the file, captions it and takes the interruption;
// on every frame each body below is handed the same moment of it, the same place to look and the same blink, and draws
// them its own way.

import '../../voice/as-talk.js';
import { captionPages, cutShort } from '../../voice/live.js';
import { Face, blinksAt } from '../../voice/face.js';
import { SETS } from '../../voice/mouth.js';
import { Performance } from '../../voice/performance.js';

const AGENT = 'juno', ANSWER = 'w3', PAUSE = 500; // the line Juno says after a cut, and the silence before it
const $ = (selector) => document.querySelector(selector);
const wall = $('#wall'), act = $('#act'), talk = $('as-talk'), still = matchMedia('(prefers-reduced-motion: reduce)');

// The big button on the wall starts, cuts in and starts again. The player keeps Pause and Captions, in the site's style.
const { play, interrupt, replay, save } = talk.buttons;
interrupt.hidden = replay.hidden = save.hidden = true;
const look = new CSSStyleSheet();
look.replaceSync(`
.caption { margin: 12px auto 10px; max-width: 44ch; background: #16181a; color: #f8f8f5; }
.caption b { color: #aeb7ff; }
button { border: 0; padding: 0 18px; border-radius: var(--as-radius); background: var(--as-surface); color: var(--as-ink); font: 600 var(--as-text-sm)/1 var(--as-font-mono); }
button:hover { background: var(--as-surface-2); }
button:focus-visible { outline: 2px solid var(--as-signal); }
.note { color: var(--as-ink-soft); font-size: var(--as-text-sm); }
`);
talk.shadowRoot.adoptedStyleSheets.push(look);

/* ---------- the bodies ---------- */

/** A face file with its eyes taken out, so that the page can move them, and its mouth shut while it listens. */
const blind = (data, eyes) => {
  const out = (svg) => svg.replace(eyes, ''), all = (m) => (Array.isArray(m) ? m.map(out) : out(m));
  const d = { ...data, lid: undefined, pre: out(data.pre), post: out(data.post), rest: out(data.rest) };
  d.mouths = Object.fromEntries(Object.entries(data.mouths).map(([k, m]) => [k, all(m)]));
  d.listening = d.pre + [d.mouths[SETS[d.set].sil]].flat()[0] + d.post;
  return d;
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
  const eyes = figure.querySelector('.eyes i'), words = figure.querySelector('.words');
  const MOUTH = { closed: '-', teeth: '=', open: 'o', wide: 'O', round: 'o', pucker: '.' };
  const narrow = matchMedia('(max-width: 720px)'), TILE = 50, LINE = 25; // on a phone it is one line: the last few words
  const set = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  return (s, t, { gaze, wide, blink }) => {
    const shape = shapeNow(s), cut = s.ended?.reason === 'interrupted', eye = blink ? '-' : wide ? 'O' : '•';
    set(eyes, `${eye}${s.talking ? MOUTH[shape] : cut || wide ? '_' : '‿'}${eye}`);
    eyes.style.transform = `translate(${(gaze.x * 0.35).toFixed(2)}ch, ${(gaze.y * 0.12).toFixed(3)}em)`;
    const c = talk.live.caption(AGENT, t), said = c.cut ? cutShort(c.words, s.ended.heard) : c.words, now = s.talking ? c.now : said.length - 1; // it ends like the caption
    const page = captionPages(s.utterance?.words ?? [], TILE).find((p) => p.some(([, i]) => i === now)) ?? []; // every word of the line, so a cut moves no break
    let text = page.filter(([, i]) => i <= now).map(([, i]) => said[i].word).join(' ');
    if (narrow.matches && text.length > LINE) text = text.slice(-LINE).replace(/^\S*\s/, '');
    set(words, text);
    return shape !== 'closed';
  };
}

const eyeImage = (art) => { const img = new Image(); img.alt = ''; img.className = 'eye'; img.draggable = false; img.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -10 20 20" width="256" height="256">${art}</svg>`)}`; return img; };

/** A face file whose eyes follow. `at` is where each eye is, in hundredths of the drawing; `reach` is how far they go. */
async function drawnFace(selector, name, { eyes, at, art, wideArt = art, grow = 1, reach }) {
  const f = await face(name, (d) => blind(d, eyes));
  const pairs = at.map(([x, y]) => [art, wideArt].map((a) => { const img = eyeImage(a); img.style.left = `${x - 10}%`; img.style.top = `${y - 10}%`; f.element.append(img); return img; }));
  await Promise.all(pairs.flat().map((i) => i.decode()));
  wall.querySelector(`${selector} .body`).append(f.element);
  return (s, t, { reduced, gaze, wide, blink }) => {
    f.draw(s, talk.tracks, t, { reduced });
    if (s.ended?.reason === 'interrupted') f.element.style.transform = ''; // it freezes, like the others
    const size = wide ? grow : 1, move = `translate(${(gaze.x * reach[0] * 5).toFixed(1)}%, ${(gaze.y * reach[1] * 5).toFixed(1)}%) scale(${size}, ${blink ? 0.1 : size})`;
    for (const [normal, big] of pairs) {
      normal.style.visibility = wide ? 'hidden' : 'visible';
      big.style.visibility = wide ? 'visible' : 'hidden';
      normal.style.transform = big.style.transform = move;
    }
    return open(f);
  };
}

/** Real pixel art, 16 across. Everything moves a whole pixel at a time, the pupils too. */
async function sprite(canvas) {
  const f = await face('pixel-art', (d) => blind({ ...d, rest: d.rest.replace('M0 0v1h3v1h1V1H3V0z', 'M0 0h3v1H0zM3-1h1v1H3z') }, /<use[^>]*data-dicebear-component="eyes"[^>]*\/>/g)), /* at rest the corner of its mouth turns up, not down */ c = canvas.getContext('2d'), PX = canvas.width / 16;
  const big = new OffscreenCanvas(canvas.width, canvas.height), step = (v) => (v < -0.33 ? -1 : v > 0.33 ? 1 : 0);
  const dot = (colour, x, y, w = 1, h = 1) => { c.fillStyle = colour; c.fillRect(x * PX, y * PX, w * PX, h * PX); };
  let before = '';
  return (s, t, { reduced, gaze, wide, blink }) => {
    f.draw(s, talk.tracks, t, { reduced });
    const hop = reduced || !open(f) ? 0 : 1, x = step(gaze.x), y = gaze.y > 0.2 ? 1 : 0, key = [f.now, hop, x, y, wide, blink].join();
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
const add = (name, making) => making.then((draw) => bodies.set(name, draw));

/* ---------- one mind: where to look, and when to blink ---------- */

const tiles = Object.fromEntries(['toy', 'line', 'buddy', 'drawn', 'pixels'].map((n) => [n, wall.querySelector(`.${n} .body`)]));
const gazes = Object.fromEntries(Object.keys(tiles).map((n) => [n, { x: 0, y: 0 }]));
const middle = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
let target = null, cutAt = null, startled = false, before = performance.now(), started = false;
addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') target = [e.clientX, e.clientY]; }, { passive: true });
addEventListener('pointerdown', (e) => { target = [e.clientX, e.clientY]; }, { passive: true }); // on a touch screen, the last tap
document.documentElement.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') target = null; });

function attend(now) {
  const ease = 1 - Math.exp(-Math.min(100, now - before) / 80), to = target ?? (started ? null : middle(act)); // until somebody comes, they look at the invitation
  before = now;
  for (const [name, g] of Object.entries(gazes)) {
    if (startled || still.matches) { g.x = g.y = 0; continue; } // straight at you, all on the same frame
    let x = 0, y = 0;
    if (to) { const [cx, cy] = middle(tiles[name]); x = Math.tanh((to[0] - cx) / 220); y = Math.tanh((to[1] - cy) / 180); }
    g.x += (x - g.x) * ease;
    g.y += (y - g.y) * ease;
  }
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
  attend(now);
  const blink = !startled && !reduced && blinksAt(AGENT, now), moving = {};
  for (const [name, draw] of bodies) moving[name] = draw(s, t, { reduced, gaze: gazes[name], wide: startled ? 1 : 0, blink });
  const dip = startled && !reduced && now - cutAt < 200 ? 1 - 0.02 * Math.sin((Math.PI * (now - cutAt)) / 200) : 1;
  for (const tile of Object.values(tiles)) tile.style.transform = dip === 1 ? '' : `scale(${dip.toFixed(4)})`;
  label(s);
  last = { t, talking: s.talking, moving, blink, startled, gaze: Object.fromEntries(Object.entries(gazes).map(([n, g]) => [n, [g.x, g.y]])), costMs: performance.now() - now };
}

/* ---------- starting, and cutting in ---------- */

let whole, answer, base, answered = false, waiting = false;
const [word, key] = act.children;
function label(s) {
  const cutting = talk.playing || waiting, text = cutting ? 'Cut in' : talk.finished ? 'Hear it again' : talk.offset > 0 ? 'Carry on' : 'Hear Juno';
  if (word.textContent !== text) { word.textContent = text; key.hidden = !cutting; }
  const idle = String(startled && !waiting && !s.talking); // it has stopped already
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

async function cutIn() {
  const at = performance.now();
  if (!talk.interrupt() || answered) return;
  answered = waiting = true;
  const { textContent: said } = talk.note, sound = talk.script.utterances.get(ANSWER)?.audio;
  if (sound) fetch(new URL(sound, base), { referrerPolicy: 'no-referrer' }).catch(() => {}); // have it ready
  await new Promise((r) => { setTimeout(r, PAUSE - 10 - (performance.now() - at)); }); // starting takes the player a moment
  try { await talk.load(answer, base); talk.note.textContent = said; await talk.play(); } finally { waiting = false; }
}

/** On a small screen part of the wall can be out of view: bring in all five bodies and the captions. */
function show() {
  if (talk.buttons.captions.getBoundingClientRect().bottom > innerHeight) wall.scrollIntoView({ block: 'start', behavior: still.matches ? 'auto' : 'smooth' });
}

async function press() {
  if (waiting || !whole) return;
  if (talk.playing) { cutIn(); return; }
  if (talk.finished || (answered && !talk.offset)) { answered = false; await talk.load(whole, base); }
  started = true;
  show();
  talk.play();
}

// One listener for the whole wall: the button is inside it, so a press on it arrives here once.
wall.addEventListener('click', (e) => { if (talk.playing || !talk.finished || act.contains(e.target)) press(); });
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

const ready = Promise.all([
  talk.ready.then(() => { base = talk.base; whole = talk.script.toString(); answer = answerFile(talk.script); }),
  add('buddy', drawnFace('.buddy', 'gritty-sphinx', {
    eyes: /<circle data-eye[^>]*\/>/g, at: [[54.67, 33.33], [78.67, 33.33]], art: '<circle r="7.5" fill="#1d1721"/>', grow: 1.22, reach: [3.4, 3],
  })),
  add('drawn', drawnFace('.drawn', 'bears', {
    eyes: /<use[^>]*data-dicebear-component="eyes"[^>]*\/>/g, at: [[38, 44.1], [61.2, 43.1]], reach: [1.7, 1.3],
    art: '<circle r="3.9" fill="#fff"/><circle r="3.2" fill="#2b201d"/><circle cx="-1.1" cy="-1.2" r="1.1" fill="#fff"/>',
    wideArt: '<circle r="5" fill="#fff"/><circle r="3.3" fill="#2b201d"/><circle cx="-1.1" cy="-1.2" r="1.1" fill="#fff"/>',
  })),
  add('pixels', sprite(wall.querySelector('.pixels canvas'))),
]).then(frame);
// The 3D body is the only heavy one, so the page never waits for it: a picture of its first frame stands in.
const toy = ready.then(() => import('./toy.js')).then(({ createToy }) => createToy(wall.querySelector('.toy canvas'), new URL('understudy-stack.vrm', import.meta.url))).then((draw) => {
  bodies.set('toy', draw);
  requestAnimationFrame(() => requestAnimationFrame(() => wall.querySelector('.toy').classList.add('ready')));
}, (e) => { console.warn('the 3D character stays a picture:', e); });

/** For the checks and the film. */
window.wall = { talk, act, ready: Promise.all([ready, toy]), get last() { return last; } };
