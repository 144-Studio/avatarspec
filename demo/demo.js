// Avatar Spec gallery: builds the sample grid and wires the controls. No inline script or style (strict CSP).

const STATES = ['idle', 'listening', 'thinking', 'working', 'speaking', 'needs-you', 'error', 'offline'];
const MOODS = ['glad', 'curious', 'sheepish'];
const COLUMNS = [...STATES, ...MOODS];
const SEEDS = ['scout', 'nova', 'echo', 'moss'];

const ROWS = [
  { title: 'Moods', pkg: 'moods-states', sizes: [24, 48, 96], note: 'Generator (DiceBear Moods). Reads at every size.' },
  { title: 'Cats', pkg: 'cats-states', sizes: [24, 48, 96], note: 'Generator (DiceBear Cats). Reads at every size.' },
  { title: 'Critters', pkg: 'critters-states', sizes: [24, 48, 96], note: 'Generator (DiceBear Critters). Reads at every size. States pin the mouth and the mark: eye count is identity.' },
  { title: 'Dogs', pkg: 'dogs-states', sizes: [24, 48, 96], note: 'Generator (DiceBear Dogs). Reads at every size.' },
  { title: 'Line Face', pkg: 'line-face-states', sizes: [24, 48, 96], note: 'Generator (DiceBear Line Face). Reads at every size.' },
  { title: 'Lorelei Neutral', pkg: 'lorelei-neutral-states', sizes: [24, 48, 96], note: 'Generator (DiceBear Lorelei Neutral). Reads at every size.' },
  { title: 'Marbles', pkg: 'marbles-states', sizes: [24, 48, 96], note: 'Generator (DiceBear Marbles). Reads at every size. L0 stills ship as SVG and 64 px PNG: the SVG is the vector, and 512 px PNGs of its gradients would exceed the L0 budget.' },
  { title: 'Notionists Neutral', pkg: 'notionists-neutral-states', sizes: [24, 48, 96], note: 'Generator (DiceBear Notionists Neutral). Reads at every size.' },
  { title: 'Pixel Art', pkg: 'pixel-art-states', sizes: [24, 48, 96], note: 'Generator (DiceBear Pixel Art). Reads at every size.', ground: true },
  { title: 'Pixel Art Neutral', pkg: 'pixel-art-neutral-states', sizes: [24, 48, 96], note: 'Generator (DiceBear Pixel Art Neutral). Reads at every size.' },
  { title: 'Pixelbot', pkg: 'pixelbot-states', sizes: [24, 48, 96], note: 'Generator (DiceBear Pixelbot). Reads at every size.' },
  { title: 'Sprouts', pkg: 'sprouts-states', sizes: [24, 48, 96], note: 'Generator (DiceBear Sprouts). Reads at every size.' },
  { title: 'Lorelei', pkg: 'lorelei-states', sizes: [48, 96], note: 'Generator (DiceBear Lorelei). Large-size only: 48 px and up.', ground: true },
  { title: 'Open Peeps', pkg: 'open-peeps-states', sizes: [48, 96], note: 'Generator (DiceBear Open Peeps). Large-size only: 48 px and up.', ground: true },
  { title: 'Bears', pkg: 'bears-states', sizes: [48, 96], note: 'Generator (DiceBear Bears). Large-size only: 48 px and up.' },
  { title: 'Clay', pkg: 'clay-states', sizes: [48, 96], note: 'Generator (DiceBear Clay). Large-size only: 48 px and up. States pin the mouth and the mark: eye count is identity.' },
  { title: 'Cutouts', pkg: 'cutouts-states', sizes: [48, 96], note: 'Generator (DiceBear Cutouts). Large-size only: 48 px and up.' },
  { title: 'Initial Face', pkg: 'initial-face-states', sizes: [48, 96], note: 'Generator (DiceBear Initial Face). Large-size only: 48 px and up. States pin the eyes and the mark: the mouth is the initial, so there is no talk loop.' },
  { title: 'Jonna', pkg: 'jonna-states', sizes: [48, 96], note: 'Generator (DiceBear Jonna). Large-size only: 48 px and up.' },
  { title: 'Jonna Kids', pkg: 'jonna-kids-states', sizes: [48, 96], note: 'Generator (DiceBear Jonna Kids). Large-size only: 48 px and up.' },
  { title: 'Notionists', pkg: 'notionists-states', sizes: [48, 96], note: 'Generator (DiceBear Notionists). Large-size only: 48 px and up.', ground: true },
  { title: 'Shape Face', pkg: 'shape-face-states', sizes: [48, 96], note: 'Generator (DiceBear Shape Face). Large-size only: 48 px and up.' },
  { title: 'Thumbs', pkg: 'thumbs-states', sizes: [48, 96], note: 'Generator (DiceBear Thumbs). Large-size only: 48 px and up.' },
  { title: 'Voxel Art', pkg: 'voxel-art-states', sizes: [48, 96], note: 'Generator (DiceBear Voxel Art). Large-size only: 48 px and up.' },
  { title: 'Voxel Bot', pkg: 'voxel-bot-states', sizes: [48, 96], note: 'Generator (DiceBear Voxel Bot). Large-size only: 48 px and up. States pin the mouth and the mark: eye shape is identity.' },
  { title: 'Disc', pkg: 'minimal-l0', sizes: [48], seeds: ['disc'], instance: true, note: 'Instance package at L0: one hand-drawn still per state.' },
  { title: 'Toon Adventurer', pkg: 'toon-adventurer', sizes: [96], seeds: ['wren'], instance: true, note: 'Instance package at L2 (Kenney Toon Characters, CC0 1.0): its L0 stills and L1 loops here, cut from the same frames as its sprite atlas. Large-size only: 48 px and up.', link: { href: 'sprite/', text: 'Walk it in the L2 sprite demo' } },
  { title: 'Block Buddies', pkg: 'blockbuddies', sizes: [24, 48, 96], seeds: ['heavy-kakapo', 'gritty-sphinx', 'trench-trawler'], instance: true, perSeed: true, note: 'Instance packages at L0 and L1: one published Block Buddy each, stills and loops. Reads at every size.' },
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

// Rows of tiles that exist in the page, and whether each has its avatars mounted. Only rows within about one
// screen of the viewport hold <as-avatar> elements, so the page never fetches or animates the whole gallery at once.
const rows = new Map(); // tr -> { tiles: [{ slot, attrs, column }], timer, mounted }
const MOUNT_DELAY = 80; // ms a row must stay near the viewport before it mounts; a fast scroll still fetches the rows it lingers near, each file once

// Rows that read at 24 px come first, then the large-size-only rows; the nav links each row's heading.
const isFull = (row) => row.sizes.includes(24);

function buildNav(main) {
  const groups = [['Every size', ROWS.filter((r) => !r.instance && isFull(r))], ['Large-size only (48 px and up)', ROWS.filter((r) => !r.instance && !isFull(r))], ['Instance', ROWS.filter((r) => r.instance)]];
  const nav = el('nav', { class: 'styles', 'aria-label': 'Packages in this gallery' });
  for (const [label, rows] of groups) {
    const list = el('ul');
    for (const r of rows) list.append(el('li', {}, el('a', { href: `#row-${r.pkg}`, text: r.title })));
    nav.append(el('p', { text: label }), list);
  }
  main.append(nav);
}

function buildGallery() {
  const main = document.getElementById('gallery');
  buildNav(main);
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
          const pkg = row.perSeed ? `${row.pkg}/${seed}` : row.pkg; // instance packages: one per seed
          const tr = el('tr', {}, el('th', { scope: 'row', text: seed }));
          const tiles = [];
          for (const column of columns) {
            // The slot keeps the tile's size while it is empty, so mounting never moves the page. `trusted`:
            // these are the repository's own checked packages, whose art draws its own marks.
            const slot = el('div', { class: 'slot' });
            tiles.push({ slot, column, attrs: { src: `../packages/${pkg}/avatar.json`, name: seed, seed, size: String(size), trusted: '' } });
            tr.append(el('td', {}, slot));
          }
          rows.set(tr, { tiles, timer: 0, mounted: false });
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

/** Set one avatar's expression and motion from its column and the page's controls. */
function configure(avatar, column) {
  const state = document.getElementById('state').value;
  const mood = document.getElementById('mood').value;
  const isMood = MOODS.includes(column);
  const m = mood === 'none' ? '' : mood || (isMood ? column : '');
  avatar.setAttribute('state', state || (isMood ? 'idle' : column));
  if (m) avatar.setAttribute('mood', m); else avatar.removeAttribute('mood');
  avatar.setAttribute('motion', document.getElementById('reduced').checked ? 'off' : 'on');
}

function apply() {
  for (const { tiles, mounted } of rows.values()) {
    if (mounted) for (const { slot, column } of tiles) configure(slot.firstChild, column);
  }
  document.getElementById('hero').setAttribute('motion', document.getElementById('reduced').checked ? 'off' : 'on');
}

function mount(row) {
  row.mounted = true;
  for (const { slot, attrs, column } of row.tiles) {
    const avatar = el('as-avatar', attrs);
    configure(avatar, column);
    slot.append(avatar);
  }
}

function unmount(row) {
  row.mounted = false;
  for (const { slot } of row.tiles) slot.replaceChildren();
}

/** Mount each row as it comes within one screen of the viewport, and empty it when it leaves. */
function watchRows() {
  if (typeof IntersectionObserver !== 'function') { for (const row of rows.values()) mount(row); return; }
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const row = rows.get(entry.target);
      clearTimeout(row.timer);
      if (entry.isIntersecting && !row.mounted) row.timer = setTimeout(mount, MOUNT_DELAY, row);
      else if (!entry.isIntersecting && row.mounted) unmount(row);
    }
  }, { rootMargin: '100% 0px' });
  for (const tr of rows.keys()) observer.observe(tr);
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
  document.getElementById('play').addEventListener('click', playSession);
  document.addEventListener('as-error', (e) => console.warn('as-error', e.target.getAttribute('src'), e.detail), true);
  apply();
  watchRows();
}

init();
