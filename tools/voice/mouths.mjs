// The speech mouths for every DiceBear-based sample style: six shapes, or open and closed where `simple` is set. A string is one of the style's own mouths; anything else is
// drawn here, in the style's own coordinates, ink and line weight, to fill a gap. The drawings are CC0 1.0, like the art.
//
//   closed  p b m, silence     teeth  s f t     open  e i n     wide  a     round  o r     pucker  oo w

const color = (c) => (/^(#|none)/.test(c) ? c : { type: 'color', name: c });
const el = (name, attributes) => ({ name, type: 'element', attributes });
/** A filled shape. */
const F = (d, fill = 'ink', extra = {}) => el('path', { d, fill: color(fill), ...extra });
/** A stroked line. */
const L = (d, width, ink = 'ink') => el('path', { d, fill: 'none', stroke: color(ink), 'stroke-width': String(width), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
const O = (cx, cy, rx, ry, fill = 'ink') => el('ellipse', { cx: `${cx}`, cy: `${cy}`, rx: `${rx}`, ry: `${ry}`, fill: color(fill) });
const ring = (cx, cy, rx, ry, width, ink = 'ink') => el('ellipse', { cx: `${cx}`, cy: `${cy}`, rx: `${rx}`, ry: `${ry}`, fill: 'none', stroke: color(ink), 'stroke-width': `${width}` });
/** A pill with a strip of teeth: centre, half-width, half-height. */
const T = (cx, cy, w, h, ink = 'ink') => [
  F(`M${cx - w + h} ${cy - h}h${2 * (w - h)}a${h} ${h} 0 0 1 0 ${2 * h}h${-2 * (w - h)}a${h} ${h} 0 0 1 0 ${-2 * h}`, ink),
  F(`M${cx - w + h} ${cy - h * 0.55}h${2 * (w - h)}v${h * 0.75}h${-2 * (w - h)}z`, '#ffffff'),
];

const BEAR = '#2b201d', bearLip = L('M46 49.6v2.6', 1.3, BEAR);
const catLip = L('M9 .5v2', 2), dogLip = L('M20 2v2.4', 2), PAPER = '#26211c';
const torn = (d, by = 1.7) => [F(d, '#000000', { 'fill-opacity': '.14', transform: `translate(${by} ${by})` }), F(d, PAPER)];

const px = (s) => F(s, 'mouth');
const inside = (d) => F(d, '#2b1512'); // one row of lip, dark below it
const pixelArt = {
  closed: 'sad05', teeth: [px('M1 0h3v1H1z'), F('M1 1h3v1H1z', '#ffffff')], open: [px('M1 0h3v1H1z'), inside('M1 1h3v1H1z')],
  wide: [px('M0 0h5v1H0z'), inside('M0 1h5v1H0z')], round: [px('M1 0h2v1H1z'), inside('M1 1h2v1H1z')], pucker: [px('M2 0h1v1H2z')],
};
// Without a chin to run into, there is room for one more row.
const pixelArtNeutral = { ...pixelArt, wide: [px('M0 0h5v1H0z'), inside('M0 1h5v1H4v1H1V2H0z')], round: [px('M1 0h2v1H1z'), inside('M1 1h2v2H1z')] };
const cells = (...list) => [F(list.map(([c, r]) => `M${(18.65 + 8.335 * c).toFixed(2)} ${(0.08 + 8.34 * r).toFixed(2)}h3.7a1.9 1.9 0 0 1 1.9 1.9v3.7a1.9 1.9 0 0 1-1.9 1.9h-3.7a1.9 1.9 0 0 1-1.9-1.9v-3.7a1.9 1.9 0 0 1 1.9-1.9`).join(''), 'glow')];
const jonna = (teeth) => ({
  closed: 'flat', teeth, open: [F('M15 10q7 1.6 14 0 .2 7-7 7.2-7.2-.2-7-7.2')], wide: 'open', round: [O(22, 13.4, 5.2, 6.2)], pucker: [O(22, 12.8, 3.2, 3.8)],
});
// Lorelei and Notionists have 27 and 30 mouths, but they sit in different places and don't match each other. These sets
// keep the ones that do and add the rest around the same centre, in the style's own line.
const lorelei = {
  closed: [F('M84 56q17 5 36 7l30 3q10-1 19 2-1 3-6 4-16 3-32 2-22-2-42-9-5-1-9-6 0-4 4-3', 'mouth')], // happy14 without its loose dot
  teeth: [L('M66 52q62-7 124 0-7 26-62 26-55 0-62-26z', 6, 'mouth'), L('M76 63q52 5 104 0', 4, 'mouth')], open: 'happy06',
  wide: [L('M54 45q74-7 148 0-13 54-74 54-61 0-74-54z', 6.5, 'mouth')], round: [ring(128, 68, 22, 27, 6.5, 'mouth')], pucker: [ring(128, 64, 11, 13, 6, 'mouth')],
};
const paper = (d, width) => el('path', { d, fill: color('paper'), stroke: color('ink'), 'stroke-width': `${width}`, 'stroke-linejoin': 'round' });
const oval = (x, y, rx, ry, width) => paper(`M${x - rx} ${y}a${rx} ${ry} 0 1 1 ${2 * rx} 0a${rx} ${ry} 0 1 1 ${-2 * rx} 0z`, width);
const notionists = {
  closed: 'variant21', teeth: [paper('M100 72q52 8 104 0 16 3 12 25-4 22-18 23-46 6-92 0-14-1-18-23-4-22 12-25z', 15), L('M94 97q58 5 116 0', 9)],
  open: [paper('M108 74q44 8 88 0 9 4 3 16-15 28-47 28-32 0-47-28-6-12 3-16z', 15)], wide: 'variant25', round: [oval(152, 103, 31, 34, 15)], pucker: [oval(152, 97, 20, 21, 15)],
};
/** Initial Face's mouth is its letter, so the letter itself squashes and stretches. */
const letter = (sx, sy) => ({ scale: [sx, sy], about: [10, 7] });

export const MOUTHS = {
  bears: {
    closed: 'flat', teeth: [bearLip, ...T(46, 54.6, 5.4, 2.1, BEAR)], open: [bearLip, F('M41.8 52.4q4.2.8 8.4 0-.5 4.4-4.2 4.5-3.7-.1-4.2-4.5', BEAR)],
    wide: 'laugh', round: [bearLip, O(46, 55.7, 3, 3.6, BEAR)], pucker: [bearLip, O(46, 54.4, 1.8, 2, BEAR)],
  },
  cats: { closed: 'cat', teeth: [catLip, ...T(9, 4.6, 5.2, 1.9)], open: [catLip, F('M5 2.6a4 4 0 0 0 8 0Z')], wide: 'open', round: [catLip, O(9, 5.3, 3, 3.6)], pucker: [catLip, O(9, 4.2, 1.8, 2.1)] },
  clay: { closed: 'line', teeth: 'grin', open: 'openSmall', wide: 'open', round: 'o', pucker: 'dot' },
  critters: { closed: 'line', teeth: 'teeth', open: [F('M6 4a8 8 0 0 0 16 0z')], wide: 'grin', round: 'open', pucker: 'ooh' },
  cutouts: {
    closed: torn('m5.5 7.4 20-1.8.6 2.6-20.2 1.9z'), teeth: 'grin', open: torn('m7 6 17-1.6 1.5 4-3.5 3.6-11.5.9-3.8-2.9z'), wide: torn('m5 3.5 21-2 1.4 5.5-4.6 6.5-12.6 1-4.4-4z'),
    round: 'gasp', pucker: torn('m20.6 8-1.3 3-2.2 1.3-2.4-2.1-1-1.5 1.3-3.3 1.8-.8 2.4 1z', 1.2),
  },
  dogs: { closed: 'line', teeth: [dogLip, ...T(20, 6.9, 7, 2.2)], open: [dogLip, F('M13.5 4.6a6.5 5 0 0 0 13 0Z')], wide: 'pant', round: [dogLip, O(20, 8.2, 3.8, 4.4)], pucker: [dogLip, O(20, 6.6, 2.2, 2.4)] },
  'initial-face': { simple: true, closed: letter(1, 0.5), open: [letter(1, 0.75), letter(1, 1), letter(1.05, 1.3)] },
  jonna: jonna(T(22, 12.4, 10, 3.9)),
  'jonna-kids': jonna(T(22, 12.4, 10, 3.9)),
  'line-face': {
    closed: 'line', teeth: [L('M11.5 5h21a3 3 0 0 1 3 3v2.8a3 3 0 0 1-3 3h-21a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Z', 4.6)], open: [ring(22, 9.4, 9.5, 4.4, 4.6)], wide: [ring(22, 11, 11, 8, 4.6)],
    round: [ring(22, 10.4, 7, 7.6, 4.6)], pucker: [ring(22, 9.4, 4, 4.4, 4.6)],
  },
  lorelei, 'lorelei-neutral': lorelei,
  marbles: { closed: 'line', teeth: T(18, 7, 9, 3), open: [F('M11.5 4.4h13a6.5 5.6 0 0 1-13 0Z')], wide: [F('M8.5 2.6h19a9.5 10 0 0 1-19 0Z')], round: 'open', pucker: [O(18, 7, 2.9, 3.5)] },
  moods: { closed: 'line', teeth: 'teeth', open: [F('M10.8 3.6a7.2 6.4 0 0 0 14.4 0z')], wide: 'smileOpen', round: 'open', pucker: [O(18, 6.5, 3.6, 3.9)] },
  notionists, 'notionists-neutral': notionists,
  'open-peeps': {
    base: 'smile', // eyes and mouth are one drawing: its first outline is the mouth, the rest stays
    closed: 'smile', teeth: T(131, 203, 38, 13), open: [F('M104 191q27 7 54 0-2 25-27 26-25-1-27-26')],
    wide: [F('M98 187q33 9 66 0-1 41-33 42-32-1-33-42'), F('M112 218q19-12 38 0-7 10-19 11-12-1-19-11', '#fb7185')], round: [O(131, 206, 17, 21)], pucker: [O(131, 203, 10, 12)],
  },
  'pixel-art': pixelArt, 'pixel-art-neutral': pixelArtNeutral,
  pixelbot: {
    closed: 'flat', teeth: [F([0, 1, 2, 3, 4].map((i) => `M${(12.6 + 8.34 * i).toFixed(2)} 8.42h1.4a1.7 1.7 0 0 1 1.7 1.7v4.1a1.7 1.7 0 0 1-1.7 1.7h-1.4a1.7 1.7 0 0 1-1.7-1.7v-4.1a1.7 1.7 0 0 1 1.7-1.7`).join(''), 'glow')], open: cells([0, 0], [1, 0], [2, 0], [3, 0], [1, 1], [2, 1]),
    wide: cells([0, 0], [1, 0], [2, 0], [3, 0], [0, 1], [1, 1], [2, 1], [3, 1]), round: 'open', pucker: 'tiny',
  },
  'shape-face': { closed: 'flat', teeth: T(14, 10, 7.2, 2.7), open: [F('M8.8 7.8h10.4a5.2 4.8 0 0 1-10.4 0Z')], wide: 'laugh', round: [O(14, 10.8, 3.7, 4.6)], pucker: [O(14, 10, 2.1, 2.5)] },
  sprouts: { closed: 'line', teeth: T(10, 5.2, 6.6, 2.4), open: [F('M4.6 3.2a5.4 5.2 0 0 0 10.8 0z')], wide: 'grin', round: 'open', pucker: 'ooh' },
  thumbs: {
    closed: 'variant03', teeth: T(15.5, 7.6, 9, 3, 'mouth'), open: [F('M15.3 12.4C5.8 12.4 3 3.9 3.8 3s4.7 1.5 11.5 1.5S26 2 26.8 3s-2 9.4-11.5 9.4', 'mouth')],
    wide: 'variant02', round: [O(15.5, 8.2, 4.4, 5.2, 'mouth')], pucker: [O(15.5, 7.8, 2.5, 2.9, 'mouth')],
  },
  'voxel-art': {
    closed: 'flat', teeth: 'grin', open: [F('M22.5 2.5h15V5H35v2.5H25V5h-2.5z', '#26190f')], wide: 'laugh',
    round: [F('M25 0h10v10H25z', '#26190f')], pucker: [F('M27.5 2.5h5v5h-5z', '#26190f')],
  },
  'voxel-bot': {
    closed: 'line', teeth: 'grill', open: [F('M22.5 2.5h15V5H35v2.5H25V5h-2.5z', 'glow')], wide: [F('M20 0h20v2.5h-2.5v5h-15v-5H20z', 'glow')],
    round: [F('M25 0h10v10H25zM27.5 2.5v5h5v-5z', 'glow', { 'fill-rule': 'evenodd' })], pucker: [F('M27.5 2.5h5v5h-5z', 'glow')],
  },
};
export const SHAPES = ['closed', 'teeth', 'open', 'wide', 'round', 'pucker'];

/** The Disc, in SVG: same ink, same 5-unit line as its smile. */
const dd = (d) => `<path d="${d}" fill="#2B2118"/>`, de = (rx, ry) => `<ellipse cx="58" cy="89" rx="${rx}" ry="${ry}" fill="#2B2118"/>`;
export const DISC = {
  closed: '<path d="M45 89H71" fill="none" stroke="#2B2118" stroke-width="5" stroke-linecap="round"/>',
  teeth: '<rect x="43" y="83" width="30" height="12" rx="6" fill="#2B2118"/><rect x="48" y="86" width="20" height="4.5" fill="#FFFFFF"/>',
  open: dd('M46 84H70A12 10 0 0 1 46 84Z'), wide: dd('M41 81H75A17 19 0 0 1 41 81Z'), round: de(8, 10), pucker: de(4.6, 5.4),
};

/** Toon Adventurer, in the sprite's 256-unit frame and its own colours: skin, brown and white. The nose stays clear. */
const SKIN = '#ffd7b1', BROWN = '#be7857', tm = (d) => `<path d="${d}" fill="${BROWN}"/>`, te = (cy, rx, ry) => `<ellipse cx="131" cy="${cy}" rx="${rx}" ry="${ry}" fill="${BROWN}"/>`;
export const TOON = {
  cover: `<path d="M116.5 143.200H146.500V152Q143 158.6 131 158.800Q119.5 158.6 116.5 152Z" fill="${SKIN}"/>`,
  lids: `<ellipse cx="115.5" cy="129.5" rx="8.6" ry="9.6" fill="${SKIN}"/><path d="M139.3 129C139.3 125.5 141 123 143.2 123.300L146 125L155.8 128.200C156 134.5 152 139 147.5 139C143 139 139.3 135 139.3 129Z" fill="${SKIN}"/><path d="M108.5 131q7 4.5 14 0M141 131q6.5 4.5 13 0" fill="none" stroke="${BROWN}" stroke-width="2.6" stroke-linecap="round"/>`,
  mouths: {
    closed: `<path d="M121.5 149.500Q131 152.5 140.5 149.5" fill="none" stroke="${BROWN}" stroke-width="2.8" stroke-linecap="round"/>`,
    teeth: `<rect x="119.5" y="145.2" width="23" height="8" rx="4" fill="${BROWN}"/><rect x="122.5" y="146.6" width="17" height="3.8" fill="#ffffff"/>`,
    open: tm('M121 146H141Q139.5 154 131 154Q122.5 154 121 146Z'),
    wide: `${tm('M118 144.500H144Q143 157.5 131 157.500Q119 157.5 118 144.500Z')}<path d="M119 145.500H143L142 149H120Z" fill="#ffffff"/>`,
    round: te(150.6, 5.4, 6.4), pucker: te(149.6, 3.1, 3.6),
  },
};
