// Cuts every face file in demo/voice/faces/ into parts that can move on their own: the eyes, brows, nose, mouth and so on.
//   node tools/voice/split-faces.mjs --playwright <playwright-core folder> [--browser <executable>] [--check yes]
// It adds `turn` to each face file and leaves the rest as it was, so a player that knows nothing about it draws what it
// always drew. `turn.parts` are small drawings, each cropped to its own box; `turn.looks` lists, for every picture the
// face can show, which parts make it up, back to front. Then it puts every picture back together and compares it with the
// original: a face that comes out different is an error. --check compares without writing.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flatten, splitPath, together } from './flatten.mjs';
import { aim, place } from '../../voice/turn.js';

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const dir = join(dirname(fileURLToPath(import.meta.url)), '../../demo/voice/faces');
const { chromium } = createRequire(import.meta.url)(resolve(args.playwright));

/* ---------- what each shape is ---------- */

const NAMED = { eyes: 'eye', eyebrows: 'brow', brows: 'brow', nose: 'nose', glasses: 'glasses', mouth: 'mouth', muzzle: 'muzzle', cheeks: 'cheek', details: 'cheek', beard: 'muzzle', blaze: 'brow' };
const BUDDIES = new Set(['gritty-sphinx', 'heavy-kakapo', 'trench-trawler']);
/** Styles whose drawing does not name every part. Anything not listed here, and not named above, stays where it is. */
const OWN = {
  cats: (s, i, all) => (s.parts.at(-1) !== 'head' ? null : s.name === 'ellipse' ? 'muzzle' : i <= all.findLastIndex((x) => x.parts.includes('mouth')) ? null : s.attrs.fill === 'none' ? 'muzzle' : 'nose'),
  dogs: (s, i, all) => (s.parts.at(-1) === 'muzzle' && i > all.findLastIndex((x) => x.parts.includes('mouth')) ? 'nose' : null),
  'minimal-l0': (s, i) => (i === 0 ? 'back' : s.name === 'circle' ? 'eye' : +(s.attrs.d?.match(/^M[\d.]+[ ,]([\d.]+)/)?.[1] ?? s.attrs.y ?? s.attrs.cy ?? 99) < 58 ? 'brow' : 'mouth'),
  'voxel-art': (s) => (s.attrs.d?.startsWith('M36.5 54H49') ? 'lash' : null), // the line that shows when its eyes are shut, painted under them
  'toon-adventurer': (s) => (s.name === 'image' || s.attrs.fill === '#ffd7b1' ? 'back' : s.lid ? 'lid' : 'mouth'), // skin painted over the mouth below stays put
};
function kindOf(style, s, i, all) {
  const own = OWN[style]?.(s, i, all);
  if (own) return own;
  if (BUDDIES.has(style)) return s.attrs['data-eye'] ? 'eye' : s.attrs['data-mouth'] || i > all.findLastIndex((x) => x.attrs['data-eye']) ? 'mouth' : 'back';
  return NAMED[s.parts.at(-1)] ?? 'back';
}

/** Open Peeps draws a whole expression as one path: cut it into its outlines and tell them apart by where they are. */
function peeps(shapes) {
  return shapes.flatMap((s) => {
    if (s.parts.at(-1) !== 'expression') return [s];
    if (s.name !== 'path') return [{ ...s, kind: 'mouth' }];
    const cuts = splitPath(s.attrs.d);
    return cuts.map(({ d, box: [x, y, w, h] }) => {
      const cx = x + w / 2, cy = y + h / 2, kind = cy < 60 ? 'brow' : cy > 172 ? 'mouth' : cx > 92 && cx < 165 && cy > 100 ? 'nose' : 'eye';
      return { ...s, svg: s.svg.replace(s.attrs.d, d), inner: s.inner.replace(s.attrs.d, d), kind, group: `${kind}${kind === 'mouth' || kind === 'nose' ? '' : cx < 110 ? 'l' : 'r'}` };
    });
  });
}

