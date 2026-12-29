// Puts a gallery avatar on the front of a block head. A face file (tools/voice/build-faces.mjs) holds one drawing per
// mouth shape, with eyes and mouth as separate parts, so each becomes its own layer: the eyes look around and blink,
// the mouth is swapped, and the rest of the drawing stays exactly as its author made it.
//
// There are two of each: the picture in the frame, whole, and the face on a head. A head wears only the head of the
// drawing. What it wears on top (ears, a crown, a flower) is made solid in tops.js, and the background, the collar and
// the rest stay in the picture.

import * as THREE from '../../vendor/three.webgpu.js';
import { float, mix, smoothstep, texture, uniform, uv, vec2, vec3 } from '../../vendor/three.tsl.js';

const SIZE = 512;
// The parts of each drawing that a head does not wear.
const LEFT_BEHIND = { bears: ['clothing', 'ears', 'tuft'], cats: ['scene', 'toy', 'tail', 'body', 'collar'], critters: ['top'], dogs: ['scene', 'tail', 'body', 'collar'], sprouts: ['plant'] };
const PARTS = { eyes: ['eyes', 'eye'], mouth: ['mouth'] };
const partOf = (node) => {
  const name = node.getAttribute('data-dicebear-component') || '';
  return Object.keys(PARTS).find((k) => PARTS[k].includes(name)) || null;
};
const sheet = (w = SIZE, h = SIZE) => {
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }) };
};

/**
 * Draws the parts of one drawing that `keep` names ('base' is everything that is not eyes or mouth). The lids are shut
 * here, one by one: Safari's security policy refuses a style that is written into the text.
 */
async function layer({ text, lid }, keep, hard, without = []) {
  const svg = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  if (lid) for (const n of svg.querySelectorAll('[data-lid]')) n.style.cssText = lid;
  svg.setAttribute('width', SIZE);
  svg.setAttribute('height', SIZE);
  for (const n of [...svg.querySelectorAll('[data-dicebear-component]')]) if (without.includes(n.getAttribute('data-dicebear-component'))) n.remove();
  const parts = [...svg.querySelectorAll('[data-dicebear-component]')];
  if (keep === 'base') { for (const n of parts) if (partOf(n)) n.remove(); } else if (keep) {
    const wanted = parts.filter((n) => partOf(n) === keep);
    if (!wanted.length) return null;
    for (const n of [...svg.querySelectorAll('use, path, rect, circle, ellipse, g, polygon, line')]) {
      if (n.closest('defs, mask, clipPath')) continue;
      if (!wanted.some((w) => w === n || w.contains(n) || n.contains(w))) n.remove();
    }
  }
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
  try {
    const img = new Image(SIZE, SIZE);
    img.src = url;
    await img.decode();
    const { canvas, ctx } = sheet();
    ctx.imageSmoothingEnabled = !hard;
    ctx.drawImage(img, 0, 0, SIZE, SIZE);
    return canvas;
  } finally { URL.revokeObjectURL(url); }
}

/** The box round what is drawn, in 0..1 with y up. `from` is a colour to look past: the picture's own background. */
function bounds(canvases, from = null) {
  let x0 = SIZE; let x1 = -1; let y0 = SIZE; let y1 = -1;
  for (const canvas of canvases) {
    const { data } = canvas.getContext('2d').getImageData(0, 0, SIZE, SIZE);
    for (let y = 0; y < SIZE; y += 2) for (let x = 0; x < SIZE; x += 2) {
      const i = (y * SIZE + x) * 4;
      if (data[i + 3] < 60 || (from && Math.hypot(data[i] - from[0], data[i + 1] - from[1], data[i + 2] - from[2]) < 40)) continue;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x: (x0 + x1) / 2 / SIZE, y: 1 - (y0 + y1) / 2 / SIZE, w: (x1 - x0) / SIZE, h: (y1 - y0) / SIZE };
}

/** The box round whatever differs between drawings of one face: its mouth and its lids. */
function moving(canvases) {
  const { canvas, ctx } = sheet();
  const [first, ...rest] = canvases.map((c) => c.getContext('2d').getImageData(0, 0, SIZE, SIZE).data);
  const out = ctx.createImageData(SIZE, SIZE);
  for (let i = 0; i < first.length; i += 4) if (rest.some((d) => Math.abs(d[i] - first[i]) + Math.abs(d[i + 1] - first[i + 1]) + Math.abs(d[i + 2] - first[i + 2]) > 60)) out.data[i + 3] = 255;
  ctx.putImageData(out, 0, 0);
  return bounds([canvas]);
}

/** The colour most of the way round a box in the drawing: whatever the eyes and mouth are drawn on. */
function around(canvas, box) {
  const { data } = canvas.getContext('2d').getImageData(0, 0, SIZE, SIZE);
  const counts = new Map();
  for (let i = 0; i < 160; i += 1) {
    const a = (i / 160) * Math.PI * 2;
    const x = Math.round((box.x + Math.cos(a) * box.w * 0.5) * SIZE);
    const y = Math.round((1 - box.y - Math.sin(a) * box.h * 0.5) * SIZE);
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) continue;
    const at = (y * SIZE + x) * 4;
    if (data[at + 3] < 200) continue;
    const key = [data[at], data[at + 1], data[at + 2]].map((v) => v >> 3).join();
    const seen = counts.get(key) || { n: 0, rgb: [data[at], data[at + 1], data[at + 2]] };
    seen.n += 1;
    counts.set(key, seen);
  }
  return [...counts.values()].sort((a, b) => b.n - a.n)[0]?.rgb || null;
}

