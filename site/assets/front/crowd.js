// The home page's crowd: agents at work. A few at a time think, work, speak or need you. The one you point at is glad to
// see you, and the ones beside it look over. At rest they are one picture; their other faces load once they are in view.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const crowd = document.getElementById('crowd');
const pauseButton = document.getElementById('pause');
const tiles = [...crowd.querySelectorAll('a')].map((a) => ({ a, pic: a.querySelector('.pic'), tag: a.querySelector('.tag'), title: a.getAttribute('aria-label').split(',')[0], timer: 0, turn: 0, held: false, busy: false }));
let faces = null;
/** Every tile's faces, or none while they can't be had: the next one to ask tries again. */
const load = () => (faces ??= fetch('/assets/front/crowd.json').then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).catch(() => { faces = null; return []; }));

function rest(t) {
  clearTimeout(t.timer);
  t.turn += 1;
  t.busy = false;
  t.pic.replaceChildren();
  t.a.classList.remove('on', 'up');
}
/** One tile shows one state, over its picture, until it is told otherwise or `ms` is up. */
async function show(t, s, { word = '', ms = 0 } = {}) {
  clearTimeout(t.timer);
  t.turn += 1;
  const me = t.turn;
  t.busy = true;
  if (word) { t.tag.textContent = word; t.a.classList.add('on'); }
  const art = (await load())[tiles.indexOf(t)]?.[s];
  if (art) {
    const img = new Image();
    img.alt = '';
    img.src = art.startsWith('/') ? art : `data:image/svg+xml,${encodeURIComponent(calm.matches ? art.replace(/<style.*?<\/style>/gs, '') : art)}`;
    const ok = await img.decode().then(() => true, () => false);
    if (me !== t.turn) return;
    if (ok) t.pic.replaceChildren(img);
  }
  if (me === t.turn && ms) t.timer = setTimeout(rest, ms, t);
}
/** The tiles left, right, above and below, whatever the number of columns. */
function beside(t) {
  const cols = getComputedStyle(crowd).gridTemplateColumns.split(' ').length;
  const i = tiles.indexOf(t);
  return [i % cols ? i - 1 : -1, i % cols < cols - 1 ? i + 1 : -1, i - cols, i + cols].map((k) => tiles[k]).filter(Boolean);
}
function greet(t) {
  t.held = true;
  show(t, 'glad', { word: t.title });
  if (calm.matches) return;
  t.a.classList.add('up');
  for (const n of beside(t)) if (!n.held) { n.a.classList.remove('on'); show(n, 'curious', { ms: 900 }); }
}
function leave(t) { // a moment later, so a pointer leaves a trail of glad faces
  t.held = false;
  t.a.classList.remove('up', 'on');
  clearTimeout(t.timer);
  t.timer = setTimeout(rest, calm.matches ? 0 : 450, t);
}
for (const t of tiles) {
  t.a.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') greet(t); });
  t.a.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') leave(t); });
  t.a.addEventListener('focus', () => { if (t.a.matches(':focus-visible')) greet(t); });
  t.a.addEventListener('blur', () => { if (t.held) leave(t); });
  t.a.addEventListener('pointerdown', () => { if (!t.held) show(t, 'glad', { word: t.title, ms: 1200 }); });
}

// At work: every now and then somebody nobody is pointing at starts something, and later is done.
const ROW = ['working', 'thinking', 'speaking', 'needs-you', 'working', 'thinking'];
const MOST = 5; // at a time
let inView = false;
let paused = false;
let clock = 0;
let step = 0;
let last = []; // the newest eight to have had a turn
function tick() {
  clock = 0;
  if (!inView || paused || calm.matches || document.hidden) return;
  const free = tiles.filter((t) => !t.busy && !t.held && !last.includes(t));
  if (free.length && tiles.filter((t) => t.busy).length < MOST) {
    const t = free[Math.floor(Math.random() * free.length)];
    const s = ROW[step++ % ROW.length];
    last = [...last, t].slice(-8);
    show(t, s, { word: s.replace('needs-you', 'needs you'), ms: 2800 });
  }
  clock = setTimeout(tick, 750);
}
const start = () => { if (!clock) tick(); };
new IntersectionObserver((all) => { inView = all.at(-1).isIntersecting; if (inView) load().then(start); }, { threshold: 0.15 }).observe(crowd);
document.addEventListener('visibilitychange', start);

const settle = () => { for (const t of tiles) if (!t.held) rest(t); };
function mind() {
  pauseButton.hidden = calm.matches;
  if (calm.matches) settle(); else start();
}
calm.addEventListener('change', mind);
mind();
pauseButton.addEventListener('click', () => {
  paused = !paused;
  pauseButton.textContent = paused ? 'Play movement' : 'Pause movement';
  if (paused) settle(); else start();
});

// The three ways in: the one looking over a panel is glad when you reach for it.
for (const a of document.querySelectorAll('.ways a')) {
  const img = a.querySelector('img');
  const was = img.getAttribute('src');
  for (const e of ['pointerenter', 'focus']) a.addEventListener(e, () => { img.src = was.replace('.svg', '-glad.svg'); });
  for (const e of ['pointerleave', 'blur']) a.addEventListener(e, () => { img.src = was; });
}
