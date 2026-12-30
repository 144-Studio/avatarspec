// A generative package: type a name and its face is drawn here, in the browser, from the package's own files.
import { Face } from '/voice/face.js';
import { drawer, warmOn } from '/assets/draw/draw.js';
import { $, all, calm, data, getJson, hush, main, say, spoken, states, talks, tell } from './page.js';
import { edges } from './edges.js';

const LONGEST = 40; // characters in a name
const faces = drawer(data.slug);
const stage = $('stage');
const who = $('who');
const img = who.querySelector('img');
const input = $('name'); // not there when the style writes a letter that is not the name's own (data.letter): those faces are shown without names
const crowd = $('crowd');
let name = data.seed;
let mode = 'idle';
let turn = 0; // the newest drawing asked for: an older one that comes back late is dropped
let roll = 0; // the newest name asked for

for (const e of [main.querySelector('.toy'), main.querySelector('.strip'), crowd]) warmOn(e, faces);

/** The picture of one name in one state. The package's own name has files, so it works without the drawing code; any other rejects. */
const picture = (n, s) => faces.picture(n, s).catch((e) => { if (n !== data.seed) throw e; return data.stills[s]; });

async function draw({ small = true } = {}) {
  turn += 1;
  const me = turn;
  const [n, s] = [name, mode];
  try {
    // The stage takes its colour from the resting picture: a speech bubble at the edge must not change it.
    const [src, plain] = await Promise.all([picture(n, s), picture(n, 'idle')]);
    const edge = plain.startsWith('data:') ? await edges(plain) : null;
    if (me !== turn) return;
    img.src = src;
    img.alt = data.letter ? `${data.title}, ${spoken(s)}` : `${n} in the ${data.title} style, ${spoken(s)}`;
    img.hidden = false;
    say();
    if (edge) {
      stage.classList.toggle('open', edge.open);
      if (edge.colour) stage.style.setProperty('--stage', edge.colour); else stage.style.removeProperty('--stage');
    }
    if (small) for (const i of all('.sizes img')) i.src = src;
  } catch (e) {
    if (me !== turn) return;
    console.error('draw:', e);
    img.hidden = true; // never another name's face under this name
    say(data.say.cannotDraw);
  }
  tell({ name: n, mode: s });
  for (const b of crowd.children) b.setAttribute('aria-pressed', String(b.dataset.name === n));
  if (small) for (const b of all('.strip [data-mode]')) picture(n, b.dataset.mode).then((src) => { if (me === turn) b.querySelector('img').src = src; }, () => {});
}

const mark = states((s) => { mode = s; draw(); dress(); });

// ---------- the name ----------

function call(n, more) {
  hush();
  name = n;
  return draw(more);
}
input?.addEventListener('input', () => { roll += 1; call(input.value.trim() || data.seed); });

/** Puts a name in its field, where there is one, and gives it back. */
function put(n) {
  if (input) input.value = n;
  return n;
}

$('shuffle').addEventListener('click', async () => {
  roll += 1;
  const me = roll;
  await faces.ready().catch(() => {}); // the first press loads the drawing code: a name typed meanwhile wins
  if (me !== roll) return;
  const pool = data.names.filter((n) => n !== name);
  const pick = () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
  // A few faces go by and one stays. Typing, or another press, takes over at once.
  for (let i = 0; i < 4 && !calm.matches; i++) {
    await call(put(pick()), { small: false });
    await new Promise((ok) => { setTimeout(ok, 70); });
    if (me !== roll) return;
  }
  call(put(pick()));
});

// ---------- the same style, other names ----------

function person(n) {
  const [b, pic, i, text] = ['button', 'span', 'img', 'span'].map((t) => document.createElement(t));
  b.type = 'button';
  b.dataset.name = n;
  b.setAttribute('aria-pressed', String(n === name));
  pic.className = 'pic';
  i.alt = '';
  i.width = 96;
  i.height = 96;
  text.textContent = n;
  pic.append(i);
  b.append(pic, text);
  return b;
}
crowd.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  roll += 1;
  call(put(b.dataset.name));
  stage.scrollIntoView({ block: 'nearest', behavior: calm.matches ? 'auto' : 'smooth' });
});

