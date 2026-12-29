// "Hear Juno" on the Talking page answers a press made before the wall, or the faces further down, have loaded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the button\'s script runs before the button is on the page', () => {
  const html = read('demo/wall/index.html'), script = html.indexOf('<script src="start.js"></script>'); // no defer, async or type="module": those run later
  assert.ok(script > html.indexOf('<div class="lead"') && script < html.indexOf('id="act"'));
});

/** Runs start.js in a small stand-in page, with `load` in place of its import(). */
function run(load) {
  const heard = new Map(), attributes = new Map(), sounds = [], began = [];
  const act = { firstElementChild: { textContent: 'Hear Juno' }, setAttribute: (k, v) => attributes.set(k, v), removeAttribute: (k) => attributes.delete(k), addEventListener() {}, closest: () => act };
  const note = { textContent: '' };
  const document = { readyState: 'interactive', querySelector: (s) => (s === '#act' ? act : note), addEventListener: (type, f) => heard.set(type, f), removeEventListener: (type) => heard.delete(type) };
  class AudioContext { constructor() { sounds.push(this); } resume() { this.resumed = true; return Promise.resolve(); } close() { this.closed = true; return Promise.resolve(); } }
  new Function('document', 'AudioContext', 'importWall', 'setTimeout', 'console', read('demo/wall/start.js').replace("import('./wall.js')", 'importWall()'))(document, AudioContext, () => load(began), (f) => f(), { warn() {} });
  return { act, note, attributes, sounds, began, heard, press: () => heard.get('click')?.({ target: act }) };
}
const settle = () => new Promise((r) => { setImmediate(r); });

test('an early press opens the sound at once, says "Loading", and begins the talk when the wall is ready', async () => {
  let ready;
  const page = run(async (began) => ({ loaded: new Promise((r) => { ready = r; }), begin: async (sound) => { began.push(sound); } }));
  page.press();
  page.press();
  assert.equal(page.act.firstElementChild.textContent, 'Loading');
  assert.equal(page.sounds.length, 1);
  assert.ok(page.sounds[0].resumed); // inside the press, where browsers allow it
  await settle();
  assert.deepEqual(page.began, []);
  ready();
  await settle();
  assert.deepEqual(page.began, page.sounds);
  assert.ok(!page.heard.has('click')); // the wall answers from here on
});

test('without a press nothing begins and no sound is opened', async () => {
  const page = run(async (began) => ({ loaded: Promise.resolve(), begin: async (sound) => { began.push(sound); } }));
  await settle();
  assert.deepEqual([page.began, page.sounds, page.act.firstElementChild.textContent], [[], [], 'Hear Juno']);
});

test('if the wall never loads, an early press ends in "Try again"', async () => {
  const page = run(async () => { throw new Error('no network'); });
  page.press();
  await settle();
  assert.equal(page.act.firstElementChild.textContent, 'Try again');
  assert.match(page.note.textContent, /didn’t load/);
  assert.ok(page.sounds[0].closed && !page.attributes.has('aria-disabled'));
});

test('a voice that starts before the faces have loaded finds nothing else to stop, and no error', () => {
  const text = read('demo/voice/gallery.js'), cut = text.indexOf('await (await json('); // everything before the first download
  const code = text.slice(0, text.lastIndexOf('\n', cut)).replace(/^import .*$/gm, '');
  const player = () => { const heard = []; return { playing: false, paused: 0, buttons: { play: {}, replay: { addEventListener() {} }, save: { disabled: true } }, pause() { this.paused++; }, addEventListener: (type, f) => heard.push(f), change: () => heard.forEach((f) => f()) }; };
  const wall = player(), lower = player(), other = { append() {}, addEventListener() {} };
  const document = { getElementById: (id) => (id === 'player' ? lower : other), querySelectorAll: () => [wall, lower] };
  new Function('document', 'matchMedia', 'dress', code)(document, () => ({ matches: false }), () => {});
  wall.playing = lower.playing = true;
  wall.change();
  assert.deepEqual([wall.paused, lower.paused], [0, 1]);
});
