// The gallery: one picture per card. Hover, keyboard focus or a card's play button loads and plays the rest, one card at a time.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const cards = [...document.querySelectorAll('.card')];
const WAIT = 90; // ms: a pointer passing over loads nothing
const HOLD = 1500; // ms: each expression stays long enough to read
let on = null;
let run = 0;

const kept = new Map();
function load(url) {
  if (!kept.has(url)) {
    const image = new Image();
    image.src = url;
    // One that fails is asked for again the next time its card plays.
    kept.set(url, image.decode().then(() => image, () => { kept.delete(url); return null; }));
  }
  return kept.get(url);
}
const pause = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

function stop() {
  run += 1;
  if (!on) return;
  on.img.src = on.idle;
  on.card.classList.remove('on');
  on.card.querySelector('.try').setAttribute('aria-pressed', 'false');
  on = null;
}

async function play(card) {
  if (on?.card === card) return;
  stop();
  run += 1;
  const me = run;
  const img = card.querySelector('img');
  const now = card.querySelector('.now');
  const plays = JSON.parse(card.dataset.plays);
  if (!plays.length) return;
  on = { card, img, idle: img.getAttribute('src') };
  card.querySelector('.try').setAttribute('aria-pressed', 'true');
  // Swapped only once the picture can be drawn, so nothing flashes.
  const show = async (name, url) => {
    const ok = await load(url);
    if (me !== run) return false;
    if (ok) { img.src = url; now.textContent = name; card.classList.add('on'); }
    return true;
  };
  // With reduced motion there is one change and no loop: its last picture, for as long as you stay.
  if (calm.matches) { await show(plays.at(-1).s, plays.at(-1).still); return; }
  for (;;) {
    for (const { s, loop } of plays) {
      if (!(await show(s, loop))) return;
      await pause(HOLD);
      if (me !== run) return;
    }
  }
}

for (const card of cards) {
  const link = card.querySelector('a');
  let timer;
  link.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') timer = setTimeout(play, WAIT, card); });
  link.addEventListener('pointerleave', (e) => {
    clearTimeout(timer);
    if (e.pointerType !== 'touch' && on?.card === card && !link.matches(':focus-visible')) stop();
  });
  link.addEventListener('focus', () => { if (link.matches(':focus-visible')) play(card); });
  link.addEventListener('blur', () => { if (on?.card === card) stop(); });
  card.querySelector('.try').addEventListener('click', () => (on?.card === card ? stop() : play(card)));
}
const watch = new IntersectionObserver((all) => { for (const e of all) if (!e.isIntersecting && on?.card === e.target) stop(); });
for (const c of cards) watch.observe(c);
addEventListener('keydown', (e) => { if (e.key === 'Escape') stop(); });

// One format at a time, any number of abilities. Each number says how many you would see; a choice that would show
// nothing stays in place but can't be picked.
const $ = (id) => document.getElementById(id);
const form = $('filters');
const count = $('count');
const means = $('means');
const formats = [...form.querySelectorAll('[name="format"]')];
const abilities = [...form.querySelectorAll('[name="can"]')];
const hint = means.textContent;
let last = null; // the choice explained beside the count: the one picked last

const format = () => formats.find((b) => b.checked).value;
const wants = () => new Set(abilities.filter((b) => b.checked).map((b) => b.value));
const labelOf = (b) => b.nextElementSibling.firstChild.textContent.trim();
const fits = (c, f, w) => (f === 'all' || c.dataset.format === f) && [...w].every((a) => c.dataset.can.split(' ').includes(a));
const many = (f, w) => cards.filter((c) => fits(c, f, w)).length;

/** Set the choices from the address. A value that isn't one of this page's own choices is ignored. */
function fromAddress() {
  const asked = new URLSearchParams(location.search);
  (formats.find((b) => b.value === asked.get('format')) ?? formats[0]).checked = true;
  const can = (asked.get('can') ?? '').split(' ');
  for (const b of abilities) b.checked = can.includes(b.value);
  if (!many(format(), wants())) for (const b of abilities) b.checked = false;
  last = abilities.findLast((b) => b.checked) ?? (format() === 'all' ? null : formats.find((b) => b.checked));
}

function filter(by) {
  stop();
  const f = format();
  const w = wants();
  const n = many(f, w);
  const set = (b, k) => { b.nextElementSibling.querySelector('.n').textContent = k; b.setAttribute('aria-disabled', String(!k && !b.checked)); };
  for (const b of formats) set(b, many(b.value, w));
  for (const b of abilities) set(b, many(f, new Set([...w, b.value])));
  for (const c of cards) c.hidden = !fits(c, f, w);
  if (by) last = by.checked && by.dataset.means ? by : abilities.findLast((b) => b.checked) ?? (f === 'all' ? null : formats.find((b) => b.checked));
  const any = f !== 'all' || w.size > 0;
  count.textContent = any ? `${n} of ${cards.length} avatars` : `${n} avatars`;
  means.textContent = last ? '' : hint;
  if (last) {
    const b = document.createElement('b');
    b.textContent = labelOf(last);
    means.append(b, ` ${last.dataset.means}`);
  }
  $('clear').hidden = !any;
  $('none').hidden = n > 0;
  if (!by) return;
  const q = new URLSearchParams();
  if (f !== 'all') q.set('format', f);
  if (w.size) q.set('can', [...w].join(' '));
  history.replaceState(null, '', q.size ? `?${q}` : location.pathname);
}

for (const b of [...formats, ...abilities]) {
  b.addEventListener('click', (e) => { if (b.getAttribute('aria-disabled') === 'true') e.preventDefault(); });
  // Arrow keys can still land on a format with none left: it wins, and the abilities go.
  b.addEventListener('change', () => { if (!many(format(), wants())) for (const a of abilities) a.checked = false; filter(b); });
}
for (const b of document.querySelectorAll('[data-clear]')) {
  b.addEventListener('click', () => {
    formats[0].checked = true;
    for (const a of abilities) a.checked = false;
    filter(formats[0]);
    formats[0].focus({ preventScroll: true });
  });
}
form.addEventListener('submit', (e) => e.preventDefault());
// Back can bring this page out of the browser's memory with the boxes as they were, or reload it with none.
addEventListener('pageshow', () => { fromAddress(); filter(); });
fromAddress();
filter();
