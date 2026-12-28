// The speech mouths for every DiceBear-based sample style: six shapes, or open and closed where `simple` is set. A string is one of the style's own mouths; anything else is
// drawn here, in the style's own coordinates, ink and line weight, to fill a gap. The drawings are CC0 1.0, like the art.
//
//   closed  p b m, silence     teeth  s f t     open  e i n     wide  a     round  o r     pucker  oo w
//   bite    f v, where the teeth and the lip can both be seen; without one, `teeth` is shown

const color = (c) => (/^(#|none)/.test(c) ? c : { type: 'color', name: c });
const el = (name, attributes) => ({ name, type: 'element', attributes });
/** A filled shape. */
const F = (d, fill = 'ink', extra = {}) => el('path', { d, fill: color(fill), ...extra });
/** A stroked line. */
const L = (d, width, ink = 'ink') => el('path', { d, fill: 'none', stroke: color(ink), 'stroke-width': String(width), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
const O = (cx, cy, rx, ry, fill = 'ink') => el('ellipse', { cx: `${cx}`, cy: `${cy}`, rx: `${rx}`, ry: `${ry}`, fill: color(fill) });
const ring = (cx, cy, rx, ry, width, ink = 'ink') => el('ellipse', { cx: `${cx}`, cy: `${cy}`, rx: `${rx}`, ry: `${ry}`, fill: 'none', stroke: color(ink), 'stroke-width': `${width}` });
/** A pill with a strip of teeth: centre, half-width, half-height. `white` is the strip's height, as a share of h. */
const T = (cx, cy, w, h, ink = 'ink', white = 0.75) => [
  F(`M${cx - w + h} ${cy - h}h${2 * (w - h)}a${h} ${h} 0 0 1 0 ${2 * h}h${-2 * (w - h)}a${h} ${h} 0 0 1 0 ${-2 * h}`, ink),
  F(`M${cx - w + h} ${cy - h * (white > 0.75 ? 0.6 : 0.55)}h${2 * (w - h)}v${h * white}h${-2 * (w - h)}z`, '#ffffff'),
];
/** Top teeth on the lower lip: centre, top, half-width, height, and the lip's colour. */
const B = (cx, y, w, h, lip, ink = 'ink') => [
  F(`M${cx - w} ${y + h * 0.3}q0 ${-h * 0.3} ${w * 0.35} ${-h * 0.3}h${w * 1.3}q${w * 0.35} 0 ${w * 0.35} ${h * 0.3}v${h * 0.35}q0 ${h * 0.35} ${-w} ${h * 0.35}t${-w} ${-h * 0.35}z`, ink),
  F(`M${cx - w * 0.72} ${y + h * 0.62}h${w * 1.44}q0 ${h * 0.24} ${-w * 0.72} ${h * 0.24}t${-w * 0.72} ${-h * 0.24}z`, lip),
  F(`M${cx - w * 0.62} ${y + h * 0.17}h${w * 1.24}v${h * 0.45}h${-w * 1.24}z`, '#ffffff'),
];

const BEAR = '#2b201d', ROSE = '#ef8f8f', ROSY = '#fb7185', PINK = '#e87782', bearLip = L('M46 49.6v2.6', 1.3, BEAR);
const catLip = L('M9 .5v2', 2), dogLip = L('M20 2v2.4', 2), PAPER = '#26211c';
const torn = (d, by = 1.7) => [F(d, '#000000', { 'fill-opacity': '.14', transform: `translate(${by} ${by})` }), F(d, PAPER)];

const px = (s) => F(s, 'mouth');
const inside = (d) => F(d, '#2b1512'); // one row of lip, dark below it
const pixelArt = {
  closed: 'sad05', teeth: [px('M1 0h3v1H1z'), F('M1 1h3v1H1z', '#ffffff')], open: [px('M1 0h3v1H1z'), inside('M1 1h3v1H1z')],
  wide: [px('M0 0h5v1H0z'), inside('M0 1h5v1H0z')], round: [px('M1 0h2v1H1z'), inside('M1 1h2v1H1z')], pucker: [px('M2 0h1v1H2z'), inside('M2 1h1v1H2z')],
};
// Without a chin to run into, there is room for one more row.
const pixelArtNeutral = { ...pixelArt, wide: [px('M0 0h5v1H0z'), inside('M0 1h5v1H4v1H1V2H0z')], round: [px('M1 0h2v1H1z'), inside('M1 1h2v2H1z')] };
const cells = (...list) => [F(list.map(([c, r]) => `M${(18.65 + 8.335 * c).toFixed(2)} ${(0.08 + 8.34 * r).toFixed(2)}h3.7a1.9 1.9 0 0 1 1.9 1.9v3.7a1.9 1.9 0 0 1-1.9 1.9h-3.7a1.9 1.9 0 0 1-1.9-1.9v-3.7a1.9 1.9 0 0 1 1.9-1.9`).join(''), 'glow')];
// Lorelei and Notionists have 27 and 30 mouths, but they sit in different places and don't match each other. These sets
// keep the ones that do and add the rest around the same centre, in the style's own line.
const lorelei = {
  closed: [F('M84 56q17 5 36 7l30 3q10-1 19 2-1 3-6 4-16 3-32 2-22-2-42-9-5-1-9-6 0-4 4-3', 'mouth')], // happy14 without its loose dot
  teeth: [L('M66 52q62-7 124 0-7 26-62 26-55 0-62-26z', 6, 'mouth'), L('M76 63q52 5 104 0', 4, 'mouth')],
  open: [F('M214 50l-8-4q-38-8-78-6l-13 1a775 775 0 0 1-84 0h-8q-1 3 2 5l7 3 5 1 13 10q26 14 55 18 24 4 48 3 11-1 22-5 13-6 22-16l2-2 3-3h3q6 1 11-2 1-2-1-3z', 'mouth'), F('M70 53q28-2 56-1 28-2 56 1l-9 8q-48 5-90 0z', '#ffffff')],
  wide: [el('path', { d: 'M54 45q74-7 148 0-13 54-74 54-61 0-74-54z', fill: color('mouth'), stroke: color('mouth'), 'stroke-width': '6.5', 'stroke-linejoin': 'round' }), F('M65 53q63-5 126 0l-9 15q-54 4-108 0z', '#ffffff')],
  round: [O(128, 68, 31, 27, 'mouth')], pucker: [O(128, 64, 23.5, 18, 'mouth')],
};
const paper = (d, width) => el('path', { d, fill: color('paper'), stroke: color('ink'), 'stroke-width': `${width}`, 'stroke-linejoin': 'round' });
const notionists = {
  closed: [F('M167 97q11-6 15 5c-12 17-51 20-61 3 15-5 31-1 46-8')],
  teeth: [paper('M83 81q55 8 110 0 16 4 12 23-4 19-18 21-49 6-98 0-14-2-18-21-4-19 12-23z', 15), L('M73 104q65 6 130 0', 9)],
  open: [F('M86 82q58 9 116 0 13 4 4 20-18 30-62 30-44 0-62-30-9-16 4-20z'), F('M97 94q47 7 94 0l-5 11q-42 5-84 0z', '#ffffff')],
  wide: [F('M84 78q60 10 120 0 16 4 11 23-13 43-71 43-58 0-71-43-5-19 11-23z'), F('M95 91q49 8 98 0l-3 15q-46 7-92 0z', '#ffffff')],
  round: [O(144, 110, 48, 28)],
  pucker: [O(144, 107, 41, 19)],
};
/** The same mouth somewhere else: every path here starts with one absolute point. */
const moved = (list, dx, dy) => list.map((e) => ({ ...e, attributes: { ...e.attributes, d: e.attributes.d.replace(/^M([\d.]+) ([\d.]+)/, (_, x, y) => `M${+x + dx} ${+y + dy}`) } }));
// No jaw to keep clear of, so these sit where the style's own mouths do.
const notionistsNeutral = {
  closed: 'variant21', teeth: moved(notionists.teeth, 8, -9), open: moved(notionists.open, 8, -12), wide: moved(notionists.wide, 8, -20),
  round: [O(152, 101, 40, 36)], pucker: [O(152, 97, 27, 23)],
};
/** Initial Face's mouth is its letter, so the letter itself squashes and stretches. */
const letter = (sx, sy) => ({ scale: [sx, sy], about: [10, 7] });

export const MOUTHS = {
  bears: {
    closed: 'flat',
    bite: [bearLip, ...B(46, 52, 5, 5.4, ROSE, BEAR)],
    teeth: [bearLip, ...T(46, 54.9, 7.2, 2.7, BEAR, 1)],
    open: [bearLip, F('M39.4 52.2q6.6 1.1 13.2 0-.7 4.4-6.6 4.5-5.9-.1-6.6-4.5', BEAR), F('M42.8 55.3q3.2-1.1 6.4 0-1.2.9-3.2.9-2 0-3.2-.9', ROSE)],
    wide: [bearLip, F('M37.7 51.7q8.3 1.4 16.6 0 .3 7.7-8.3 7.9-8.6-.2-8.3-7.9', BEAR), F('M41.4 57.4q4.6-2.5 9.2 0-1.7 1.6-4.6 1.6-2.9 0-4.6-1.6', ROSE)],
    round: [bearLip, O(46, 55, 3.7, 3.5, BEAR)],
    pucker: [bearLip, O(46, 54.4, 2.4, 2.6, BEAR)],
  },
  cats: {
    closed: 'cat',
    bite: [catLip, ...B(9, 2.4, 5, 5.4, PINK)],
    teeth: [catLip, ...T(9, 5.2, 7, 2.6, 'ink', 1)],
    open: [catLip, F('M2.2 2.5a6.8 5.6 0 0 0 13.6 0Z'), F('M5.4 5.6a3.6 1.7 0 0 0 7.2 0Z', PINK)],
    wide: [catLip, F('M1.2 2.4a7.8 9 0 0 0 15.6 0Z'), F('M4.6 7a4.4 3.6 0 0 0 8.8 0Z', PINK)],
    round: [catLip, O(9, 6.4, 4, 4.1)],
    pucker: [catLip, O(9, 5.2, 2.5, 2.9)],
  },
  clay: { closed: 'line', teeth: 'grin', open: 'openSmall', wide: 'open', round: 'o', pucker: [O(13, 6, 2.6, 2.7)] },
  critters: { closed: 'line', teeth: 'teeth', open: [F('M6 4a8 8 0 0 0 16 0z')], wide: 'grin', round: 'open', pucker: 'ooh' },
  cutouts: {
    closed: torn('m5.5 7.4 20-1.8.6 2.6-20.2 1.9z'), teeth: 'grin', open: torn('m7 6 17-1.6 1.5 4-3.5 3.6-11.5.9-3.8-2.9z'), wide: torn('m5 3.5 21-2 1.4 5.5-4.6 6.5-12.6 1-4.4-4z'),
    round: 'gasp', pucker: torn('m20.6 8-1.3 3-2.2 1.3-2.4-2.1-1-1.5 1.3-3.3 1.8-.8 2.4 1z', 1.2),
  },
  dogs: { closed: 'line', teeth: [dogLip, ...T(20, 6.9, 7, 2.2)], open: [dogLip, F('M13.5 4.6a6.5 5 0 0 0 13 0Z')], wide: 'pant', round: [dogLip, O(20, 8.2, 3.8, 4.4)], pucker: [dogLip, O(20, 6.6, 2.2, 2.4)] },
  'initial-face': { simple: true, closed: letter(1, 0.5), open: [letter(1, 0.75), letter(1, 1), letter(1.05, 1.3)] },
  jonna: {
    closed: 'flat',
    bite: B(22, 9, 7.4, 8, PINK),
    teeth: T(22, 13, 12, 4.4, 'ink', 1),
    open: [F('M11.2 9.4q10.8 2 21.6 0 .2 7.8-10.8 8-11-.2-10.8-8'), F('M16 15.2q6-2.6 12 0-2.2 2.2-6 2.2-3.8 0-6-2.2', PINK)],
    wide: [F('M10.6 8.2q11.4 2.6 22.8 0 .4 14.8-11.4 15-11.8-.2-11.4-15'), F('M15 19.4q7-4.4 14 0-2.2 3.8-7 3.8-4.8 0-7-3.8', PINK)],
    round: [O(22, 14.2, 6.4, 6.4)],
    pucker: [O(22, 13.2, 4.7, 4.2)],
  },
  'jonna-kids': {
    closed: 'flat',
    bite: B(22, 9, 7.4, 8, PINK),
    teeth: T(22, 13, 12, 4.4, 'ink', 1),
    open: [F('M11.2 9.4q10.8 2 21.6 0 .2 7.8-10.8 8-11-.2-10.8-8'), F('M16 15.2q6-2.6 12 0-2.2 2.2-6 2.2-3.8 0-6-2.2', PINK)],
    wide: [F('M10.6 8.2q11.4 2.6 22.8 0 .4 12.2-11.4 12.4-11.8-.2-11.4-12.4'), F('M15.2 17.3q6.8-4 13.6 0-2.2 3.1-6.8 3.1-4.6 0-6.8-3.1', PINK)],
    round: [O(22, 13.6, 6.2, 5.3)],
    pucker: [O(22, 13, 4.7, 3.9)],
  },
  'line-face': {
    closed: 'line', teeth: [L('M11.5 5h21a3 3 0 0 1 3 3v2.8a3 3 0 0 1-3 3h-21a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Z', 4.6)], open: [ring(22, 9.4, 9.5, 4.4, 4.6)], wide: [ring(22, 11, 11, 8, 4.6)],
    round: [ring(22, 10.4, 7, 7.6, 4.6)], pucker: [ring(22, 9.4, 4, 4.4, 4.6)],
  },
  lorelei, 'lorelei-neutral': lorelei,
  marbles: { closed: 'line', teeth: T(18, 7, 9, 3), open: [F('M11.5 4.4h13a6.5 5.6 0 0 1-13 0Z')], wide: [F('M8.5 2.6h19a9.5 10 0 0 1-19 0Z')], round: 'open', pucker: [O(18, 7, 2.9, 3.5)] },
  moods: { closed: 'line', teeth: 'teeth', open: [F('M10.8 3.6a7.2 6.4 0 0 0 14.4 0z')], wide: 'smileOpen', round: 'open', pucker: [O(18, 6.5, 3.6, 3.9)] },
  notionists, 'notionists-neutral': notionistsNeutral,
  'open-peeps': {
    base: 'smile', // eyes and mouth are one drawing: its first outline is the mouth, the rest stays
    closed: 'smile',
    bite: B(131, 186, 25, 27, ROSY),
    teeth: T(131, 202, 46, 16, 'ink', 1),
    open: [F('M88 186q43 10 86 0 0 30-43 31-43-1-43-31'), F('M108 209q23-9 46 0-9 8-23 8.5-14-.5-23-8.5', ROSY)],
    wide: [F('M87 180q44 12 88 0 1 57-44 58-45-1-44-58'), F('M107 225q24-17 48 0-9 12-24 13-15-1-24-13', ROSY)],
    round: [O(131, 206, 23, 24)],
    pucker: [O(131, 202, 17, 16)],
  },
  'pixel-art': pixelArt, 'pixel-art-neutral': pixelArtNeutral,
  pixelbot: {
    closed: 'flat', teeth: [F([0, 1, 2, 3, 4].map((i) => `M${(12.6 + 8.34 * i).toFixed(2)} 8.42h1.4a1.7 1.7 0 0 1 1.7 1.7v4.1a1.7 1.7 0 0 1-1.7 1.7h-1.4a1.7 1.7 0 0 1-1.7-1.7v-4.1a1.7 1.7 0 0 1 1.7-1.7`).join(''), 'glow')], open: cells([0, 0], [1, 0], [2, 0], [3, 0], [1, 1], [2, 1]),
    wide: cells([0, 0], [1, 0], [2, 0], [3, 0], [0, 1], [1, 1], [2, 1], [3, 1]), round: 'open', pucker: 'tiny',
  },
  'shape-face': {
    closed: 'flat',
    teeth: T(14, 10, 9.6, 3.2, 'ink', 1),
    open: [F('M6.4 7.6h15.2a7.6 5.2 0 0 1-15.2 0Z')],
    wide: [F('M5.4 6.6h17.2a8.6 10.4 0 0 1-17.2 0Z')],
    round: [O(14, 11.2, 4.8, 4.4)],
    pucker: [O(14, 10, 2.8, 2.6)],
  },
  sprouts: { closed: 'line', teeth: T(10, 5.2, 6.6, 2.4), open: [F('M4.6 3.2a5.4 5.2 0 0 0 10.8 0z')], wide: 'grin', round: 'open', pucker: 'ooh' },
  thumbs: {
    closed: 'variant03', teeth: T(15.5, 7.6, 9, 3, 'mouth'), open: [F('M15.3 12.4C5.8 12.4 3 3.9 3.8 3s4.7 1.5 11.5 1.5S26 2 26.8 3s-2 9.4-11.5 9.4', 'mouth')],
    wide: 'variant02', round: [O(15.5, 8.2, 4.4, 5.2, 'mouth')], pucker: [O(15.5, 7.8, 3.1, 3.3, 'mouth')],
  },
  'voxel-art': {
    closed: 'flat', teeth: 'grin',
    open: [F('M17.5 0h25v5H40v2.5H20V5h-2.5z', '#26190f'), F('M22.5 2.5h15V5h-15z', '#ffffff')],
    wide: [F('M20-2.5h20V0h2.5v7.5H40V10H20V7.5h-2.5V0H20z', '#26190f'), F('M22.5 0h15v2.5h-15z', '#ffffff'), F('M25 5h10v2.5H25z', '#ff8db1')],
    round: [F('M25 0h10v2.5h2.5v5H35V10H25V7.5h-2.5v-5H25z', '#26190f')],
    pucker: [F('M25 0h10v7.5H25z', '#26190f')],
  },
  'voxel-bot': {
    closed: 'line', teeth: 'grill', open: [F('M22.5 2.5h15V5H35v2.5H25V5h-2.5z', 'glow')], wide: [F('M20 0h20v2.5h-2.5v5h-15v-5H20z', 'glow')],
    round: [F('M25 0h10v10H25zM27.5 2.5v5h5v-5z', 'glow', { 'fill-rule': 'evenodd' })], pucker: [F('M27.5 2.5h5v5h-5z', 'glow')],
  },
};
/** The shapes a set of drawings has: `shapes-7` where there is a `bite`, or `shapes-6`. */
export const shapesOf = (spec) => ['closed', ...(spec.bite ? ['bite'] : []), 'teeth', 'open', 'wide', 'round', 'pucker'];

/** The Disc, in SVG: same ink, same 5-unit line as its smile. */
const dd = (d) => `<path d="${d}" fill="#2B2118"/>`, de = (rx, ry) => `<ellipse cx="58" cy="89" rx="${rx}" ry="${ry}" fill="#2B2118"/>`;
export const DISC = {
  closed: '<path d="M45 89H71" fill="none" stroke="#2B2118" stroke-width="5" stroke-linecap="round"/>',
  teeth: '<rect x="43" y="83" width="30" height="12" rx="6" fill="#2B2118"/><rect x="48" y="86" width="20" height="4.5" fill="#FFFFFF"/>',
  open: dd('M46 84H70A12 10 0 0 1 46 84Z'), wide: dd('M41 81H75A17 19 0 0 1 41 81Z'), round: de(8, 10), pucker: de(4.6, 5.4),
};

/** The same elements as SVG text, for drawings that are not DiceBear's. Every colour in them is written out. */
const text = (list) => list.map(({ name, attributes }) => `<${name} ${Object.entries(attributes).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('');
/** Toon Adventurer, in the sprite's 256-unit frame and its own colours: skin, browns, pink and white. The nose stays clear. */
const SKIN = '#ffd7b1', BROWN = '#be7857', INSIDE = '#74372a', TONGUE = '#d8685f';
export const TOON = {
  cover: `<path d="M116.5 143.200H146.500V152Q143 158.6 131 158.800Q119.5 158.6 116.5 152Z" fill="${SKIN}"/>`,
  lids: `<ellipse cx="115.5" cy="129.5" rx="8.6" ry="9.6" fill="${SKIN}"/><path d="M139.3 129C139.3 125.5 141 123 143.2 123.300L146 125L155.8 128.200C156 134.5 152 139 147.5 139C143 139 139.3 135 139.3 129Z" fill="${SKIN}"/><path d="M108.5 131q7 4.5 14 0M141 131q6.5 4.5 13 0" fill="none" stroke="${BROWN}" stroke-width="2.6" stroke-linecap="round"/>`,
  mouths: {
    closed: `<path d="M121.5 149.500Q131 152.5 140.5 149.5" fill="none" stroke="${BROWN}" stroke-width="2.8" stroke-linecap="round"/>`,
    bite: text(B(131, 145, 8.6, 9.8, TONGUE, INSIDE)),
    teeth: text(T(131, 150, 16, 5, INSIDE, 1)),
    open: text([F('M115 145.4q16 2.4 32 0 0 10-16 10.2-16-.2-16-10.2', INSIDE), F('M122 152.8q9-3.4 18 0-3.4 2.8-9 2.8-5.6 0-9-2.8', TONGUE)]),
    wide: text([F('M113.5 143.6q17.5 3 35 0 .4 15.8-17.5 16-17.9-.2-17.5-16', INSIDE), F('M116.4 145.4q14.6 2 29.2 0l-.9 4q-13.7 1.6-27.4 0z', '#ffffff'), F('M121.5 156.6q9.5-5 19 0-3.4 2.8-9.5 2.8-6.1 0-9.5-2.8', TONGUE)]),
    round: text([O(131, 151.2, 7.6, 7, INSIDE)]),
    pucker: text([O(131, 150, 6, 4.8, INSIDE)]),
  },
};
