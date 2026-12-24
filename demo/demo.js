// Avatar Spec gallery: builds the sample grid and wires the controls. No inline script or style (strict CSP).

const STATES = ['idle', 'listening', 'thinking', 'working', 'speaking', 'needs-you', 'error', 'offline'];
const MOODS = ['glad', 'curious', 'sheepish'];
const COLUMNS = [...STATES, ...MOODS];
const SEEDS = ['scout', 'nova', 'echo', 'moss'];

const ROWS = [
  { title: 'Moods', pkg: 'moods-states', sizes: [24, 48, 96], note: 'Generator (DiceBear Moods). Reads at every size.' },
  { title: 'Lorelei', pkg: 'lorelei-states', sizes: [96], note: 'Generator (DiceBear Lorelei). Large-size only: 48 px and up.', ground: true },
  { title: 'Open Peeps', pkg: 'open-peeps-states', sizes: [96], note: 'Generator (DiceBear Open Peeps). Large-size only: 48 px and up.', ground: true },
  { title: 'Disc', pkg: 'minimal-l0', sizes: [48], seeds: ['disc'], note: 'Instance package at L0: one hand-drawn still per state.' },
  { title: 'Toon Adventurer', pkg: 'toon-adventurer', sizes: [96], seeds: ['wren'], note: 'Instance package at L2 (Kenney Toon Characters, CC0 1.0): its L0 stills and L1 loops here, cut from the same frames as its sprite atlas. Large-size only: 48 px and up.', link: { href: 'sprite/', text: 'Walk it in the L2 sprite demo' } },
];

const el = (tag, props = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v);
  }
  node.append(...children);
  return node;
};

const cells = [];

function buildGallery() {
  const main = document.getElementById('gallery');
  for (const row of ROWS) {
    const section = el('section', { class: row.ground ? 'row ground' : 'row', 'aria-labelledby': `row-${row.pkg}` },
      el('h2', { id: `row-${row.pkg}`, text: row.title }),
      el('p', { class: 'note', text: row.note }, ...(row.link ? [' ', el('a', { href: row.link.href, text: row.link.text })] : [])));
    for (const size of row.sizes) {
      // At large sizes eleven columns do not fit a laptop screen: core states and moods get a table each.
      const groups = size >= 96
        ? [[STATES, `${row.title} at ${size} px: core states`], [MOODS, `${row.title} at ${size} px: moods (shown while idle)`]]
        : [[COLUMNS, `${row.title} at ${size} px`]];
      for (const [columns, title] of groups) {
        const table = el('table', { class: `grid size-${size}` });
        table.append(el('caption', { text: title }));
        const head = el('tr', {}, el('th', { scope: 'col', text: 'Seed' }));
        for (const c of columns) head.append(el('th', { scope: 'col', text: c }));
        table.append(el('thead', {}, head));
        const body = el('tbody');
        for (const seed of row.seeds ?? SEEDS) {
          const tr = el('tr', {}, el('th', { scope: 'row', text: seed }));
          for (const column of columns) {
            const avatar = el('as-avatar', { src: `../packages/${row.pkg}/avatar.json`, name: seed, seed, size: String(size) });
            cells.push({ avatar, column });
            tr.append(el('td', {}, avatar));
          }
          body.append(tr);
        }
        table.append(body);
        // The wrapper scrolls on narrow screens, so it takes focus for keyboard scrolling.
        section.append(el('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': title }, table));
      }
    }
    main.append(section);
  }
}

function apply() {
  const state = document.getElementById('state').value;
  const mood = document.getElementById('mood').value;
  const attention = document.getElementById('attention').value;
  const reduced = document.getElementById('reduced').checked;
  for (const { avatar, column } of cells) {
    const isMood = MOODS.includes(column);
    const s = state || (isMood ? 'idle' : column);
    const m = mood === 'none' ? '' : mood || (isMood ? column : '');
    avatar.setAttribute('state', s);
    avatar.setAttribute('attention', attention);
    if (m) avatar.setAttribute('mood', m); else avatar.removeAttribute('mood');
    avatar.setAttribute('motion', reduced ? 'off' : 'on');
  }
  document.getElementById('hero').setAttribute('motion', reduced ? 'off' : 'on');
}

// A short scripted session for the hero, driven through setClaims() so TTLs and the mood rule apply.
function playSession() {
  const hero = document.getElementById('hero');
  const t0 = Date.now();
  const at = (s) => new Date(t0 + s * 1000).toISOString();
  const steps = [
    [0, [{ kind: 'state', value: 'listening', since: at(0) }]],
    [2, [{ kind: 'state', value: 'thinking', since: at(2) }]],
    [5, [{ kind: 'state', value: 'working', since: at(5) }]],
    [9, [{ kind: 'state', value: 'needs-you', attention: 'approval', since: at(9) }]],
    [13, [{ kind: 'state', value: 'speaking', since: at(13) }]],
    [16, [{ kind: 'state', value: 'idle', since: at(16) }, { kind: 'event', value: 'celebrate', since: at(16) }]],
    [24, [{ kind: 'state', value: 'idle', since: at(24) }]],
  ];
  for (const [s, claims] of steps) setTimeout(() => hero.setClaims(claims), s * 1000);
}

function init() {
  buildGallery();
  const hero = document.getElementById('hero');
  const label = document.getElementById('hero-label');
  hero.addEventListener('as-state', () => { label.textContent = hero.getAttribute('aria-label') || 'scout'; });
  hero.addEventListener('as-level', () => { label.textContent = hero.getAttribute('aria-label') || 'scout'; });
  hero.setAttribute('state', 'idle');
  document.getElementById('controls').addEventListener('change', apply);
  document.getElementById('dark').addEventListener('change', (e) => {
    document.documentElement.dataset.theme = e.target.checked ? 'dark' : 'light';
  });
  document.getElementById('play').addEventListener('click', playSession);
  if (matchMedia('(prefers-color-scheme: dark)').matches) {
    document.getElementById('dark').checked = true;
    document.documentElement.dataset.theme = 'dark';
  }
  document.addEventListener('as-error', (e) => console.warn('as-error', e.target.getAttribute('src'), e.detail), true);
  apply();
}

init();
