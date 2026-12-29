// A body to walk around: tap the stage and it goes there. The arrow keys work too, on the stage only, so they never take
// over the page's own scrolling.
import { Face } from '/voice/face.js';
import { createBody } from '/gallery/sprite/sprite.js';
import { $, all, calm, data, getJson, hush, say, states, talks } from './page.js';

const box = $('stage');
const canvas = box.querySelector('canvas');
const who = $('who');
const KEY = { ArrowLeft: -1, ArrowRight: 1 };

let body = null;
const made = createBody(canvas, { manifest: `/packages/${data.slug}/avatar.json`, badge: $('badge'), name: data.title });
const mark = states((s) => { body?.stop(); body?.mode(s); for (const i of all('.sizes img')) i.src = data.stills[s]; });
const moved = () => { hush(); say(); box.classList.add('used'); };
const free = () => { mark('idle'); body.mode('idle'); };

try {
  body = await made;
  const on = all('.strip [aria-pressed="true"]')[0]; // a state chosen while it was loading
  if (on) body.mode(on.dataset.mode);
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    moved();
    free();
    body.go(e.clientX - canvas.getBoundingClientRect().left);
  });
  canvas.addEventListener('keydown', (e) => {
    if (KEY[e.key]) {
      e.preventDefault();
      if (e.repeat) return;
      moved();
      free();
      body.walk(KEY[e.key], e.shiftKey);
    } else if (e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) { moved(); body.greet(); }
    }
  });
  canvas.addEventListener('keyup', (e) => { if (KEY[e.key]) body.stop(); });
  canvas.addEventListener('blur', () => body.stop());
  for (const b of all('[data-do]')) b.addEventListener('click', () => {
    moved();
    if (b.dataset.do === 'wave') { body.greet(); return; }
    free();
    body.edge(b.dataset.do === 'left' ? -1 : 1);
  });
  for (const b of all('[data-do]')) b.disabled = false;
  box.classList.add('ready');
} catch (e) {
  console.error('sprite:', e);
  say(data.say.failed);
  canvas.hidden = true; // its picture stays
}

// Talking is a close-up: the mouth is too small to follow from across the stage.
let face = null;
talks({
  start: async () => {
    body?.stop();
    face ??= new Face(await getJson(data.face), data.slug);
    await face.ready;
    who.replaceChildren(face.element);
    mark('speaking');
    box.classList.add('close', 'used');
  },
  frame: (s, tracks, t) => face.draw(s, tracks, t, { reduced: calm.matches }),
  end: () => { box.classList.remove('close'); mark('idle'); body?.mode('idle'); },
});
