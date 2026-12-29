// The row of pictures. Press one and it is the next to stand up: from that moment the tile is the character's own face,
// drawn by the world in exactly the tile's place on the screen, so nothing is swapped when it leans out and walks in.

import { within } from './runtime/math.js';
import { portrait, readFace } from './stages/block/face.js';

// Those whose face, ears and crown come out of the picture with them.
const FACES = { critters: 'Critter', cats: 'Cat', bears: 'Bear', dogs: 'Dog', sprouts: 'Sprout', thumbs: 'Thumb' };

const address = (name) => new URL(`faces/${name}.json`, import.meta.url).href;

/**
 * Loads the faces in the row, with the scene and not when the row comes: a browser can take ten seconds to ask for a
 * file on a page that has been playing for a while. Returns the names that came; the others get no tile. The scene waits
 * for them, so one that is stuck counts as not coming.
 */
export async function loadTiles() {
  const came = await Promise.all(Object.keys(FACES).map((name) => within(readFace(address(name)), 5000).then((face) => face && name, () => null)));
  return came.filter(Boolean);
}

/** pick(name) starts the next one; it may take a moment, and the row waits for it. `names`: what loadTiles returned. */
export function createGallery(root, names, pick) {
  const row = root.querySelector('div');
  const tiles = new Map();
  let away = null; // the tile that is now drawn by the world

  for (const name of names) {
    const button = Object.assign(document.createElement('button'), { type: 'button' });
    button.setAttribute('aria-label', `${FACES[name]}: step out of the picture`);
    const img = Object.assign(new Image(64, 64), { alt: '' });
    button.append(img);
    row.append(button);
    tiles.set(name, button);
    button.addEventListener('click', async () => {
      if (root.dataset.busy) return;
      root.dataset.busy = name;
      try { await pick(name); } finally { delete root.dataset.busy; }
    });
    portrait(address(name)).then(async (picture) => {
      img.src = URL.createObjectURL(picture);
      await img.decode();
      URL.revokeObjectURL(img.src);
    }).catch((e) => { console.error(e); button.remove(); }); // no picture, no tile
  }

  return {
    get shown() { return !root.hidden; },
    show() { root.hidden = false; },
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
