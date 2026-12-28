// Who wears what in the block world. Three body shapes; colours are changed cell by cell, and some wear a gallery
// avatar as their face.

import { createFigure } from './figure.js';

export const SLOT = { // where a drawn face goes, around the head bone
  stack: { centre: [0, 0.225, 0.17], width: 0.42, height: 0.38 },
  loaf: { centre: [0, 0.23, 0.22], width: 0.46, height: 0.37 },
  notch: { centre: [0, 0.175, 0.2], width: 0.43, height: 0.33 },
};
const CORAL = { '#3457e0': '#ef6f52', '#ffd9c2': '#c98662', '#ff5a3d': '#2c3f7c', '#ffb39a': '#b86a4b' };
// Somebody from the gallery: the head in their own skin, the rest from the picture they came out of.
const DRAWN = { '#fbf3e4': 'skin', '#f4c430': '#f7f1e3', '#2456c9': 'edge', '#e0452f': 'edge', '#1f2430': '#2c2f45' };
// On the corner everybody wears what they wear on the street, so the eye knows them on both sides of the line.
const STREET = {
  nova: { '#3457e0': '#a4522f', '#ff5a3d': '#f0cb74' },
  moss: { '#f4c430': '#8c8574', '#2456c9': '#8f2438', '#e0452f': '#a32b40', '#1f2430': '#26241f' },
  juniper: { '#3457e0': '#2a4296', '#ffd9c2': '#c98662', '#ff5a3d': '#2b201c', '#ffb39a': '#b86a4b' },
  scout: { '#fbf3e4': 'skin', '#f4c430': '#4a79ae', '#2456c9': '#f6f2e8', '#e0452f': '#f6f2e8', '#1f2430': '#34588a' },
};
export const LOOKS = {
  lever: { nova: { shape: 'loaf' }, moss: { shape: 'stack' }, scout: { shape: 'stack', colours: DRAWN, face: 'critters' } },
  walk: {
    nova: { shape: 'loaf' }, echo: { shape: 'notch' }, moss: { shape: 'stack' }, juniper: { shape: 'loaf', colours: CORAL },
    scout: { shape: 'stack', colours: DRAWN, face: 'critters' },
    quill: { shape: 'notch', colours: { '#2b2550': '#f2e3c4', '#b9a5ff': 'skin', '#ff7a45': '#33476b' }, face: 'line-face' },
  },
  corner: { nova: { shape: 'loaf', colours: STREET.nova }, moss: { shape: 'stack', colours: STREET.moss }, juniper: { shape: 'loaf', colours: STREET.juniper }, scout: { shape: 'stack', colours: STREET.scout, face: 'critters' } },
};

const pale = (c) => { const { l } = c.getHSL({}); return l > 0.72; }; // too light to tell hands and shoes from the rest

/** `model` is the bytes of that look's body file, `face` its gallery face or nothing. */
export function dressed(id, look, model, face, picture) {
  const own = face && { skin: `#${(face.skin || face.edge).getHexString()}`, edge: pale(face.edge) ? '#2f5fa8' : `#${face.edge.getHexString()}` };
  const colours = Object.fromEntries(Object.entries(look.colours || {}).map(([a, b]) => [a, own?.[b] || b]));
  return createFigure(id, model, { colours, face, slot: SLOT[look.shape], picture });
}
