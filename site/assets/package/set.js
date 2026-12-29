// A package that is a few drawings and nothing else. Press one and it comes to the front; press it again, or Escape, and it goes back.
import { Face } from '/voice/face.js';
import { $, all, calm, data, getJson, hush, talks, tell } from './page.js';

const stage = $('stage');
const who = $('who');
const means = $('means');
const cells = all('#set button');
const speaking = cells.find((c) => c.dataset.mode === 'speaking');
let big = null;

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
// The drawing sits 6 of 128 left of and below the middle of its file, to leave room for a badge.
const ASIDE = 0.0469;

/** Where a cell's picture has to go to stand in the middle of the stage. */
function middle(cell) {
  const s = stage.getBoundingClientRect(), r = cell.querySelector('.cell').getBoundingClientRect();
  const k = (Math.min(s.width, s.height) * 0.86) / r.width, off = ASIDE * k * r.width;
  return `translate(${s.left + s.width / 2 - r.left - r.width / 2 + off}px, ${s.top + s.height / 2 - r.top - r.height / 2 - off}px) scale(${k})`;
}
function move(cell, to, duration) {
  const pic = cell.querySelector('img'), now = getComputedStyle(pic).transform;
  pic.style.transform = to === 'none' ? '' : to;
  if (!calm.matches) pic.animate([{ transform: now }, { transform: to }], { duration, easing: EASE });
}
function front(cell) {
  const from = big;
  big = cell === big ? null : cell;
  stage.classList.toggle('one', !!big);
  for (const c of cells) c.setAttribute('aria-pressed', String(c === big));
  means.textContent = big ? data.states[big.dataset.mode] : data.say.press;
  const mode = big?.dataset.mode ?? 'idle';
  tell({ mode });
  for (const i of all('.sizes img')) i.src = data.stills[mode];
  if (from) move(from, 'none', 200);
  if (big) move(big, middle(big), 300);
}
for (const c of cells) c.addEventListener('click', () => { const was = big; hush(); if (big === was) front(c); else if (c !== was) front(c); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && big) front(big); });
new ResizeObserver(() => { if (big) big.querySelector('img').style.transform = middle(big); }).observe(stage);

let face = null;
talks({
  start: async () => {
    face ??= new Face(await getJson(data.face), data.slug);
    await face.ready;
    if (big !== speaking) front(speaking);
  },
  frame: (s, tracks, t) => {
    if (!face.element.isConnected) who.append(face.element);
    stage.classList.add('talking');
    face.draw(s, tracks, t, { reduced: calm.matches });
  },
  end: () => {
    face?.remove();
    stage.classList.remove('talking');
    if (big && big === speaking) front(big);
  },
});
