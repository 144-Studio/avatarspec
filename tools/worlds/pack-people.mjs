// Gets the realistic people ready for the page: unpacks the mesh compression, because its decoder needs WebAssembly and
// the site's policy does not allow that, keeps the clips the page plays, and gzips. The files go to demo/worlds/people/,
// with Microsoft's licence beside them; they are not committed yet. Then run stills.mjs and list-people.mjs.
//
//   node tools/worlds/pack-people.mjs <folder with dana/, sam/, walter/, robin/ and clips-*.glb>

import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { MeshoptDecoder } from '../../node_modules/three/examples/jsm/libs/meshopt_decoder.module.js';

const PEOPLE = ['dana', 'sam', 'walter', 'robin'];
const CLIPS = ['idle_breathe', 'listen', 'talk', 'walk', 'stroll'];
const from = process.argv[2];
if (!from) throw new Error('which folder holds the people?');
const to = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'demo', 'worlds', 'people');
await MeshoptDecoder.ready;

function plain(bytes, clips) {
  const size = bytes.readUInt32LE(12);
  const j = JSON.parse(bytes.subarray(20, 20 + size).toString());
  const bin = bytes.subarray(28 + size);
  if (clips) j.animations = j.animations.filter((a) => clips.includes(a.name));
  // Only what is still used: a dropped clip takes its numbers with it.
  const used = new Set();
  const take = (i) => { if (i !== undefined) used.add(i); };
  for (const a of j.animations || []) for (const s of a.samplers) { take(s.input); take(s.output); }
  for (const m of j.meshes || []) for (const p of m.primitives) { take(p.indices); for (const set of [p.attributes, ...(p.targets || [])]) Object.values(set).forEach(take); }
  for (const s of j.skins || []) take(s.inverseBindMatrices);
  const views = new Set((j.images || []).map((i) => i.bufferView));
  j.accessors.forEach((a, i) => { if (used.has(i)) { views.add(a.bufferView); if (a.sparse) { views.add(a.sparse.indices.bufferView); views.add(a.sparse.values.bufferView); } } });
  const parts = [];
  let at = 0;
  j.bufferViews = j.bufferViews.map((v, i) => {
    if (!views.has(i)) return { buffer: 0, byteOffset: 0, byteLength: 4 };
    const e = v.extensions?.EXT_meshopt_compression;
    let data = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength);
    if (e) { data = new Uint8Array(e.count * e.byteStride); MeshoptDecoder.decodeGltfBuffer(data, e.count, e.byteStride, bin.subarray(e.byteOffset || 0, (e.byteOffset || 0) + e.byteLength), e.mode, e.filter); }
    const out = { buffer: 0, byteOffset: at, byteLength: data.length, ...(v.byteStride ? { byteStride: v.byteStride } : {}), ...(v.target ? { target: v.target } : {}) };
    const pad = (4 - (data.length % 4)) % 4;
    parts.push(Buffer.from(data), Buffer.alloc(pad));
    at += data.length + pad;
    return out;
  });
  j.buffers = [{ byteLength: at }];
  for (const k of ['extensionsUsed', 'extensionsRequired']) if (j[k]) { j[k] = j[k].filter((x) => x !== 'EXT_meshopt_compression'); if (!j[k].length) delete j[k]; }
  // An accessor nobody reads still has to be a valid one.
  j.accessors = j.accessors.map((a, i) => (used.has(i) ? a : { bufferView: a.bufferView, componentType: 5121, count: 1, type: 'SCALAR' }));
  let text = Buffer.from(JSON.stringify(j));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]);
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(20);
  head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + body.length, 8); head.writeUInt32LE(text.length, 12); head.write('JSON', 16);
  const mid = Buffer.alloc(8);
  mid.writeUInt32LE(body.length, 0); mid.write('BIN\0', 4);
  return Buffer.concat([head, text, mid, body]);
}

mkdirSync(to, { recursive: true });
copyFileSync(join(from, 'LICENSE.md'), join(to, 'LICENSE.md'));
let all = 0;
const put = (name, bytes) => { writeFileSync(join(to, name), bytes); all += bytes.length; console.log(name.padEnd(24), `${(bytes.length / 1024).toFixed(0)} kB`); };
for (const kind of ['female', 'male']) put(`clips-${kind}.glb.gz`, gzipSync(plain(readFileSync(join(from, `clips-${kind}.glb`)), CLIPS), { level: 9 }));
for (const name of PEOPLE) {
  mkdirSync(join(to, name), { recursive: true });
  put(`${name}/${name}.glb.gz`, gzipSync(plain(readFileSync(join(from, name, `${name}.glb`))), { level: 9 }));
  for (const map of ['face-color.jpg', 'face-normal.jpg', 'face-shine.jpg']) put(`${name}/${map}`, readFileSync(join(from, name, map)));
}
console.log(`${(all / 1048576).toFixed(1)} MB`);