/**
 * The sprite is a painting, so nothing in it can move. Its colours are flat: paint over the brow, the pupils and the nose
 * in the colour around them, and draw them again on top, as the talking mouth already does. The whites stay painted.
 */
function repaint(shapes, picture) {
  const skin = '#ffd7b1', brown = '#be7857', white = '#fdfcfe', tan = '#e2b27b', draw = (kind, inner, more = {}) => ({ svg: inner, wraps: [], inner, name: 'path', attrs: {}, parts: [], lid: false, kind, group: `${kind}${more.side ?? ''}`, ...more });
  const oval = (x, y, rx, ry, fill, clip = '') => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"${clip}/>`, hair = (d) => `<clipPath id="hair"><path d="${d}"/></clipPath>`;
  const [image, ...rest] = shapes;
  if (picture === 'listening') return [image,
    draw('back', `<path d="M97.6 116.200L116.300 106.500L118.500 112L100.200 121.500Z" fill="${skin}"/>${oval(130.5, 136.5, 8, 5.8, skin)}${oval(114.4, 132, 5.2, 7.4, white)}${oval(131.8, 151.3, 7.6, 7.6, skin)}<path d="M139.900 122.500L150.400 126.200V131Q149 136.600 145 136.700Q140.500 136 139.900 130Z" fill="${white}"/>`),
    draw('brow', `<path d="M99 116.700L115.900 108L117.200 111.700L100.500 120.400Z" fill="${brown}"/>`), draw('nose', oval(130.5, 136.5, 6.5, 4.5, tan)),
    draw('pupil', oval(114.4, 132, 4.6, 7, brown), { side: 'l', room: [3.6, 0.8, 0.6, 0.6] }), draw('pupil', `${hair('M130 118.500L170 132.500V150H130Z')}${oval(145.1, 129.5, 5, 6.7, brown, ' clip-path="url(#hair)"')}`, { side: 'r', room: [0.6, 3.4, 0, 0.5] }),
    draw('mouth', oval(131.8, 151.3, 6.4, 6.4, brown))];
  const own = [draw('back', `<path d="M100.800 113.500L121.200 111.500V118L100.800 120.300Z" fill="${skin}"/>${oval(130.7, 136, 8, 6, skin)}${oval(115.5, 129.4, 5.1, 7.9, white)}<path d="M141.900 122.600L151 126.700V131Q149.500 137.300 146 137.400Q142.300 136.500 141.700 130.500Z" fill="${white}"/>${picture === 'idle' ? `<path d="M116.500 143H145.500V152Q142 158.600 131 158.800Q119.500 158.600 116.500 152Z" fill="${skin}"/>` : ''}`),
    draw('brow', `<path d="M102 114.700L120 112.800V116.900L102 119.100Z" fill="${brown}"/>`), draw('nose', oval(130.7, 136, 6.6, 4.8, tan)),
    draw('pupil', oval(115.5, 129.4, 4.5, 7.5, brown), { side: 'l', room: [3.8, 0.7, 0.5, 0.5] }), draw('pupil', `${hair('M130 116.700L170 134.200V150H130Z')}${oval(146.2, 129.8, 4.4, 7.2, brown, ' clip-path="url(#hair)"')}`, { side: 'r', room: [0.6, 3.6, 0, 0.5] })];
  if (picture === 'idle') own.push(draw('mouth', `<path d="M134 144.400H143Q144.400 145.800 143 148.500Q139 156.900 131 156.900Q123 156.900 120.500 151L134 150Z" fill="${brown}"/><path d="M120 144.200H135V151H120L118 148.500V146Z" fill="${white}"/>`));
  return [image, ...own.slice(0, 1), ...own.slice(1), ...rest];
}

