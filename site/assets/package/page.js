// What every package page shares: its data, the row of states, and one recorded line any avatar can say.
import { Performance } from '/voice/performance.js';
import { Tracks } from '/voice/face.js';
import { quiet, silentHint, sounding } from '/voice/sound.js';

export const main = document.getElementById('content');
export const data = JSON.parse(main.dataset.page);
export const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const $ = (id) => document.getElementById(id);
export const all = (selector) => [...document.querySelectorAll(selector)];
export const spoken = (mode) => mode.replace('needs-you', 'needs you');

const trouble = $('trouble');
/** Says on the stage that something went wrong, or clears it. */
export const say = (text = '') => { trouble.textContent = text; };

// Leaving while it loads stops the load, and Back can bring the stopped page back: then load it again.
addEventListener('pageshow', (e) => { if (e.persisted && trouble.textContent) location.reload(); });

/** Tells the code under the avatar what is on the stage. */
export const tell = (detail) => document.dispatchEvent(new CustomEvent('stage', { detail }));

export async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.json();
}

// ---------- the line it says ----------

const LINE = data.line ?? '/gallery/voice/line.ndjson';
const button = $('talk');
const line = $('line');
const rest = line?.textContent;
let context = null;
let sound = null;
let on = null;

async function load() {
  const res = await fetch(LINE);
  if (!res.ok) throw new Error(`${LINE} answered ${res.status}`);
  const recording = Performance.parse(await res.text());
  const [u] = recording.utterances.values();
  const file = await fetch(new URL(u.audio, new URL(LINE, location.href)));
  if (!file.ok) throw new Error(`the sound answered ${file.status}`);
  return { recording, agent: u.agent, buffer: await context.decodeAudioData(await file.arrayBuffer()) };
}

const PIECE = 90; // characters of a caption at once: two lines on a phone
/** The words around the one being said, as [first, after the last]: a long line comes in pieces. */
function piece(words, now) {
  let first = 0;
  let size = 0;
  for (const [i, { word }] of words.entries()) {
    if (size && size + word.length > PIECE) {
      if (i > now) return [first, i];
      [first, size] = [i, 0];
    }
    size += word.length + 1;
  }
  return [first, words.length];
}

/** Stops the line, if one is playing, and puts the avatar back. */
export function hush() {
  if (!on) return;
  const { node, end } = on;
  node.onended = null;
  node.stop();
  on = null;
  quiet(line);
  button.textContent = data.say.talk;
  line.classList.remove('live');
  line.textContent = rest;
  end();
}

/** start() may return a promise; frame(s, tracks, t) draws one moment; end() puts the avatar back, and may return a promise too. */
export function talks({ start, frame, end }) {
  if (!button) return;
  const speak = async () => {
    button.disabled = true;
    say();
    try {
      // Inside the press, before anything is awaited: a browser lets a page make sound only then.
      context ??= new AudioContext({ latencyHint: 'interactive' });
      sounding(line);
      const awake = context.resume();
      sound ??= await load();
      await Promise.all([awake, start()]);
    } catch (e) {
      console.error('talk:', e);
      quiet(line);
      await end(); // it draws the avatar again, and that clears what the stage says
      say(data.say.cannotTalk);
      return;
    } finally { button.disabled = false; }
    const { buffer, recording, agent } = sound;
    const tracks = new Tracks(recording);
    const node = new AudioBufferSourceNode(context, { buffer });
    const from = context.currentTime + 0.05;
    node.connect(context.destination);
    node.start(from);
    node.onended = hush;
    on = { node, end };
    button.textContent = data.say.stop;
    line.classList.add('live');
    say(silentHint());
    let word = -2;
    const tick = () => {
      if (on?.node !== node) return;
      requestAnimationFrame(tick);
      const t = Math.max(0, (context.currentTime - from - (context.outputLatency || context.baseLatency || 0)) * 1000);
      frame(recording.at(agent, t), tracks, t);
      const c = recording.caption(agent, t);
      if (!c || c.now === word) return;
      word = c.now;
      const [first, last] = piece(c.words, word);
      line.replaceChildren(...c.words.slice(first, last).flatMap((w, i) => {
        const e = document.createElement(first + i === word ? 'mark' : 'span');
        e.textContent = w.word;
        return [e, ' '];
      }));
    };
    tick();
  };
  button.addEventListener('click', () => (on ? hush() : speak()));
  addEventListener('keydown', (e) => { if (e.key === 'Escape') hush(); });
  addEventListener('pagehide', hush);
}

// ---------- the row of states ----------

/** pick(state) runs on a press. Returns mark(state), which only shows which one is on. */
export function states(pick) {
  const buttons = all('.strip [data-mode]');
  const means = $('means');
  const mark = (mode) => {
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    means.textContent = data.states[mode];
    tell({ mode });
  };
  for (const b of buttons) b.addEventListener('click', () => { hush(); mark(b.dataset.mode); pick(b.dataset.mode); });
  return mark;
}
