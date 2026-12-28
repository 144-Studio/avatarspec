// Starts a scene once somebody presses Play: until then there is a picture, and nothing heavy is loaded. ?play starts at
// once, for checks and films. When it cannot start here, or runs too slowly to watch, the page shows a picture and what everybody
// says instead, with a button to try the live scene anyway (?try, which also means: do not give up on slow frames).
// This file loads next to nothing until it has to, so it still works where the scene's own code cannot be read.

import { quiet, silentHint, sounding } from '../../voice/sound.js';

const { scene, performance: recording, still, tall } = document.body.dataset; // tall: another picture, for a phone held upright
const world = document.getElementById('world');
const query = new URLSearchParams(location.search);
let gone = false;
let held = false; // whoever pressed Play did it from the keyboard, or is still there

const make = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };

/** What is said, line by line: [name or nothing, words]. Of somebody cut off, only what they got out, with the dash kept on the last word's line. */
async function conversation() {
  const { openPerformance } = await import('./runtime/performance.js');
  const show = openPerformance(await fetch(new URL(`performances/${recording}.ndjson`, import.meta.url)).then((r) => r.text()));
  const names = Object.fromEntries(Object.entries(show.header.cast || {}).map(([id, c]) => [id, c.name]));
  const notes = show.events.filter((e) => e.type === 'scene.note').map((e) => [e.at, null, e.data.text]);
  const lines = [...show.voice.utterances.values()].map((u) => [u.start, names[u.agent] || u.agent, u.end?.reason === 'interrupted' ? `${u.words.filter((w) => w.t < u.end.heard).map((w) => w.word).join(' ')}\u2060\u2014` : u.text]);
  return [...notes, ...lines].sort((a, b) => a[0] - b[0]).map(([, name, words]) => [name, words]);
}

async function instead(why, ask = 'Try the live scene') {
  if (gone) return;
  gone = true;
  const lost = held || world.contains(document.activeElement);
  const again = make('button', { type: 'button', textContent: ask });
  again.addEventListener('click', () => { query.set('try', ''); location.search = query; });
  const upright = tall && matchMedia('(max-aspect-ratio: 4/5)').matches;
  const picture = make('img', { src: upright ? tall : still, alt: '', width: upright ? 1000 : 1600, height: upright ? 1500 : 900 });
  picture.addEventListener('error', () => picture.remove());
  const words = make('div', { className: 'words' });
  const title = document.querySelector('h1'); // out of sight while the scene plays
  world.classList.remove('live', 'choosing');
  world.classList.add('still');
  world.replaceChildren(make('div', { className: 'instead' }, make('div', { className: upright ? 'told tall' : 'told' }, title, picture, make('p', { role: 'status', textContent: why }), again, words)));
  if (lost) again.focus();
  const said = await conversation().catch(() => []);
  words.append(...said.map(([name, text]) => (name ? make('p', {}, make('b', { textContent: name }), ' ', text) : make('p', { className: 'note', textContent: text }))));
}

/**
 * Watches the time between pictures: true once it is no longer worth watching. That is under 22 a second at the lowest
 * resolution, or under 6 a second at any.
 */
function createWatch(patient = false) {
  const recent = [];
  const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
  return (ms, scale) => {
    if (patient) return false;
    recent.push(ms);
    if (recent.length > 90) recent.shift();
    return (recent.length >= 12 && middle(recent.slice(-12)) > 170) || (recent.length === 90 && scale <= 0.5 && middle(recent) > 45);
  };
}

/**
 * Says how far it is: how much has arrived of the size the page names, file by file, and then that the rest is this
 * computer's own work. If the browser still has the files from an earlier visit, it says only the second. The number is not
 * read out, so a screen reader hears each sentence once. `note` stands under both.
 */
function createProgress(note) {
  const box = world.querySelector('.loading');
  const [status, amount, hint] = box.children;
  const total = Number(document.getElementById('size').textContent.match(/(\d+) MB/)?.[1]);
  let bytes = 0;
  let fetched = false; // some file came over the network
  let saved = false; // some file did not have to
  function say(sentence) {
    box.classList.add('on');
    hint.textContent = note;
    if (status.textContent !== sentence) status.textContent = sentence;
  }
  function tell() {
    if (saved && !fetched) { say('Getting the scene ready…'); return; }
    say('Loading the scene…');
    if (!bytes || !total) return;
    if (!amount.style.minWidth) { // as wide as it will get, so the words stay where they are
      amount.textContent = ` ${total} of ${total} MB`;
      amount.style.minWidth = `${Math.ceil(amount.getBoundingClientRect().width)}px`;
    }
    amount.textContent = ` ${Math.min(Math.floor(bytes / 1e6), total)} of ${total} MB`;
  }
  const files = globalThis.PerformanceObserver?.supportedEntryTypes?.includes('resource') && new PerformanceObserver((list) => {
    for (const { transferSize, encodedBodySize } of list.getEntries()) {
      bytes += encodedBodySize || 0; // compressed, as it is sent
      if (transferSize < encodedBodySize) saved = true; else if (transferSize) fetched = true;
    }
    if (fetched) tell();
  });
  if (files) files.observe({ type: 'resource' });
  const soon = setTimeout(tell, 250); // nothing has come over the network yet: a slow one, or none needed
  const stop = () => { clearTimeout(soon); if (files) files.disconnect(); amount.textContent = ''; amount.style.minWidth = ''; };
  return {
    stop,
    loaded() { stop(); say('Getting the scene ready…'); },
    done() { stop(); status.textContent = ''; hint.textContent = ''; box.classList.remove('on'); },
  };
}

const slow = createWatch(query.has('try'));
/** With `loud`, sound: it is opened here, in the press, and waits until the scene has loaded. */
function begin(loud) {
  let audio = null;
  if (loud) try { audio = new AudioContext({ latencyHint: 'interactive' }); sounding(audio); audio.resume().catch(() => {}); } catch { /* then it plays without */ }
  const start = document.getElementById('start');
  held = start.contains(document.activeElement);
  start.hidden = true;
  world.classList.remove('waiting');
  const progress = createProgress(audio ? silentHint() : '');
  const parts = [...world.querySelectorAll('canvas, .line, .caption, .heard, .gallery, .controls')].map((part) => [part, part.cloneNode(true)]);
  const load = async (more) => {
    const { start } = await import(`./${scene}.js`);
    try { await start({ slow, audio, loaded: progress.loaded, giveUp: () => instead('The live scene runs too slowly here. This is a picture from it, and what everybody says.'), ...more }); } catch (error) {
      if (error.name !== 'NoPipeline' || more) throw error;
      // WebGPU is here but cannot build one of the shaders. WebGL can: once more from the start, on untouched parts,
      // because a canvas keeps to the first kind it was used for.
      for (const [used, fresh] of parts) used.replaceWith(fresh);
      await load({ webgl: true });
    }
  };
  load()
    .then(() => { progress.done(); if (held && !gone) document.getElementById('pause').focus(); held = false; })
    .catch((error) => { progress.stop(); console.error(error); if (audio) { audio.close(); quiet(audio); } instead('The live scene cannot start in this browser. This is a picture from it, and what everybody says.', 'Try again'); });
}

if (query.has('play') || query.has('try')) begin(false);
else {
  const start = document.getElementById('start');
  start.hidden = false;
  for (const [id, loud] of [['play', true], ['quiet', false]]) document.getElementById(id).addEventListener('click', () => begin(loud));
}
