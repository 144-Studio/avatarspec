// The street corner's cameras, in the form shots.js reads: [position, target] at the start and end of each one, and how
// many metres must always fit across. All at eye level and all from the same side of the people talking.

const from = (deg, far, x, z, y = 1.55, ty = 1.2) => [[x + Math.sin((deg * Math.PI) / 180) * far, y, z + Math.cos((deg * Math.PI) / 180) * far], [x, ty, z]];

export const CITY_SHOTS = [
  { at: 0, who: ['left', 'midleft', 'midright', 'right'], across: 4.6, from: from(4, 7.6, 0.15, -0.1, 1.5, 1.32), to: from(3, 7, 0.1, -0.1, 1.5, 1.32) }, // everybody, the shop and the street
  { at: 6, who: ['left', 'midleft'], across: 2.4, from: from(20, 4.5, -0.95, 0.1, 1.58, 1.36), to: from(18, 4.2, -0.95, 0.1, 1.58, 1.36) }, // the left pair, shop behind
  { at: 11, who: ['midright', 'right'], across: 2.4, from: from(-20, 4.6, 0.95, 0.1, 1.58, 1.36), to: from(-18, 4.3, 0.95, 0.1, 1.58, 1.36) }, // the right pair, street behind
  { at: 16, who: ['midleft'], across: 1.6, from: from(9, 3.1, -0.5, -0.2, 1.62, 1.5), to: from(8, 2.9, -0.5, -0.2, 1.62, 1.5) },
  { at: 20, who: ['right'], across: 1.6, from: from(-30, 3.2, 1.2, 0.6, 1.62, 1.5), to: from(-28, 3, 1.2, 0.6, 1.62, 1.5) },
  { at: 24, who: ['left'], across: 1.6, from: from(27, 3.2, -1.36, 0.6, 1.62, 1.5), to: from(25, 3, -1.36, 0.6, 1.62, 1.5) },
  { at: 28, who: ['left', 'midleft', 'midright', 'right'], across: 6.2, from: from(-8, 11.4, 0.7, -0.6, 1.4, 1.0), to: from(-5, 10.8, 0.6, -0.6, 1.4, 1.02) }, // wide and a little lower, for the wet road
];

/** On a phone: one or two people fill the width, with the street above them. */
export const CITY_UPRIGHT = [
  { at: 0, who: ['left', 'midleft', 'midright', 'right'], across: 4, from: from(3, 8, -0.1, 0, 1.5, 1.3), to: from(3, 8, -0.06, 0, 1.5, 1.3) },
  { at: 6, who: ['left', 'midleft'], across: 1.8, from: from(18, 5, -0.98, 0.1, 1.55, 1.2), to: from(17, 5, -0.98, 0.1, 1.55, 1.2) },
  { at: 11, who: ['midright', 'right'], across: 1.8, from: from(-18, 5, 0.86, 0.1, 1.55, 1.2), to: from(-17, 5, 0.86, 0.1, 1.55, 1.2) },
  { at: 16, who: ['midleft'], across: 1.15, from: from(8, 5, -0.5, -0.2, 1.58, 1.3), to: from(8, 5, -0.5, -0.2, 1.58, 1.3) },
  { at: 20, who: ['right'], across: 1.15, from: from(-26, 5, 1.16, 0.6, 1.58, 1.3), to: from(-26, 5, 1.16, 0.6, 1.58, 1.3) },
  { at: 24, who: ['left'], across: 1.15, from: from(24, 5, -1.32, 0.6, 1.58, 1.3), to: from(24, 5, -1.32, 0.6, 1.58, 1.3) },
  { at: 28, who: ['left', 'midleft', 'midright', 'right'], across: 4.2, from: from(-6, 9, 0.2, -0.4, 1.4, 1.35), to: from(-6, 9, 0.15, -0.4, 1.4, 1.35) },
];

export const CITY_LENGTH = 33; // seconds the cameras above last, for a preview that loops
