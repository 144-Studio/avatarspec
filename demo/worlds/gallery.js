// The row of pictures. Press one and it is the next to stand up: from that moment the tile is the character's own face,
// drawn by the world in exactly the tile's place on the screen, so nothing is swapped when it leans out and walks in.

import { portrait } from './stages/block/face.js';

// Those whose face, ears and crown come out of the picture with them.
const FACES = { critters: 'Critter', cats: 'Cat', bears: 'Bear', dogs: 'Dog', sprouts: 'Sprout', thumbs: 'Thumb' };

/** pick(name) starts the next one; it may take a moment, and the row waits for it. */
export function createGallery(root, pick) {
  const row = root.querySelector('div');
  const tiles = new Map();
  let away = null; // the tile that is now drawn by the world
  let filled = null;

  async function fill() {
    for (const [name, label] of Object.entries(FACES)) {
      const button = Object.assign(document.createElement('button'), { type: 'button' });
      button.setAttribute('aria-label', `${label}: step out of the picture`);
      const img = Object.assign(new Image(64, 64), { alt: '' });
      button.append(img);
      row.append(button);
      tiles.set(name, button);
      button.addEventListener('click', async () => {
        if (root.dataset.busy) return;
        root.dataset.busy = name;
        try { await pick(name); } finally { delete root.dataset.busy; }
      });
    }
    await Promise.all([...tiles].map(async ([name, button]) => {
      const img = button.firstChild;
      img.src = URL.createObjectURL(await portrait(new URL(`faces/${name}.json`, import.meta.url).href));
      await img.decode();
      URL.revokeObjectURL(img.src);
    }));
  }

  return {
    get shown() { return !root.hidden; },
    async show() { if (!root.hidden) return; root.hidden = false; await (filled ||= fill()); },
    hide() {
      const had = root.contains(document.activeElement);
      root.hidden = true;
      this.back();
      return had; // the caller finds the keyboard a new place
    },
    /** The world draws this tile from now on. */
    lend(name) { this.back(); away = tiles.get(name); away.dataset.away = ''; },
    back() { if (away) delete away.dataset.away; away = null; },
    /** Where the lent tile is on the screen. */
    place: () => away?.firstChild.getBoundingClientRect() || null,
  };
}
