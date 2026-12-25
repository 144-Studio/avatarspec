#!/usr/bin/env node
// Kenney (Starling/Sparrow) XML atlas → TexturePacker JSON (array) atlas, with named animations.
//
//   node kenney-xml-to-atlas.mjs <sheet.xml> <sheet.png> <clips.json> [--image <name>] [--out <atlas.json>]
//
// The XML lists one <SubTexture name x y width height/> per pose and no animations; clips.json adds them
// (`animations`: name → frame names) and says which Avatar Spec clip plays which animation (`clips`, which
// becomes the manifest's body.clips, SPEC.md §7.6). The output is deterministic: frames in XML order,
// animations and clips in the order clips.json gives, two-space JSON with a final newline.
// No dependencies. The parser accepts only the element shapes Kenney writes and refuses everything else.

import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP = 'https://avatarspec.org/tools/sprite/kenney-xml-to-atlas';
export const VERSION = '0.1.0';

const NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const CLIP = /^([a-z][a-z0-9-]*|locomotion\.(idle|walk|run|turn)|interact\.[a-z][a-z0-9-]*\.(initiator|responder|giver|receiver))(\.return)?$/;
const MAX_SIDE = 2048; // SPEC.md §8.4: one atlas ≤ 2048²
const MAX_FRAME = 256; // frames ≤ 256²
const MAX_FRAMES = 1024;

/** Width and height from a PNG's IHDR chunk; throws if the bytes are not a PNG. */
export function pngSize(bytes) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 24 || sig.some((b, i) => bytes[i] !== b) || bytes.toString('latin1', 12, 16) !== 'IHDR') throw new Error('not a PNG file');
  return { w: bytes.readUInt32BE(16), h: bytes.readUInt32BE(20) };
}

/** The SubTextures of a Kenney XML atlas, in document order. */
export function parseKenneyXml(xml) {
  if (typeof xml !== 'string' || xml.length > 1_000_000) throw new Error('XML missing or larger than 1 MB');
  if (/<!|<\?(?!xml\s)/.test(xml)) throw new Error('XML has a DOCTYPE, comment, CDATA or processing instruction');
  const root = /^\s*(?:<\?xml[^?>]*\?>\s*)?<TextureAtlas\s+imagePath="([^"<>&]*)"\s*>([\s\S]*)<\/TextureAtlas>\s*$/.exec(xml);
  if (!root) throw new Error('not a <TextureAtlas imagePath="…"> document');
  const body = root[2];
  const frames = [];
  const rest = body.replace(/<SubTexture((?:\s+[A-Za-z]+="[^"<>&]*")*)\s*\/>/g, (_, attrs) => {
    const a = {};
    for (const m of attrs.matchAll(/\s+([A-Za-z]+)="([^"<>&]*)"/g)) {
      if (Object.hasOwn(a, m[1])) throw new Error(`SubTexture repeats ${m[1]}`);
      a[m[1]] = m[2];
    }
    const keys = Object.keys(a).sort().join(',');
    if (keys !== 'height,name,width,x,y') throw new Error(`SubTexture has attributes ${keys}; expected name, x, y, width, height`);
    if (!NAME.test(a.name)) throw new Error(`frame name ${JSON.stringify(a.name)} is not a plain name`);
    const n = {};
    for (const k of ['x', 'y', 'width', 'height']) {
      if (!/^(0|[1-9][0-9]{0,4})$/.test(a[k])) throw new Error(`${a.name}: ${k}="${a[k]}" is not a whole number`);
      n[k] = Number(a[k]);
    }
    frames.push({ name: a.name, x: n.x, y: n.y, w: n.width, h: n.height });
    return '';
  });
  if (rest.trim() !== '') throw new Error('TextureAtlas holds something other than SubTexture elements');
  if (!frames.length) throw new Error('no SubTexture elements');
  return { imagePath: root[1], frames };
}

