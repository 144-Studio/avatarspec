// Understudy says hello: <as-talk> plays the recording and captions it, and the 3D body from the home page's wall draws it.
// Without 3D, the picture stays and it still talks.

import '../../voice/as-talk.js';
import { blinksAt } from '../../voice/face.js';
import { dress } from '../voice/look.js';
import { createToy } from '../wall/toy.js';

const AGENT = 'understudy', SHOT = [1.5, 0.6]; // the whole body, with even room above and below
const talk = document.querySelector('as-talk'), tile = document.getElementById('understudy'), canvas = tile.querySelector('canvas');

// One Play button and Captions, in the site's style.
const { play, interrupt, replay, save } = talk.buttons;
interrupt.hidden = replay.hidden = save.hidden = true;
play.classList.add('main');
dress(talk);
const name = () => { if (play.textContent === 'Play') play.textContent = 'Hear Understudy'; };
talk.addEventListener('change', name);
name();
const side = new CSSStyleSheet();
side.replaceSync('.controls { justify-content: flex-start; margin-top: 0; } .caption { margin-inline: 0; max-width: none; } .note { text-align: left; } .note:empty { display: none; } .main { min-width: 120px; }');
talk.shadowRoot.adoptedStyleSheets.push(side);

// While there is nothing to caption, the box holds a line of the script, dimmed: it keeps its place and invites a press.
const invite = () => {
  if (talk.captions.childNodes.length) return;
  const who = document.createElement('b'), line = document.createElement('span');
  who.textContent = 'Understudy: ';
  line.className = 'later';
  line.textContent = 'Give me a\u00a0role, and I’ll learn every line.';
  talk.captions.append(who, line);
};
new MutationObserver(invite).observe(talk.captions, { childList: true });
invite();

// It looks at the pointer, or at the last tap.
let target = null, seen = true, before = performance.now();
const gaze = { x: 0, y: 0 };
addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') target = [e.clientX, e.clientY]; }, { passive: true });
addEventListener('pointerdown', (e) => { target = [e.clientX, e.clientY]; }, { passive: true });
document.documentElement.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') target = null; });
new IntersectionObserver((all) => { for (const e of all) seen = e.isIntersecting; }).observe(tile);

function attend(now, reduced) {
  const r = tile.getBoundingClientRect(), ease = 1 - Math.exp(-Math.min(100, now - before) / 80);
  before = now;
  if (reduced) { gaze.x = gaze.y = 0; return; }
  const x = target ? Math.tanh((target[0] - r.left - r.width / 2) / 400) : 0, y = target ? Math.tanh((target[1] - r.top - r.height * 0.35) / 300) : 0;
  gaze.x += (x - gaze.x) * ease;
  gaze.y += (y - gaze.y) * ease;
}

const ready = Promise.all([createToy(canvas, new URL('../wall/understudy-stack.vrm', import.meta.url), { shot: SHOT }), talk.ready]).then(([draw]) => {
  const frame = () => {
    requestAnimationFrame(frame);
    if (!seen) return;
    const now = performance.now(), t = talk.now, { reduced } = talk;
    attend(now, reduced);
    const moving = draw(talk.live.at(AGENT, t), t, { reduced, gaze, blink: !reduced && blinksAt(AGENT, now) });
    window.understudy.last = { moving, gaze: { ...gaze }, costMs: performance.now() - now };
  };
  frame();
  requestAnimationFrame(() => requestAnimationFrame(() => tile.classList.add('ready')));
}).catch((e) => { console.warn('Understudy stays a picture:', e); });

/** For the checks. */
window.understudy = { talk, ready, last: null };