const drawingOf = (data, shape, shut = false) => ({
  text: (data.pre + [data.mouths[shape]].flat().at(-1) + data.post).replaceAll(' data-lid', ' data-lid=""').replaceAll('style="mask-type:alpha"', 'mask-type="alpha"'),
  lid: shut && data.lid,
});
const files = new Map(); // address to what is in it: a file that has come once is never asked for again
/** Loads one face file, or hands back the copy it kept. */
export function readFace(url) {
  if (!files.has(url)) files.set(url, read(url).catch((e) => { files.delete(url); throw e; }));
  return files.get(url);
}
async function read(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const data = await response.json();
  if (data.format !== 'avatarspec-face/0.1-draft') throw new Error(`${url}: not a face file`);
  return data;
}

/** The picture itself, mouth closed, for a tile on the page. */
export async function portrait(url) {
  const data = await readFace(url);
  return new Blob([drawingOf(data, Object.keys(data.mouths)[0]).text], { type: 'image/svg+xml' });
}

/**
 * A resting smile, for the many faces that rest on a flat dash: the same line, as long, as thick and in the same colour,
 * bent up at the ends. Returns null when the drawing already has a shape of its own.
 */
function smile(closed, bare) {
  const at = moving([closed, bare]);
  if (!at || at.h > at.w * 0.45) return null;
  const { data } = closed.getContext('2d').getImageData(Math.round(at.x * SIZE), Math.round((1 - at.y) * SIZE), 1, 1);
  const { canvas, ctx } = sheet();
  const [w, h] = [at.w * SIZE * 1.1, Math.max(at.h * SIZE, 8)];
  Object.assign(ctx, { lineCap: 'round', lineWidth: Math.min(h, w * 0.2), strokeStyle: `rgb(${data[0]} ${data[1]} ${data[2]})` });
  ctx.beginPath();
  ctx.moveTo(at.x * SIZE - w / 2, (1 - at.y) * SIZE - w * 0.1);
  ctx.quadraticCurveTo(at.x * SIZE, (1 - at.y) * SIZE + w * 0.42, at.x * SIZE + w / 2, (1 - at.y) * SIZE - w * 0.1);
  ctx.stroke();
  return canvas;
}

const rgb = (c) => new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);