/** Check frames against the sheet and the budgets; returns a list of problems (empty when fine). */
export function frameProblems(frames, size) {
  const problems = [];
  if (size.w > MAX_SIDE || size.h > MAX_SIDE) problems.push(`sheet is ${size.w}×${size.h}, over ${MAX_SIDE}²`);
  if (frames.length > MAX_FRAMES) problems.push(`${frames.length} frames, over ${MAX_FRAMES}`);
  const seen = new Set();
  for (const f of frames) {
    if (seen.has(f.name)) problems.push(`frame ${f.name} appears twice`);
    seen.add(f.name);
    if (f.w < 1 || f.h < 1) problems.push(`${f.name} is empty`);
    if (f.w > MAX_FRAME || f.h > MAX_FRAME) problems.push(`${f.name} is ${f.w}×${f.h}, over ${MAX_FRAME}²`);
    if (f.x + f.w > size.w || f.y + f.h > size.h) problems.push(`${f.name} reaches outside the ${size.w}×${size.h} sheet`);
  }
  return problems;
}

/** Check clips.json against the frames; returns a list of problems. */
export function clipProblems(spec, frames) {
  const problems = [];
  const names = new Set(frames.map((f) => f.name));
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!isObj(spec)) return ['clips.json is not an object'];
  if (!(typeof spec.fps === 'number' && spec.fps > 0 && spec.fps <= 60)) problems.push('fps must be a number in (0, 60]');
  if (!isObj(spec.animations) || !isObj(spec.clips)) return [...problems, 'clips.json needs "animations" and "clips" objects'];
  for (const [a, list] of Object.entries(spec.animations)) {
    if (!NAME.test(a)) problems.push(`animation name ${JSON.stringify(a)} is not a plain name`);
    if (!Array.isArray(list) || !list.length) problems.push(`animation ${a} has no frames`);
    else for (const f of list) if (!names.has(f)) problems.push(`animation ${a} names frame ${JSON.stringify(f)}, which the sheet lacks`);
  }
  const clips = Object.keys(spec.clips);
  if (clips.length > 24) problems.push(`${clips.length} clips, over 24 (SPEC.md §8.4)`);
  for (const [c, list] of Object.entries(spec.clips)) {
    if (!CLIP.test(c)) problems.push(`clip name ${JSON.stringify(c)} does not fit the schema's clipName`);
    if (!Array.isArray(list) || !list.length) problems.push(`clip ${c} names no animation`);
    else for (const a of list) if (!Object.hasOwn(spec.animations, a)) problems.push(`clip ${c} names animation ${JSON.stringify(a)}, which clips.json lacks`);
  }
  for (const need of ['locomotion.idle', 'locomotion.walk']) if (!Object.hasOwn(spec.clips, need)) problems.push(`clip ${need} is required at L2 (SPEC.md §6.1)`);
  return problems;
}

/** The TexturePacker JSON (array) atlas, with `animations`, for a parsed sheet. */
export function toAtlas({ frames }, size, spec, image) {
  return {
    frames: frames.map((f) => ({
      filename: f.name,
      frame: { x: f.x, y: f.y, w: f.w, h: f.h },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: f.w, h: f.h },
      sourceSize: { w: f.w, h: f.h },
    })),
    animations: Object.fromEntries(Object.entries(spec.animations).map(([k, v]) => [k, [...v]])),
    meta: { app: APP, version: VERSION, image, format: 'RGBA8888', size: { w: size.w, h: size.h }, scale: '1' },
  };
}

/** Everything in one call: parse, check, convert. Throws with every problem listed. */
export function convert(xmlText, pngBytes, spec, image) {
  const parsed = parseKenneyXml(xmlText);
  const size = pngSize(pngBytes);
  const problems = [...frameProblems(parsed.frames, size), ...clipProblems(spec, parsed.frames)];
  if (problems.length) throw new Error(problems.join('\n'));
  return { atlas: toAtlas(parsed, size, spec, image), clips: spec.clips, fps: spec.fps, frames: parsed.frames, size };
}

export const atlasJson = (atlas) => JSON.stringify(atlas, null, 2) + '\n';

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const flag = (k) => { const i = args.indexOf(k); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
  const out = flag('--out');
  const imageArg = flag('--image');
  const [xmlPath, pngPath, clipsPath] = args;
  if (!xmlPath || !pngPath || !clipsPath) {
    console.error('usage: kenney-xml-to-atlas.mjs <sheet.xml> <sheet.png> <clips.json> [--image <name>] [--out <atlas.json>]');
    process.exit(2);
  }
  try {
    const r = convert(readFileSync(xmlPath, 'utf8'), readFileSync(pngPath), JSON.parse(readFileSync(clipsPath, 'utf8')), imageArg ?? basename(pngPath));
    const text = atlasJson(r.atlas);
    if (out) writeFileSync(out, text);
    else process.stdout.write(text);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
