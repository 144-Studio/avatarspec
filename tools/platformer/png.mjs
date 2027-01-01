// PNG and animated PNG, written and read with Node's zlib alone. Only what draw.mjs needs: 8-bit RGBA, no filter,
// no interlace. read() reads back files this wrote (and any other unfiltered 8-bit RGBA PNG), so a test can compare
// pixels, which stay the same when a newer zlib packs them into different bytes.

import { deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function header(w, h) {
  const b = Buffer.alloc(13);
  b.writeUInt32BE(w, 0);
  b.writeUInt32BE(h, 4);
  b.set([8, 6, 0, 0, 0], 8); // 8 bits, RGBA, deflate, no filter choice, no interlace
  return chunk('IHDR', b);
}

// Rows of RGBA, each led by a 0 (filter: none), packed.
function packed(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  return deflateSync(raw, { level: 9 });
}

/** A PNG of w × h pixels from RGBA bytes. */
export function png(w, h, rgba) {
  return Buffer.concat([SIGNATURE, header(w, h), chunk('IDAT', packed(w, h, rgba)), chunk('IEND', Buffer.alloc(0))]);
}

/** An animated PNG that loops for ever: every frame w × h RGBA, each shown for `ms`. The first frame is also the still. */
export function apng(w, h, frames, ms) {
  const parts = [SIGNATURE, header(w, h)];
  const control = Buffer.alloc(8);
  control.writeUInt32BE(frames.length, 0); // and 0 plays: for ever
  parts.push(chunk('acTL', control));
  let seq = 0;
  frames.forEach((rgba, i) => {
    const f = Buffer.alloc(26);
    f.writeUInt32BE(seq++, 0);
    f.writeUInt32BE(w, 4);
    f.writeUInt32BE(h, 8); // at 0, 0
    f.writeUInt16BE(ms, 20);
    f.writeUInt16BE(1000, 22);
    f.set([0, 0], 24); // leave the frame; replace what is under it
    parts.push(chunk('fcTL', f));
    const data = packed(w, h, rgba);
    if (i === 0) parts.push(chunk('IDAT', data));
    else {
      const n = Buffer.alloc(4);
      n.writeUInt32BE(seq++, 0);
      parts.push(chunk('fdAT', Buffer.concat([n, data])));
    }
  });
  parts.push(chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}

/** The first picture of a PNG written here: { w, h, rgba }. Throws on anything but unfiltered 8-bit RGBA. */
export function read(bytes) {
  if (!bytes.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG');
  let w = 0;
  let h = 0;
  const data = [];
  for (let at = 8; at < bytes.length;) {
    const size = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    const body = bytes.subarray(at + 8, at + 8 + size);
    if (type === 'IHDR') {
      w = body.readUInt32BE(0);
      h = body.readUInt32BE(4);
      if (body[8] !== 8 || body[9] !== 6 || body[12] !== 0) throw new Error('not 8-bit RGBA without interlace');
    } else if (type === 'IDAT') data.push(body);
    at += size + 12;
  }
  const raw = inflateSync(Buffer.concat(data));
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    if (raw[row] !== 0) throw new Error('a filtered row');
    rgba.set(raw.subarray(row + 1, row + 1 + w * 4), y * w * 4);
  }
  return { w, h, rgba };
}
