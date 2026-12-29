// Every 2D avatar driven by one utterance: one position on one mouth track, thirty faces.
import { Performance } from '../../voice/performance.js';
import { Face, Tracks } from '../../voice/face.js';
import { quiet, silentHint, sounding } from '../../voice/sound.js';
import { Look, glanceAt } from '../../voice/turn.js';
import { dress } from './look.js';
import { middle, pointing } from './pointer.js';

const $ = (id) => document.getElementById(id);
const talk = $('talk'), list = $('faces'), line = $('said'), status = $('status'), reduced = $('reduced'), small = $('small'), everyone = $('all');
const system = matchMedia('(prefers-reduced-motion: reduce)');

// The player in the site's look. Replaying and saving go down to the words about the file, once there is something to save.
const player = $('player'), session = $('session'), { play, replay, save } = player.buttons;
dress(player);
play.className = 'main';
session.append(replay, save);
player.addEventListener('change', () => { if (!save.disabled) session.hidden = false; });
replay.addEventListener('click', () => player.scrollIntoView({ block: 'center', behavior: system.matches ? 'auto' : 'smooth' }));

// The line all the faces say, and the sound that is playing. The players below can start before the faces have loaded.
let p, tracks, context, playing = null, words = -2;

// One voice at a time: whatever starts, the rest of the page goes quiet.
const players = [...document.querySelectorAll('as-talk')];
const hush = (but) => { for (const p of players) if (p !== but && p.playing) p.pause(); };
for (const p of players) p.addEventListener('change', () => { if (!p.playing) return; hush(p); if (playing) stop('interrupted'); });

