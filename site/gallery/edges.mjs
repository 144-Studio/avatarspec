// Does a picture end in one flat colour on its top and sides? Then a stage of that colour can carry on where the picture
// stops, and the avatar stands on it with no box around it. site/assets/package/edges.js asks the same in the browser,
// for a face drawn there.
import { inflateSync } from 'node:zlib';

const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** A function (x, y) → [r, g, b, a] for an 8-bit PNG that is not interlaced, or null for any other file. */
export function pixels(png) {
  if (png.length < 33 || png.readUInt32BE(0) !== 0x89504e47) return null;
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20), [depth, type, , , interlaced] = png.subarray(24, 29);
  if (depth !== 8 || !CHANNELS[type] || interlaced || width * height > 2048 * 2048) return null;
  const data = [];
  let palette = null, clear = null;
  for (let at = 8; at + 8 <= png.length;) {
    const size = png.readUInt32BE(at), name = png.toString('latin1', at + 4, at + 8), body = png.subarray(at + 8, at + 8 + size);
    if (name === 'IDAT') data.push(body); else if (name === 'PLTE') palette = body; else if (name === 'tRNS') clear = body;
    at += size + 12;
  }
  const n = CHANNELS[type], row = width * n, raw = inflateSync(Buffer.concat(data), { maxOutputLength: (row + 1) * height }), out = Buffer.alloc(row * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (row + 1)];
    for (let i = 0; i < row; i++) {
      const left = i >= n ? out[y * row + i - n] : 0, up = y ? out[(y - 1) * row + i] : 0, corner = y && i >= n ? out[(y - 1) * row + i - n] : 0;
      const p = left + up - corner, a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - corner);
      out[y * row + i] = raw[y * (row + 1) + 1 + i] + [0, left, up, (left + up) >> 1, a <= b && a <= c ? left : b <= c ? up : corner][filter];
    }
  }
  const at = (x, y) => {
    const v = out.subarray((y * width + x) * n, (y * width + x + 1) * n);
    if (type === 3) return [...palette.subarray(v[0] * 3, v[0] * 3 + 3), clear?.[v[0]] ?? 255];
    return n < 3 ? [v[0], v[0], v[0], v[1] ?? 255] : [v[0], v[1], v[2], v[3] ?? 255];
  };
  return { width, height, at };
}

const hex = (rgb) => `#${rgb.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/** { colour, open }: the colour to use for the stage, or null if the picture has none of its own; open if it needs no tile. */
export function edges(png) {
  const p = pixels(png);
  if (!p) return { colour: null, open: false };
  const N = 48, spot = (i, size) => Math.floor(((i + 0.5) / N) * size), at = (x, y) => p.at(spot(x, p.width), spot(y, p.height));
  const first = at(1, 1), same = (c) => first.every((v, k) => Math.abs(v - c[k]) <= 10);
  let open = true;
  for (let i = 1; i < N - 1 && open; i++) open = [at(i, 1), at(1, i), at(N - 2, i)].every(same);
  return { colour: first[3] < 200 ? null : hex(first), open };
}