/** One face prints its features twice, the first time in a blend mode that cannot leave its own picture. One solid colour is the same. */
const oneInk = (shapes) => shapes.filter((s) => !s.svg.includes('mix-blend-mode')).map((s) => (s.svg.includes('opacity=".5"') ? { ...s, wraps: s.wraps.map((w) => w.replace(' opacity=".5"', '')), inner: s.inner.replaceAll('#000000', '#005476') } : s));

const LIGHT = (c) => { const m = /^#(..)(..)(..)$/.exec(c ?? ''); return !!m && [1, 2, 3].reduce((t, i) => t + parseInt(m[i], 16), 0) / 765 > 0.85; };

/** The shapes of one picture, gathered into runs that move together. */
function runs(face, svg, picture) {
  const drawing = flatten(svg);
  let { shapes } = drawing;
  if (face.style === 'open-peeps') shapes = peeps(shapes);
  if (face.style === 'toon-adventurer') shapes = repaint(shapes, picture);
  if (face.style === 'initial-face') shapes = oneInk(shapes);
  // Some styles paint the whole head twice, once under the hair. The features underneath are never seen: leave them out.
  const list = shapes.map((s, i) => ({ ...s, kind: s.kind ?? kindOf(face.style, s, i, shapes) })).filter((s, i) => s.kind === 'back' || !shapes.slice(i + 1).some((t) => t.svg === s.svg)), out = [];
  // In an eye, whatever is painted up to the last large light shape is the white; what is on top of it looks around.
  const eyes = list.filter((s) => s.kind === 'eye'), whites = eyes.some((s, i) => LIGHT(s.attrs.fill) && eyes.slice(i + 1).some((t) => !LIGHT(t.attrs.fill) && t.attrs.fill !== 'none'));
  if (whites && !BUDDIES.has(face.style) && face.style !== 'thumbs') {
    const size = (s) => (s.name === 'path' ? splitPath(s.attrs.d).reduce((m, c) => Math.max(m, c.box[2]), 0) : 2 * +(s.attrs.r ?? s.attrs.rx ?? 0)), most = Math.max(...eyes.filter((s) => LIGHT(s.attrs.fill)).map(size));
    // Eyes that are not a pair (Cutouts) can have a white on one side only: a dark shape with no white under it is a whole eye.
    if (eyes.some((s) => LIGHT(s.attrs.fill) && size(s) > 0.6 * most && eyes.some((t) => !LIGHT(t.attrs.fill) && size(t) < size(s) * 0.9))) {
      eyes.forEach((s, i) => { const white = (LIGHT(s.attrs.fill) && size(s) > 0.6 * most) || s.attrs.fill === 'none' || (eyes[i + 1] && LIGHT(eyes[i + 1].attrs.fill) && size(eyes[i + 1]) > 0.6 * most && size(s) >= size(eyes[i + 1]) * 0.95); s.kind = white ? 'white' : 'pupil'; });
    }
  }
  for (const s of list) {
    const last = out.at(-1), group = s.group ?? s.kind;
    if (last && last.group === group && last.lid === s.lid) last.shapes.push(s); else out.push({ kind: s.kind, group, shapes: [s], lid: s.lid, room: s.room });
  }
  for (const r of out) r.svg = together(r.shapes);
  for (const r of out) r.art = `${drawing.needs(r.svg) ? `<defs>${drawing.needs(r.svg)}</defs>` : ''}${r.svg}`;
  return { ...drawing, runs: out };
}

/* ---------- in the browser: where each part is, and whether it all adds up ---------- */

/** The box each drawing covers, in hundredths of the picture. Eyes and brows drawn together come back as two boxes. */
const measure = (page, jobs) => page.evaluate(async (jobs) => {
  const N = 800, c = new OffscreenCanvas(N, N).getContext('2d', { willReadFrequently: true }), out = [];
  for (const { svg, pair } of jobs) {
    const img = new Image(); img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`; await img.decode();
    c.clearRect(0, 0, N, N); c.drawImage(img, 0, 0, N, N);
    const { data } = c.getImageData(0, 0, N, N), cols = new Uint8Array(N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (data[(y * N + x) * 4 + 3] > 2) cols[x] = 1;
    const from = cols.indexOf(1), to = cols.lastIndexOf(1);
    if (from < 0) { out.push([]); continue; }
    let gap = null;
    if (pair) for (let x = from; x <= to;) { if (cols[x]) { x++; continue; } let e = x; while (!cols[e]) e++; if (e - x > (gap?.[1] ?? 0)) gap = [x, e - x]; x = e; }
    if (gap && gap[1] < N * 0.006) gap = null;
    const box = (a, b) => { let top = N, end = -1; for (let y = 0; y < N; y++) for (let x = a; x <= b; x++) if (data[(y * N + x) * 4 + 3] > 2) { top = Math.min(top, y); end = y; break; } return [Math.max(0, a - 2), Math.max(0, top - 2), Math.min(N, b + 3), Math.min(N, end + 3)].map((v) => (v / N) * 100); };
    out.push((gap ? [box(from, gap[0] - 1), box(gap[0] + gap[1], to)] : [box(from, to)]).map(([l, t, r, b]) => [l, t, r - l, b - t].map((v) => +v.toFixed(3))));
  }
  return out;
}, jobs);

/** The biggest difference between a picture and its parts put back together: the share of points that are clearly off. */
const compare = (page, jobs) => page.evaluate(async (jobs) => {
  const N = 400, load = async (svg) => { const i = new Image(); i.src = `data:image/svg+xml,${encodeURIComponent(svg)}`; await i.decode(); return i; }, out = [];
  for (const { whole, parts } of jobs) {
    const pixels = async (draw) => { const c = new OffscreenCanvas(N, N).getContext('2d', { willReadFrequently: true }); c.fillStyle = '#8a8f98'; c.fillRect(0, 0, N, N); await draw(c); return c.getImageData(0, 0, N, N).data; };
    const a = await pixels(async (c) => c.drawImage(await load(whole), 0, 0, N, N));
    const b = await pixels(async (c) => { for (const { svg, box: [x, y, w, h] } of parts) c.drawImage(await load(svg), (x / 100) * N, (y / 100) * N, (w / 100) * N, (h / 100) * N); });
    let off = 0;
    for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 40) off++;
    out.push(off / (N * N));
  }
  return out;
}, jobs);

/** How much of a pupil is outside the whites of its eye, as a share of it, for each way of placing them. The first is at rest. */
const outside = (page, job) => page.evaluate(async ({ pupil, whites, poses }) => {
  const U = 10, N = 100 * U, solid = async ({ svg, box: [x, y, w, h] }) => {
    const c = new OffscreenCanvas(N, N).getContext('2d', { willReadFrequently: true }), i = new Image(); i.src = `data:image/svg+xml,${encodeURIComponent(svg)}`; await i.decode();
    c.drawImage(i, x * U, y * U, w * U, h * U); return c.getImageData(0, 0, N, N).data;
  };
  const dots = [], drawn = await solid(pupil), under = await Promise.all(whites.map(solid)), mid = (b) => (b[0] + b[2] / 2) * U;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (drawn[(y * N + x) * 4 + 3] > 128) dots.push([x, y]);
  return poses.map(({ pupil: p, whites: w }) => dots.filter(([x, y]) => {
    const X = mid(pupil.box) + (x - mid(pupil.box)) * p.wide + p.x * U, Y = y + p.y * U;
    return !w.some((q, k) => under[k][(Math.round(Y - q.y * U) * N + Math.round(mid(whites[k].box) + (X - q.x * U - mid(whites[k].box)) / q.wide)) * 4 + 3] > 128);
  }).length / dots.length);
}, job);

/** The size of one pixel in the styles drawn with them, in hundredths of the drawing. */
const GRID = { 'pixel-art-neutral': 100 / 14, 'pixel-art': 100 / 16, pixelbot: 100 / 12, 'voxel-bot': 250 / 128 };
/**
 * Faces with less room around them turn less, judged by eye, so that features stay clear of the outline and the hair. A good gap is about 2% of
 * the face's width. Four numbers: left, right, up, down. Faces drawn part-turned have least room on the side they face.
 */
const REACH = {
  'heavy-kakapo': 0.5, 'trench-trawler': [0.4, 0.2, 0.4, 0.4], 'gritty-sphinx': 0.8, cutouts: [0.4, 0.35, 0.8, 0.8], sprouts: [0.4, 0.4, 0.8, 0.8],
  'open-peeps': [0.7, 0.12, 0.5, 0.5], lorelei: [0.9, 0.12, 0.8, 0.8], notionists: [0.85, 0.2, 0.7, 0.7], 'voxel-art': [1, 1, 1, 0.6],
};
/** Eyes with no whites, in faces where the whole of their own look would take them too far from the brows, or to the edge. */
const GAZE = { 'notionists-neutral': 0.5, 'lorelei-neutral': 0.5, marbles: 0.5, 'shape-face': 0.5 };
const EYES = new Set(['eye', 'white', 'pupil']), centre = ({ box: [x, y, w, h] }) => [x + w / 2, y + h / 2], round = (v) => +v.toFixed(2);

/** The middle of the face and how wide it is, from its eyes: a face is about 2.4 times as wide as they are apart. */
function shapeOf(turn) {
  for (const look of ['closed', 'rest', ...Object.keys(turn.looks)]) {
    const all = (turn.looks[look] ?? []).map((p) => turn.parts[p]), eyes = all.filter((p) => EYES.has(p.kind)).map(centre);
    if (eyes.length < 2) continue;
    const xs = eyes.map((e) => e[0]), mid = (Math.min(...xs) + Math.max(...xs)) / 2, mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
    const left = eyes.filter((e) => e[0] < mid), right = eyes.filter((e) => e[0] >= mid), apart = mean(right.map((e) => e[0])) - mean(left.map((e) => e[0]));
    return { at: [round(mean([mean(left.map((e) => e[0])), mean(right.map((e) => e[0]))])), round(mean(eyes.map((e) => e[1])) + apart * 0.2)], width: round(apart * 2.4) };
  }
  return { at: [50, 50], width: 0 }; // no pair of eyes: nothing turns
}

/** How far a pupil can go before it leaves the white around it: left, right, up, down. */
function roomIn(turn, pupil) {
  const [x, y] = centre(pupil), home = turn.parts.filter((p) => p.kind === 'white' && x > p.box[0] && x < p.box[0] + p.box[2] && y > p.box[1] && y < p.box[1] + p.box[3]).sort((a, b) => a.box[2] - b.box[2])[0];
  if (!home) return undefined;
  const [l, t, w, h] = home.box, [px, py, pw, ph] = pupil.box;
  return [px - l, l + w - px - pw, py - t, t + h - py - ph].map((v) => { const { grid } = turn.face, room = Math.max(0, v + (grid ? 0.6 : 0)); return round(grid ? Math.floor(room / grid) * grid : room * 0.85); });
}

/** Whites are round and their boxes are not, so this takes room away until no more than 4% of the pupil, a hair of its edge, is ever outside. */
async function fit(page, turn, pupil, wrap) {
  const look = Object.values(turn.looks).find((l) => l.includes(turn.parts.indexOf(pupil))), [x, y] = centre(pupil);
  const whites = (look ?? []).map((i) => turn.parts[i]).filter((p) => p.kind === 'white' && x > p.box[0] && x < p.box[0] + p.box[2] && y > p.box[1] && y < p.box[1] + p.box[3]);
  if (!whites.length) return;
  const other = look.map((i) => turn.parts[i]).filter((p) => p.kind === 'pupil' && p !== pupil), before = pupil.room;
  pupil.home = round(centre(whites[0])[0]);
  const ways = [...Array(32)].map((_, i) => [Math.cos((i * Math.PI) / 16), Math.sin((i * Math.PI) / 16)]), still = { x: 0, y: 0, wide: 1 };
  const worst = async (room) => {
    const poses = ways.map((g) => { const a = aim(...g), to = (p) => place(p, turn.face, a, a); return { pupil: to({ ...pupil, room }), whites: whites.map(to) }; });
    const [rest, ...out] = await outside(page, { pupil: wrap(pupil), whites: whites.map(wrap), poses: [{ pupil: still, whites: whites.map(() => still) }, ...poses] }), most = Math.max(...out);
    return { off: most - rest, out, at: out.indexOf(most) };
  };
  for (let now = await worst(pupil.room), n = 0; now.off > 0.04 && n < 40; n++) {
    const [gx, gy] = ways[now.at];
    let best = null;
    for (const less of [0.92, 0.8, 0.6]) { // a small step can be too small to see on the test picture
      for (const side of [gx > 0 ? 1 : 0, gy > 0 ? 3 : 2]) {
        const room = pupil.room.map((v, i) => (i === side ? round(v * less) : v)), got = { room, ...(await worst(room)) };
        if (got.out[now.at] < (best ?? now).out[now.at]) best = got;
      }
      if (best) break;
    }
    if (!best) break; // the room is not what lets it out
    pupil.room = best.room; now = best;
  }
  // A pair goes together, or the eyes would drift apart: both get the smaller room.
  if (other.length === 1 && pupil.room !== before) other[0].room = pupil.room = pupil.room.map((v, i) => Math.min(v, other[0].room[i]));
}

const PAIRS = new Set(['eye', 'white', 'pupil', 'brow', 'cheek', 'lid', 'lash']);
const sized = (svg) => (/^<svg[^>]*\swidth=/.test(svg) ? svg : svg.replace(/^<svg /, '<svg width="512" height="512" ')).replaceAll(' data-lid', '');
const around = (own, [x, y, w, h], art) => `<svg xmlns="http://www.w3.org/2000/svg"${Object.entries(own).map(([k, v]) => ` ${k}="${v}"`).join('')} viewBox="${[x, y, w, h].map((v) => +v.toFixed(4)).join(' ')}" width="${Math.max(8, Math.round(w * 6))}" height="${Math.max(8, Math.round(h * 6))}" preserveAspectRatio="none">${art}</svg>`;

export async function split(page, face, apart = false) {
  const pictures = { idle: face.rest, listening: face.listening ?? face.rest };
  for (const [shape, m] of Object.entries(face.mouths)) [m].flat().forEach((part, i, all) => { pictures[all.length > 1 ? `${shape}.${i}` : shape] = face.pre + part + face.post; });
  const cut = Object.fromEntries(Object.entries(pictures).map(([k, svg]) => [k, runs(face, svg, k)])), arts = new Map();
  // The same drawing in two pictures is one part, unless the two paint it in a different order: then each keeps its own.
  // A drawing painted twice in one picture is two parts.
  const key = (picture, r, i) => `${apart && i > 0 && ['idle', 'listening'].includes(picture) ? picture : ''} ${cut[picture].runs.slice(0, i).filter((x) => x.art === r.art).length} ${r.art}`;
  for (const [k, { runs: list }] of Object.entries(cut)) list.forEach((r, i) => { if (!arts.has(key(k, r, i))) arts.set(key(k, r, i), r); });
  const { box: whole, own } = cut.idle, unit = whole[2] / 100, full = (art) => around(own, whole, art);
  const boxes = await measure(page, [...arts.values()].map((r) => ({ svg: full(r.art), pair: PAIRS.has(r.kind) })));
  const parts = [], where = new Map();
  [...arts].forEach(([id, r], i) => {
    where.set(id, boxes[i].map((box) => {
      const b = r.kind === 'back' ? [0, 0, 100, 100] : box;
      parts.push({ kind: r.kind, box: b, ...(r.lid && face.lid ? { lid: true } : {}), ...(r.room ? { room: r.room.map((v) => +((v / whole[2]) * 100).toFixed(2)) } : {}), art: r.art });
      return parts.length - 1;
    }));
  });
  const looks = Object.fromEntries(Object.entries(cut).map(([k, { runs: list }]) => [k, list.flatMap((r, i) => where.get(key(k, r, i)))]));
  // One order for all pictures, so that a change of mouth only shows one part and hides another.
  const before = parts.map(() => new Set());
  for (const list of Object.values(looks)) list.forEach((p, i) => list.slice(0, i).forEach((q) => before[p].add(q)));
  const order = [], left = new Set(parts.keys());
  while (left.size) { const next = [...left].find((p) => [...before[p]].every((q) => !left.has(q))); if (next === undefined) { if (apart) throw new Error(`${face.style}: the parts are painted in different orders`); return split(page, face, true); } order.push(next); left.delete(next); }
  const turn = { view: whole, own, face: null, parts: order.map((p) => parts[p]), looks: Object.fromEntries(Object.entries(looks).map(([k, l]) => [k, l.map((p) => order.indexOf(p))])) };
  turn.face = shapeOf(turn);
  if (GRID[face.style]) turn.face.grid = GRID[face.style];
  if (REACH[face.style]) turn.face.reach = REACH[face.style];
  if (GAZE[face.style]) turn.face.gaze = GAZE[face.style];
  for (const p of turn.parts) if (p.kind === 'pupil' && !p.room) p.room = roomIn(turn, p);
  const wrap = (p) => ({ svg: around(own, [whole[0] + p.box[0] * unit, whole[1] + p.box[1] * unit, p.box[2] * unit, p.box[3] * unit], p.art), box: p.box });
  if (!turn.face.grid) for (const p of turn.parts) if (p.kind === 'pupil') await fit(page, turn, p, wrap);
  // Shapes the packages draw as closed lids are only there for a blink.
  const off = await compare(page, Object.entries(pictures).map(([k, svg]) => ({ whole: sized(svg), parts: turn.looks[k].map((p) => turn.parts[p]).filter((p) => p.kind !== 'lid').map(wrap) })));
  return { turn, off: Object.fromEntries(Object.keys(pictures).map((k, i) => [k, off[i]])) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const browser = await chromium.launch(args.browser ? { executablePath: args.browser } : {}), page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  let bad = 0;
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json')) {
    const path = join(dir, file), { turn: was, ...face } = JSON.parse(readFileSync(path, 'utf8'));
    const { turn, off } = await split(page, face), worst = Object.entries(off).sort((a, b) => b[1] - a[1])[0], count = {};
    for (const p of turn.looks.idle) { const { kind } = turn.parts[p]; count[kind] = (count[kind] ?? 0) + 1; }
    const stale = args.check && JSON.stringify(was) !== JSON.stringify(turn), wrong = worst[1] > 0.002;
    if (wrong || stale) bad++;
    console.log(`${wrong ? 'DIFFERS' : stale ? 'STALE' : 'ok'} ${face.style.padEnd(20)} ${turn.parts.length} parts, +${(JSON.stringify(turn).length / 1024).toFixed(0)} KB, off ${(worst[1] * 100).toFixed(2)}% (${wrong ? Object.entries(off).map(([k, v]) => `${k} ${(v * 100).toFixed(1)}`).join() : worst[0]}); at rest ${Object.entries(count).map(([k, n]) => `${n} ${k}`).join(', ')}`);
    if (!args.check) writeFileSync(path, `${JSON.stringify({ ...face, turn })}\n`);
  }
  await browser.close();
  if (bad) { console.log(`${bad} faces are wrong`); process.exitCode = 1; }
}