const json = async (path) => { const r = await fetch(path); if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`); return r; };

const file = Performance.parse(await (await json('exchange.ndjson')).text());
const source = [...file.utterances.values()].find((u) => u.id === 'u2');
const names = await (await json('faces/index.json')).json();
const faces = await Promise.all(names.map(async (n) => new Face(await (await json(`faces/${n}.json`)).json(), n)));
for (const f of faces) {
  const li = document.createElement('li'), button = document.createElement('button');
  button.type = 'button';
  button.append(f.element, f.data.name);
  li.append(button);
  list.append(li);
}
await Promise.all(faces.map((f) => f.ready));

// The utterance on its own, starting at 0 and spoken by one shared agent.
function fresh() {
  p = new Performance({ type: 'performance', format: file.header.format });
  p.add({ at: 0, type: 'voice.start', agent: 'all', data: { utterance: 'u', text: source.text } });
  p.add({ at: 0, type: 'voice.cues', agent: 'all', data: { utterance: 'u', cues: [...source.cues, ...source.words] } });
  tracks = new Tracks(p);
}
const still = new Performance({ type: 'performance', format: file.header.format });
/** The speakers' delay in seconds. It changes while a line plays, for one when headphones connect. */
const delay = () => context.outputLatency || context.baseLatency || 0;
/** Milliseconds of the line heard so far. It follows a new delay within about a second, without a jump and never backwards. */
function time() {
  if (!playing) return 0;
  const page = performance.now();
  playing.late += (delay() - playing.late) * (1 - Math.exp((playing.read - page) / 500));
  playing.read = page;
  return playing.heard = Math.max(playing.heard, (context.currentTime - playing.from - playing.late) * 1000);
}

async function start() {
  hush();
  sounding(start);
  context ??= new AudioContext({ latencyHint: 'interactive' });
  await context.resume();
  start.buffer ??= await context.decodeAudioData(await (await json(source.audio)).arrayBuffer());
  fresh();
  const node = new AudioBufferSourceNode(context, { buffer: start.buffer }), from = context.currentTime + 0.05;
  node.connect(context.destination);
  node.start(from);
  playing = { node, from, late: delay(), read: performance.now(), heard: 0, length: start.buffer.duration * 1000 };
  talk.textContent = 'Stop';
  $('hint').textContent = silentHint();
}
function stop(reason) {
  const t = Math.round(time());
  quiet(start);
  playing.node.stop();
  playing.ended = performance.now();
  p.add({ at: t, type: 'voice.end', agent: 'all', data: { utterance: 'u', reason } });
  if (reason === 'interrupted') p.add({ at: t, type: 'voice.input', agent: 'all', data: { speaking: true } });
  playing = null;
  last = { t, since: performance.now() };
  talk.textContent = 'Hear them talk';
}
let last = null;

/** The one face talking on its own, or null for all of them. It keeps its place in the list, so the keyboard does too. */
let one = null;
const tile = (f) => f.element.closest('li');
function show(f) {
  const before = one;
  one = f;
  if (before) { tile(before).className = ''; tile(before).firstChild.removeAttribute('aria-current'); }
  if (f) { tile(f).className = 'one'; tile(f).firstChild.setAttribute('aria-current', 'true'); }
  everyone.hidden = !f;
  small.closest('label').hidden = !!f; // one picked face is always large
  status.textContent = f ? `${f.data.name}, on its own.` : 'Everyone is back.';
  tile(f ?? before).scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
}
function pick(f) {
  const again = f === one;
  if (!again) show(f);
  if (playing) { stop('interrupted'); if (again) return; }
  begin();
}

function caption(t) {
  const c = p?.caption('all', t);
  if (!c || c.now === words) return;
  words = c.now;
  line.replaceChildren(...c.words.flatMap((w, i) => { const e = document.createElement(i === c.now ? 'mark' : 'span'); e.textContent = w.word; return [e, ' ']; }));
}

const calm = () => reduced.checked || system.matches;

/** Faces whose resting mouth is a round "oh". Beside one that talks they would seem to talk too, so they wait with it shut. */
const OPEN_AT_REST = new Set(['cats']);

/**
 * The faces near the pointer look at it; the others look around on their own, or the page would be thirty faces staring.
 * The two in the player do the same.
 */
const watchers = new Map(), near = new IntersectionObserver((all) => { for (const e of all) watchers.get(e.target).seen = e.isIntersecting; });
const watcher = (face, seed) => { watchers.set(face.element, { face, seed, look: new Look(), seen: false }); near.observe(face.element); };
for (const f of faces) watcher(f, f.data.style);
player.ready.then(() => { for (const [id, { face }] of player.faces) if (face) watcher(face, id); });
function lookAround(now, calm) {
  const to = calm ? null : pointing(now), visible = [...watchers.values()].filter((w) => w.seen), at = to && visible.map((w) => middle(w.face.element)); // measured together, before anything moves
  visible.forEach((w, i) => {
    if (calm || (one && w.face !== one && faces.includes(w.face))) { w.look.reset(); w.face.look = null; return; } // beside one that talks on its own, the others keep still
    let point = glanceAt(w.seed, now);
    if (to) {
      const [x, y, width] = at[i], dx = (to[0] - x) / width, dy = (to[1] - y) / width;
      if (Math.hypot(dx, dy) < 2.5) point = [Math.tanh(dx * 1.2), Math.tanh(dy * 1.2)];
    }
    w.face.look = w.look.at(now, point);
  });
}

/** Whether any of the list is on screen. Out of sight, its faces are not drawn: the five bodies above need the time. */
let listed = true;
new IntersectionObserver((all) => { for (const e of all) listed = e.isIntersecting; }).observe(list);

export const costs = [];
function frame() {
  requestAnimationFrame(frame);
  const began = performance.now();
  if (playing && time() >= playing.length) stop('completed');
  const t = playing ? time() : last ? last.t + Math.min(1500, performance.now() - last.since) : 0;
  const now = p ?? still;
  lookAround(began, calm());
  if (listed) for (const f of faces) {
    if (one && f !== one) f.draw({ ...still.at('all', 0), talking: OPEN_AT_REST.has(f.data.style) }, tracks, 0, { reduced: true });
    else f.draw(now.at('all', t), tracks, t, { reduced: calm() });
  }
  caption(t);
  costs.push(performance.now() - began);
  if (costs.length > 2000) costs.shift();
}
if (silentHint()) { $('hint').textContent = '\u00a0'; $('hint').hidden = false; } // keep its line free from the start, so the faces do not move when it appears
let starting = false; // the sound is still loading: a second press must not start it twice
async function begin() {
  if (starting) return;
  starting = true;
  try { await start(); } catch (e) { quiet(start); throw e; } finally { starting = false; }
}
talk.addEventListener('click', () => (playing ? stop('interrupted') : begin()));
for (const f of faces) tile(f).firstChild.addEventListener('click', () => pick(f));
function bringBack() {
  const was = one, lost = document.activeElement === everyone; // that button is about to hide, so the keyboard goes to the face
  show(null);
  if (lost) tile(was).firstChild.focus({ preventScroll: true });
}
everyone.addEventListener('click', () => { everyone.focus({ preventScroll: true }); bringBack(); }); // Safari gives a pressed button no focus
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (playing) stop('interrupted');
  if (one && !player.contains(e.target)) bringBack(); // Escape in the player above is about the player
});
small.addEventListener('change', () => list.classList.toggle('small', small.checked));
status.textContent = `${faces.length} avatars ready.`;
status.className = 'visually-hidden'; // said, and no longer in the way
window.gallery = { faces, costs, time, get sound() { return playing?.node; } };
requestAnimationFrame(frame);