/** One set of layers from a face file, without the parts named in `without`. */
async function art(data, without) {
  const hard = /pixel/i.test(data.style || data.name || '');
  const names = Object.keys(data.mouths);
  const drawing = (shape, shut) => drawingOf(data, shape, shut);
  // Some drawings keep the eyes and mouth inside a shape that is used from elsewhere. Those stay whole, one picture a mouth.
  const whole = [...new DOMParser().parseFromString(drawing(names[0]).text, 'image/svg+xml').querySelectorAll('[data-dicebear-component]')].every((n) => !partOf(n) || n.closest('defs'));
  const part = (shape, keep, shut) => layer(drawing(shape, shut), whole ? null : keep, hard, without);
  const [base, eyes, bare, ...mouths] = await Promise.all([part(names[0], 'base'), whole ? null : part(names[0], 'eyes'), layer(drawing(names[0]), null, hard, [...without, 'mouth']), ...names.map((s) => part(s, 'mouth'))]);
  const blinks = whole && data.lid ? await Promise.all(names.map((s) => part(s, null, true))) : [];
  const curve = smile(whole ? mouths[0] : await layer(drawing(names[0]), null, hard, without), bare);
  const glad = (closed, under) => { if (!curve) return closed; const { canvas, ctx } = sheet(); if (under) ctx.drawImage(under, 0, 0); ctx.drawImage(curve, 0, 0); return canvas; };
  mouths.push(glad(mouths[0], whole ? bare : null));
  if (blinks.length) blinks.push(glad(blinks[0], await layer(drawing(names[0], true), null, hard, [...without, 'mouth'])));
  const shapes = [...names, 'smile'];
  const rows = Math.ceil(shapes.length / 3);
  const { canvas: atlas, ctx } = sheet(SIZE * 3, SIZE * rows * (blinks.length ? 2 : 1));
  blinks.forEach((m, i) => ctx.drawImage(m, (i % 3) * SIZE, (rows + Math.floor(i / 3)) * SIZE));
  mouths.forEach((m, i) => { if (m) ctx.drawImage(m, (i % 3) * SIZE, Math.floor(i / 3) * SIZE); });
  const back = [...base.getContext('2d').getImageData(6, 6, 1, 1).data];
  const clear = back[3] < 60; // a drawing with nothing behind it goes on the head's own colour
  const drawn = bounds([base, eyes, ...mouths].filter(Boolean), clear ? null : back) || { x: 0.5, y: 0.5, w: 1, h: 1 };
  const features = whole ? moving([...mouths, ...blinks]) || drawn : bounds([eyes, ...mouths].filter(Boolean)) || drawn;
  const skin = around(base, { ...features, w: features.w * 1.12, h: features.h * 1.12 });
  return {
    features, drawn, skin: skin ? rgb(skin) : null, hard, shapes, base, eyes, atlas,
    eyesBox: eyes && bounds([eyes]),
    clear, whole, rows: rows * (blinks.length ? 2 : 1), blinks: blinks.length ? rows : 0,
    edge: clear ? new THREE.Color('#fbf3e4') : rgb(back),
  };
}

/**
 * Loads one face file. `edge` is the colour at the drawing's border, `skin` the one its eyes and mouth are drawn on,
 * and `worn` the same drawing as a head wears it.
 */
export async function loadFace(url) {
  const data = await readFace(url);
  const style = url.match(/([a-z0-9-]+)\.json/)?.[1];
  const [all, worn] = await Promise.all([art(data, []), art(data, LEFT_BEHIND[style] || [])]);
  return { ...all, style, name: data.name, set: data.set, worn };
}

const asTexture = (canvas, hard) => {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.premultiplyAlpha = true;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = hard ? THREE.NearestFilter : THREE.LinearFilter;
  return t;
};

/**
 * One drawing as a mesh. With `slot` and `head` it is bent round the front of a head: `slot` is its place there
 * { centre, width, height }, `head` the head's { positions, indices } around the head bone. Without them it is a flat
 * picture, one metre square.
 */