let peopled = false;
/** Everyone in the row does what the one on the stage does. */
function dress() {
  if (!peopled) return;
  const s = mode;
  for (const b of crowd.children) faces.picture(b.dataset.name, s).then((src) => { if (s === mode) b.querySelector('img').src = src; }, () => {});
}
// The page comes with the package's eight sample names. Once the row is in view and can be drawn, there are more.
new IntersectionObserver(async (entries, o) => {
  if (!entries.some((e) => e.isIntersecting)) return;
  o.disconnect();
  if (data.letter) { peopled = true; dress(); return; } // the eight samples are all there are
  try {
    const people = await Promise.all(data.names.slice(0, 24).map(async (n) => { const b = person(n); b.querySelector('img').src = await faces.picture(n, mode); return b; }));
    if (crowd.contains(document.activeElement)) return; // somebody is choosing: leave what they are choosing from
    crowd.replaceChildren(...people);
    for (const b of crowd.children) b.setAttribute('aria-pressed', String(b.dataset.name === name));
    peopled = true;
    dress();
  } catch { /* the eight sample names stay */ }
}).observe(crowd);

// ---------- talking ----------

let face = null;
/** A talking face for any name, from the mouths the style already has. The one made for the talking page has more of them, and is used for its own name. */
async function talker(n) {
  const made = await getJson(data.face);
  if (n === made.agent) return made;
  const { set, part, map } = data.mouths;
  const still = { still: true };
  const mouths = {};
  for (const [shape, variant] of Object.entries(map)) mouths[shape] = await faces.draw(n, part === 'mouth' ? 'speaking' : 'idle', { ...still, parts: { [part]: variant } });
  return { format: made.format, set, pre: '', post: '', rest: await faces.draw(n, 'idle', still), mouths };
}
talks({
  start: async () => {
    const next = new Face(await talker(name), name);
    await next.ready;
    face = next;
    mode = 'speaking';
    mark(mode);
    who.append(face.element);
    draw({ small: false });
  },
  frame: (s, tracks, t) => face.draw(s, tracks, t, { reduced: calm.matches }),
  end: () => {
    face?.remove();
    face = null;
    mode = 'idle';
    mark(mode);
    dress();
    return draw();
  },
});
calm.addEventListener('change', () => draw());

// A link can bring a name: /packages/<slug>/#name=ada. After the #, so the name never reaches a server.
function fromLink() {
  if (!input) return;
  const n = new URLSearchParams(location.hash.slice(1)).get('name')?.replace(/\p{C}/gu, '').trim().slice(0, LONGEST);
  if (!n || n === name) return;
  roll += 1;
  call(put(n));
}
fromLink();
addEventListener('hashchange', fromLink);

// On a phone, the keyboard covers half the page. While it is open, the avatar shrinks to what is left above it, so the
// name field and the face it draws are both in view. Only the keyboard ends this, not leaving the field: pressing Shuffle
// must not move Shuffle.
const view = window.visualViewport;
const show = main.querySelector('.show');
function fit() {
  const open = innerWidth <= 860 && innerHeight - view.height > 120;
  const typing = show.classList.contains('typing');
  if (!open) { show.classList.remove('typing'); return; }
  if (!typing && document.activeElement !== input) return;
  show.classList.add('typing');
  show.style.setProperty('--seen', `${Math.round(view.height)}px`);
  if (!typing) requestAnimationFrame(() => scrollBy(0, stage.getBoundingClientRect().top - view.offsetTop - 8));
}
if (input) view?.addEventListener('resize', fit);
input?.addEventListener('focus', () => view && fit()); // the keyboard may be open already
