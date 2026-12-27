// Every 2D avatar driven by one utterance: one position on one mouth track, thirty faces.
import { Performance } from '../../voice/performance.js';
import { Face, Tracks } from '../../voice/face.js';
import { quiet, silentHint, sounding } from '../../voice/sound.js';
import { Look, glanceAt } from '../../voice/turn.js';
import { dress } from './look.js';
import { middle, pointing } from './pointer.js';

const $ = (id) => document.getElementById(id);
const talk = $('talk'), wall = $('wall'), line = $('line'), status = $('status'), reduced = $('reduced'), small = $('small');
const system = matchMedia('(prefers-reduced-motion: reduce)');

// The player in the site's look. Replaying and saving go down to the words about the file, once there is something to save.
const player = document.querySelector('as-talk'), session = $('session'), { play, replay, save } = player.buttons;
dress(player);
play.className = 'main';
session.append(replay, save);
player.addEventListener('change', () => { if (!save.disabled) session.hidden = false; });
replay.addEventListener('click', () => player.scrollIntoView({ block: 'center', behavior: system.matches ? 'auto' : 'smooth' }));

const json = async (path) => { const r = await fetch(path); if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`); return r; };

const file = Performance.parse(await (await json('exchange.ndjson')).text());
const source = [...file.utterances.values()].find((u) => u.id === 'u2');
const names = await (await json('faces/index.json')).json();
const faces = await Promise.all(names.map(async (n) => new Face(await (await json(`faces/${n}.json`)).json(), n)));
for (const f of faces) { const li = document.createElement('li'); li.append(f.element, f.data.name); wall.append(li); }
await Promise.all(faces.map((f) => f.ready));

// The utterance on its own, starting at 0 and spoken by one shared agent.
let p, tracks, context, playing = null, words = -2;
function fresh() {
  p = new Performance({ type: 'performance', format: file.header.format });
  p.add({ at: 0, type: 'voice.start', agent: 'all', data: { utterance: 'u', text: source.text } });
  p.add({ at: 0, type: 'voice.cues', agent: 'all', data: { utterance: 'u', cues: [...source.cues, ...source.words] } });
  tracks = new Tracks(p);
}
const still = new Performance({ type: 'performance', format: file.header.format });
const time = () => (playing ? Math.max(0, (context.currentTime - playing.from - playing.late) * 1000) : 0);

async function start() {
  sounding(start);
  context ??= new AudioContext({ latencyHint: 'interactive' });
  await context.resume();
  start.buffer ??= await context.decodeAudioData(await (await json(source.audio)).arrayBuffer());
  fresh();
  const node = new AudioBufferSourceNode(context, { buffer: start.buffer }), from = context.currentTime + 0.05;
  node.connect(context.destination);
  node.start(from);
  playing = { node, from, late: context.outputLatency || context.baseLatency || 0, length: start.buffer.duration * 1000 };
  talk.textContent = 'Stop';
  $('hint').textContent = silentHint();
  $('hint').hidden = !$('hint').textContent;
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
  talk.textContent = 'Talk';
}
let last = null;

function caption(t) {
  const c = p?.caption('all', t);
  if (!c || c.now === words) return;
  words = c.now;
  line.replaceChildren(...c.words.flatMap((w, i) => { const e = document.createElement(i === c.now ? 'mark' : 'span'); e.textContent = w.word; return [e, ' ']; }));
}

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
    if (calm) { w.look.reset(); w.face.look = null; return; }
    let point = glanceAt(w.seed, now);
    if (to) {
      const [x, y, width] = at[i], dx = (to[0] - x) / width, dy = (to[1] - y) / width;
      if (Math.hypot(dx, dy) < 2.5) point = [Math.tanh(dx * 1.2), Math.tanh(dy * 1.2)];
    }
    w.face.look = w.look.at(now, point);
  });
}

export const costs = [];
function frame() {
  requestAnimationFrame(frame);
  const began = performance.now();
  if (playing && time() >= playing.length) stop('completed');
  const t = playing ? time() : last ? last.t + Math.min(1500, performance.now() - last.since) : 0;
  const now = p ?? still, calm = reduced.checked || system.matches;
  lookAround(began, calm);
  for (const f of faces) f.draw(now.at('all', t), tracks, t, { reduced: calm });
  caption(t);
  costs.push(performance.now() - began);
  if (costs.length > 2000) costs.shift();
}
let starting = false; // the sound is still loading: a second press must not start it twice
talk.addEventListener('click', async () => {
  if (playing) { stop('interrupted'); return; }
  if (starting) return;
  starting = true;
  try { await start(); } catch (e) { quiet(start); throw e; } finally { starting = false; }
});
addEventListener('keydown', (e) => { if (e.key === 'Escape' && playing) stop('interrupted'); });
small.addEventListener('change', () => wall.classList.toggle('small', small.checked));
status.textContent = `${faces.length} avatars ready.`;
status.className = 'visually-hidden'; // said, and no longer in the way
window.gallery = { faces, costs, time, get sound() { return playing?.node; } };
requestAnimationFrame(frame);