export function createPatch(face, slot = null, head = null) {
  const u = {
    gaze: uniform(new THREE.Vector2()), // shift of the eyes, in parts of the drawing
    lid: uniform(0), // 0 open, 1 shut
    cell: uniform(new THREE.Vector2()), // which mouth
    crop: uniform(new THREE.Vector4(0, 0, 1, 1)), // what the patch shows of the drawing: corner and size
    awake: uniform(1),
    tile: uniform(0), // 1: a tile on the page, in its own colours, with no light on it
    fade: uniform(1),
    loose: uniform(0), // 1: only the face is left, without the rest of the picture around it
  };
  const own = []; // the textures made here: nobody else has them
  const drawn = (canvas, where) => { own.push(asTexture(canvas, face.hard)); return texture(own.at(-1), where); };
  const geometry = slot ? bent(slot, head) : new THREE.PlaneGeometry(1, 1);
  const material = new THREE.MeshStandardNodeMaterial({ metalness: 0, transparent: true });

  const at = uv().mul(u.crop.zw).add(u.crop.xy);
  const inside = (q) => q.x.greaterThan(0).and(q.x.lessThan(1)).and(q.y.greaterThan(0)).and(q.y.lessThan(1)).select(1, 0);
  const over = (under, top, k) => top.rgb.mul(k).add(under.mul(float(1).sub(top.a.mul(k))));
  const under = slot ? face.skin || face.edge : face.edge;
  const flat = vec3(under.r, under.g, under.b);
  let color = flat;
  // On a head, whatever is still the picture's background is skin.
  const settle = () => { if (slot && face.skin && !face.clear) color = mix(color, flat, smoothstep(0.1, 0.03, color.distance(vec3(face.edge.r, face.edge.g, face.edge.b)))); };
  if (!face.whole) { color = over(color, drawn(face.base, at.clamp(0.002, 0.998)), inside(at)); settle(); }
  const { rows } = face;
  const m = at.clamp(0.01, 0.99);
  const place = vec2(m.x.add(u.cell.x).div(3), m.y.add(float(rows - 1).sub(u.cell.y)).div(rows));
  color = over(color, drawn(face.atlas, place), inside(at));
  if (face.whole) settle();
  if (slot) { const q = uv().sub(0.5).abs().mul(2); color = mix(color, flat, smoothstep(0.84, 0.96, q.x.pow(5).add(q.y.pow(5)).pow(0.2))); } // the outline of the drawn head stays in the picture
  if (face.eyesBox) {
    const c = vec2(face.eyesBox.x, face.eyesBox.y);
    const q = at.sub(u.gaze).sub(c).div(vec2(1, float(1).sub(u.lid.mul(0.9)))).add(c);
    color = over(color, drawn(face.eyes, q.clamp(0.002, 0.998)), inside(q));
  }
  const grey = color.dot(vec3(0.3, 0.59, 0.11));
  const shown = mix(mix(vec3(grey), color, 0.35).mul(0.5), color, u.awake); // asleep: the colour drained out
  material.colorNode = shown.mul(float(1).sub(u.tile));
  material.roughnessNode = float(0.7);
  // The face is the thing to read, so it is never fully in shadow.
  material.emissiveNode = shown.mul(mix(float(0.2), float(1), u.tile));
  // On a head the patch melts into it at the edges; as a picture it is square.
  const { features } = face;
  const far = uv().sub(vec2(features.x, features.y)).length().div(Math.max(features.w, features.h));
  const alone = smoothstep(0.66, 0.5, far);
  const rim = uv().sub(0.5).abs().mul(2);
  material.opacityNode = slot ? smoothstep(1, 0.8, rim.x).mul(smoothstep(1, 0.8, rim.y)).mul(u.fade) : u.fade.mul(mix(float(1), alone, u.loose));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = false; // like the head: a shadow would hide the brows
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.name = slot ? 'patch' : 'picture';

  let per = 1; // metres of the head to parts of the drawing
  if (slot) { // eyes and mouth fill the slot
    per = Math.max(features.w / slot.width, features.h / slot.height) / 0.74;
    u.crop.value.set(features.x - (slot.width * per) / 2, features.y - (slot.height * per) / 2, slot.width * per, slot.height * per);
  }
  return {
    dispose() { for (const t of own) t.dispose(); },
    mesh, uniforms: u, shapes: face.shapes, per, centre: { x: features.x, y: features.y },
    /** The picture comes closer until its features are `by` times as big; they stay where they are. */
    near(by) { u.crop.value.set(features.x - features.x / by, features.y - features.y / by, 1 / by, 1 / by); },
    mouth(shape) { const i = Math.max(face.shapes.indexOf(shape), 0); u.cell.value.set(i % 3, Math.floor(i / 3) + (face.blinks && u.lid.value > 0.5 ? face.blinks : 0)); },
  };
}

/** A sheet that follows the front of a head. */
function bent(slot, head) {
  const steps = 24;
  const geometry = new THREE.PlaneGeometry(1, 1, steps, steps);
  const p = geometry.attributes.position;
  const curve = new Float32Array(p.count); // how far each point sits behind the slot's centre
  const [cx, cy, cz] = slot.centre;
  const { positions: v, indices: f } = head;
  for (let i = 0; i < p.count; i += 1) {
    const x = cx + p.getX(i) * slot.width;
    const y = cy + p.getY(i) * slot.height;
    let best = -Infinity;
    for (let t = 0; t < f.length; t += 3) {
      const a = f[t] * 3; const b = f[t + 1] * 3; const c = f[t + 2] * 3;
      const d = (v[b + 1] - v[c + 1]) * (v[a] - v[c]) + (v[c] - v[b]) * (v[a + 1] - v[c + 1]);
      if (Math.abs(d) < 1e-12) continue;
      const k = ((v[b + 1] - v[c + 1]) * (x - v[c]) + (v[c] - v[b]) * (y - v[c + 1])) / d;
      const l = ((v[c + 1] - v[a + 1]) * (x - v[c]) + (v[a] - v[c]) * (y - v[c + 1])) / d;
      if (k < -1e-6 || l < -1e-6 || k + l > 1 + 1e-6) continue;
      const z = k * v[a + 2] + l * v[b + 2] + (1 - k - l) * v[c + 2];
      if (z < cz + 0.02) best = Math.max(best, z); // a crest that hangs over the face is not the face
    }
    curve[i] = best === -Infinity ? 0 : best - cz;
  }
  for (let i = 0; i < p.count; i += 1) p.setXYZ(i, p.getX(i) * slot.width, p.getY(i) * slot.height, curve[i]);
  geometry.computeVertexNormals();
  return geometry;
}
