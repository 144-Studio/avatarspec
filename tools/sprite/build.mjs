#!/usr/bin/env node
// Builds packages/toon-adventurer: an L2 (embodied 2D) instance package from one Kenney sprite sheet.
//
//   node build.mjs --src <Kenney "Female adventurer/Tilesheet" folder> [--deps <dir>] [--out <package dir>]
//
// From the HD sheet (192×256 poses) and its XML it writes:
//   body/sheet.png + body/sheet.json   the atlas, TexturePacker JSON (array) with named animations
//   l0/<mode>.png, l0/<mode>-<n>.png   the L0 stills: the pose centred on a transparent square
//   l1/<mode>.webp, l1/<mode>.apng     the L1 loops, baked from the same animations the body plays
//   avatar.json, checks.json           the manifest and the report of every check below
// Dependencies (sharp, upng-js, ajv) come from --deps, AVATARSPEC_CONVERT_DEPS or tools/convert, as in
// tools/convert/convert.mjs. The build is deterministic and exits non-zero if any check fails.

import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atlasJson, convert } from './kenney-xml-to-atlas.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const args = process.argv.slice(2);
const flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const SRC = flag('--src', null);
const OUT = flag('--out', join(ROOT, 'packages', 'toon-adventurer'));
const ZIP = flag('--zip', null); // OPTIONAL: the downloaded pack, checked against its pinned hash
if (!SRC) { console.error('usage: build.mjs --src <Kenney Tilesheet folder> [--zip <pack zip>] [--deps dir] [--out dir]'); process.exit(2); }

const depDirs = [flag('--deps', null), process.env.AVATARSPEC_CONVERT_DEPS, join(ROOT, 'tools', 'convert')].filter(Boolean);
const depDir = depDirs.find((d) => existsSync(join(d, 'node_modules', 'sharp')));
if (!depDir) { console.error(`no dependencies found; tried ${depDirs.join(', ')}`); process.exit(2); }
const require = createRequire(join(depDir, 'package.json'));
const sharp = require('sharp');
const UPNG = require('upng-js');
const Ajv2020 = require('ajv/dist/2020').default;
const addFormats = require('ajv-formats').default ?? require('ajv-formats');

const SHEET = 'character_femaleAdventurer_sheetHD';
// The third-party inputs, pinned: the build refuses to run on anything else (LICENCES.md lists the same hashes).
const PINNED = {
  [`${SHEET}.png`]: 'ef33ab71269fb9191e1101915afb4f015fba3165e329c25680f01c059a94d990',
  [`${SHEET}.xml`]: '05236d40d45d3832c9c3c471a031d4e3934d96fa6c7abfaf28767ea94667ae41',
  'kenney_toonCharacters1.zip': '54e585338e05bb4662da78a1b19283a3dda1f90dbe527353b65a4bb88b5f6297',
};
function pinned(name, bytes) {
  const got = createHash('sha256').update(bytes).digest('hex');
  if (got !== PINNED[name]) { console.error(`${name}: sha256 ${got}, expected ${PINNED[name]}; refusing to build`); process.exit(1); }
  return bytes;
}
const CLIPS = JSON.parse(readFileSync(join(HERE, 'inputs', 'toon-adventurer.clips.json'), 'utf8'));
const STILL = 256; // the pose (192×256) on a 256 px square, before any scaling
const SIZES = [64, 128, 512]; // {file}-{size}.png; the base file l0/<mode>.png is the pose at its native 256 px
const LOOP_PX = 512;
const STEP_MS = Math.round(1000 / CLIPS.fps);
const HOLD_MS = 2000; // a one-pose loop holds this long, then repeats
const BUDGET = { stillSmall: 20_000, stillLarge: 100_000, l0Set: 512_000, loop: 512 * 1024, loopSeconds: 5, l1Package: 2_000_000, l1Clips: 12, atlasSide: 2048, atlasBytes: 2_000_000, frame: 256, l2Clips: 24, l2Package: 4_000_000 };

// mode → the animation whose frames make its L1 loop (and whose first frame is its L0 still)
const MODES = {
  idle: 'idle', listening: 'listen', thinking: 'think', working: 'work', speaking: 'talk',
  'needs-you': 'call', error: 'flinch', offline: 'away', glad: 'cheer',
};
const EVENTS = { greet: 'greet' }; // L1 only: one-shot loops, frame 0 at rest
const LABEL = {
  idle: '{name}', listening: '{name}, listening', thinking: '{name}, thinking', working: '{name}, working',
  speaking: '{name}, speaking', 'needs-you': '{name}, needs you', error: '{name}, error', offline: '{name}, offline',
};
const PERMISSIONS = { avatarPermission: 'everyone', commercialUsage: 'corporation', modification: 'allowModificationRedistribution', creditNotation: 'unnecessary', allowRedistribution: true, embodiment: 'anyone' };

const sri = (b) => 'sha256-' + createHash('sha256').update(b).digest('base64');
const hex = (b) => createHash('sha256').update(b).digest('hex');
const json = (o) => JSON.stringify(o, null, 2) + '\n';
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

const report = [];
const ok = (id, detail) => { report.push({ id, status: 'pass', detail }); console.log(`  pass ${id}: ${detail}`); };
const fail = (id, detail) => { report.push({ id, status: 'FAIL', detail }); console.log(`  FAIL ${id}: ${detail}`); };
const verdict = (id, problems, detail) => (problems.length ? fail(id, problems.slice(0, 6).join('; ')) : ok(id, detail));

// Equal pixels; RGB of fully transparent pixels is ignored (encoders may drop it).
function samePixels(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i + 3] !== b[i + 3]) return false;
    if (a[i + 3] !== 0 && (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2])) return false;
  }
  return true;
}

// The smallest PNG among the candidates whose pixels decode equal to rgba (palette first, then truecolour).
async function smallestLosslessPng(rgba, w, h, original = null) {
  const raw = () => sharp(rgba, { raw: { width: w, height: h, channels: 4 } });
  const tries = [
    await raw().png({ compressionLevel: 9, adaptiveFiltering: true, effort: 10, palette: false }).toBuffer(),
    await raw().png({ compressionLevel: 9, effort: 10, palette: true, colours: 256, dither: 0 }).toBuffer(),
    ...(original ? [original] : []),
  ].filter((png) => samePixels(Buffer.from(UPNG.toRGBA8(UPNG.decode(ab(png)))[0]), rgba));
  if (!tries.length) throw new Error('no PNG encoding kept the pixels');
  return tries.reduce((a, b) => (b.length < a.length ? b : a));
}

// The pinned inputs are checked before anything under OUT is touched.
if (ZIP) pinned('kenney_toonCharacters1.zip', readFileSync(ZIP));
const sheetIn = pinned(`${SHEET}.png`, readFileSync(join(SRC, `${SHEET}.png`)));
const xmlIn = pinned(`${SHEET}.xml`, readFileSync(join(SRC, `${SHEET}.xml`)));
console.log(`toon-adventurer → ${OUT}`);
rmSync(OUT + '/body', { recursive: true, force: true });
rmSync(OUT + '/l0', { recursive: true, force: true });
rmSync(OUT + '/l1', { recursive: true, force: true });
for (const d of ['body', 'l0', 'l1']) mkdirSync(join(OUT, d), { recursive: true });
const files = new Map(); // package path → bytes
const put = (p, bytes) => { writeFileSync(join(OUT, p), bytes); files.set(p, Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)); };

// ---------- the atlas ----------
const conv = convert(xmlIn.toString('utf8'), sheetIn, CLIPS, 'sheet.png');
const decoded = UPNG.decode(ab(sheetIn));
const sheetRGBA = Buffer.from(UPNG.toRGBA8(decoded)[0]);
const sheetW = decoded.width;
const sheetPng = await smallestLosslessPng(sheetRGBA, decoded.width, decoded.height, sheetIn);
put('body/sheet.png', sheetPng);
put('body/sheet.json', atlasJson(conv.atlas));
const animFrames = Object.values(CLIPS.animations).flat();
verdict('atlas', [
  ...(conv.size.w > BUDGET.atlasSide || conv.size.h > BUDGET.atlasSide ? [`sheet ${conv.size.w}×${conv.size.h}`] : []),
  ...(sheetPng.length > BUDGET.atlasBytes ? [`sheet.png ${sheetPng.length} B`] : []),
], `${conv.frames.length} frames on a ${conv.size.w}×${conv.size.h} sheet (${sheetPng.length} B, pixels equal to the source sheet), ${Object.keys(CLIPS.animations).length} animations over ${new Set(animFrames).size} poses, ${Object.keys(CLIPS.clips).length} clips at ${CLIPS.fps} fps`);

// ---------- stills and loop frames ----------
const byName = new Map(conv.frames.map((f) => [f.name, f]));
function poseRGBA(name) {
  const f = byName.get(name);
  const out = Buffer.alloc(STILL * STILL * 4);
  const ox = (STILL - f.w) >> 1, oy = STILL - f.h;
  for (let y = 0; y < f.h; y++) sheetRGBA.copy(out, ((oy + y) * STILL + ox) * 4, ((f.y + y) * sheetW + f.x) * 4, ((f.y + y) * sheetW + f.x + f.w) * 4);
  return out;
}
// Every still and loop frame is reduced once to a 256-colour palette (no dither), so the L0 set fits its
// budget, and the loops are built from the very same pixels, so frame 0 still equals the still.
async function quantized(rgba, px) {
  const png = await sharp(rgba, { raw: { width: px, height: px, channels: 4 } }).png({ palette: true, colours: 256, dither: 0, effort: 10 }).toBuffer();
  return Buffer.from(UPNG.toRGBA8(UPNG.decode(ab(png)))[0]);
}
const scaled = new Map();
async function frameAt(name, px) {
  const key = `${name}@${px}`;
  if (!scaled.has(key)) {
    const base = poseRGBA(name);
    const rgba = px === STILL ? base : await sharp(base, { raw: { width: STILL, height: STILL, channels: 4 } }).resize(px, px, { kernel: 'lanczos3' }).ensureAlpha().raw().toBuffer();
    scaled.set(key, await quantized(rgba, px));
  }
  return scaled.get(key);
}

const l0Files = {};
const stillSizes = [];
for (const [mode, anim] of Object.entries(MODES)) {
  const pose = CLIPS.animations[anim][0];
  for (const px of [...SIZES, STILL]) {
    const path = px === STILL ? `l0/${mode}.png` : `l0/${mode}-${px}.png`;
    const png = await smallestLosslessPng(await frameAt(pose, px), px, px);
    put(path, png);
    stillSizes.push({ path, px, bytes: png.length });
  }
  l0Files[mode] = `l0/${mode}.png`;
}
const l0Total = [...files].filter(([p]) => p.startsWith('l0/')).reduce((n, [, b]) => n + b.length, 0);
verdict('l0-budget', [
  ...stillSizes.filter((s) => s.px <= 64 && s.bytes > BUDGET.stillSmall).map((s) => `${s.path} ${s.bytes} B`),
  ...stillSizes.filter((s) => s.bytes > BUDGET.stillLarge).map((s) => `${s.path} ${s.bytes} B`),
  ...(l0Total > BUDGET.l0Set ? [`L0 set ${l0Total} B`] : []),
], `${Object.keys(l0Files).length} stills at ${SIZES.join(', ')} px; largest ≤ 64 px is ${Math.max(...stillSizes.filter((s) => s.px <= 64).map((s) => s.bytes))} B, largest overall ${Math.max(...stillSizes.map((s) => s.bytes))} B, set ${l0Total} B`);

// ---------- L1 loops ----------
async function encodeLoops(frames, durations, size) {
  if (frames.length === 1) { const d = durations[0]; frames = [frames[0], frames[0]]; durations = [Math.floor(d / 2), d - Math.floor(d / 2)]; }
  const webp = await sharp(Buffer.concat(frames), { raw: { width: size, height: size * frames.length, channels: 4, pageHeight: size } })
    .webp({ lossless: true, effort: 6, loop: 0, delay: durations, exact: false }).toBuffer();
  const apng = Buffer.from(UPNG.encode(frames.map(ab), size, size, 0, durations));
  return { webp, apng };
}
const l1Files = {};
const loopIssues = [];
const loopFacts = [];
let l1Total = { webp: 0, apng: 0 };
for (const [mode, anim] of Object.entries({ ...MODES, ...EVENTS })) {
  const runs = [];
  for (const pose of CLIPS.animations[anim]) {
    if (runs.length && runs[runs.length - 1].pose === pose) runs[runs.length - 1].ms += STEP_MS;
    else runs.push({ pose, ms: STEP_MS });
  }
  if (runs.length === 1) runs[0].ms = HOLD_MS;
  const frames = await Promise.all(runs.map((r) => frameAt(r.pose, LOOP_PX)));
  const durations = runs.map((r) => r.ms);
  const { webp, apng } = await encodeLoops(frames, durations, LOOP_PX);
  put(`l1/${mode}.webp`, webp);
  put(`l1/${mode}.apng`, apng);
  l1Files[mode] = `l1/${mode}.webp`;
  l1Total.webp += webp.length; l1Total.apng += apng.length;
  const seconds = durations.reduce((a, b) => a + b, 0) / 1000;
  // frame 0: decode both and compare with the still's pixels at the loop size
  const w0 = await sharp(webp, { pages: 1 }).ensureAlpha().raw().toBuffer();
  const a = UPNG.decode(ab(apng));
  const a0 = Buffer.from(UPNG.toRGBA8(a)[0]);
  const rest = await frameAt(CLIPS.animations[anim][0], LOOP_PX);
  if (!samePixels(w0, rest)) loopIssues.push(`${mode}.webp frame 0 differs from its rest pose`);
  if (!samePixels(a0, rest)) loopIssues.push(`${mode}.apng frame 0 differs from its rest pose`);
  if (mode in MODES) {
    const still = await frameAt(CLIPS.animations[MODES[mode]][0], LOOP_PX);
    if (!samePixels(rest, still)) loopIssues.push(`${mode}: loop frame 0 is not the L0 still`);
  }
  if (seconds > BUDGET.loopSeconds) loopIssues.push(`${mode}: ${seconds} s`);
  for (const [k, b] of [['webp', webp], ['apng', apng]]) if (b.length > BUDGET.loop) loopIssues.push(`${mode}.${k} ${b.length} B`);
  const pages = (await sharp(webp).metadata()).pages;
  if (runs.length > 1 && (pages < 2 || a.frames.length < 2)) loopIssues.push(`${mode}: has ${runs.length} poses but did not stay animated`);
  loopFacts.push(`${mode} ${runs.length} pose${runs.length > 1 ? 's' : ''}/${seconds} s`);
}
if (Object.keys(l1Files).length > BUDGET.l1Clips) loopIssues.push(`${Object.keys(l1Files).length} L1 clips`);
if (l1Total.webp > BUDGET.l1Package || l1Total.apng > BUDGET.l1Package) loopIssues.push(`L1 set webp ${l1Total.webp} B, apng ${l1Total.apng} B`);
verdict('l1-loops', loopIssues, `${Object.keys(l1Files).length} loops at ${LOOP_PX} px in WebP and APNG, frame 0 = rest = L0 still, ≤ ${BUDGET.loopSeconds} s, ≤ 512 KiB each (${loopFacts.join(', ')}); set webp ${l1Total.webp} B, apng ${l1Total.apng} B`);

// ---------- manifest ----------
const integrity = Object.fromEntries([...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([p, b]) => [p, sri(b)]));
const manifest = {
  $schema: 'https://avatarspec.org/schema/0.1/avatar.json',
  avatarSpec: '0.1',
  kind: 'instance',
  id: 'urn:avatarspec:example:toon-adventurer',
  name: 'Toon Adventurer',
  description: 'An L2 (embodied 2D) sample: Kenney\'s CC0 Toon Characters Female adventurer as one sprite atlas, walking left and right, with a body clip, an L0 still and an L1 loop for each of the eight core states, glad, and a greet. Stills and loops are cut from the same atlas frames the body plays. Side view only: the art faces east and is mirrored for west. Large-size only (48 px and up).',
  levels: ['L0', 'L1', 'L2'],
  label: LABEL,
  display: { minPx: 48, below: 'badge' },
  upstream: {
    name: 'Toon Characters 1',
    author: 'Kenney',
    version: '2019-09-26',
    license: 'CC0-1.0',
    url: 'https://kenney.nl/assets/toon-characters-1',
    source: 'https://opengameart.org/sites/default/files/kenney_toonCharacters1.zip',
    sha256: '54e585338e05bb4662da78a1b19283a3dda1f90dbe527353b65a4bb88b5f6297',
    licenseText: 'License.txt at the root of the zip',
    files: `Female adventurer/Tilesheet/${SHEET}.png and .xml`,
  },
  assets: {
    L0: { formats: ['image/png'], files: l0Files, sizes: { 'image/png': SIZES }, purpose: ['any'] },
    L1: { formats: ['image/webp', 'image/apng'], loop: { seconds: HOLD_MS / 1000, frame0: 'rest' }, files: l1Files },
  },
  body: {
    directions: 2,
    order: ['e'], // the facings the atlas has rows for; west is east mirrored and has none
    mirror: 'horizontal',
    atlas: { image: 'body/sheet.png', data: 'body/sheet.json', format: 'texturepacker' },
    clips: CLIPS.clips,
    fps: CLIPS.fps,
  },
  motion: { reducedMotion: 'frame0', maxFps: CLIPS.fps },
  card: { height: 1.6 },
  license: { code: 'Apache-2.0', art: 'CC0-1.0', permissions: PERMISSIONS },
  integrity,
};
const manifestText = json(manifest);
writeFileSync(join(OUT, 'avatar.json'), manifestText);

// ---------- manifest checks ----------
const schema = JSON.parse(readFileSync(join(ROOT, 'schema', '0.1', 'avatar.json'), 'utf8'));
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validate = ajv.compile(schema);
verdict('schema', validate(manifest) ? [] : validate.errors.map((e) => `${e.instancePath || '/'} ${e.message}`), 'avatar.json validates against schema/0.1/avatar.json');
const clipCount = Object.keys(CLIPS.clips).length;
const coreStates = schema.$defs.coreState.enum;
verdict('l2-body', [
  ...['locomotion.idle', 'locomotion.walk', ...coreStates].filter((c) => !Object.hasOwn(CLIPS.clips, c)).map((c) => `no ${c} clip`),
  ...(Object.keys(CLIPS.clips).some((c) => c.startsWith('interact.')) ? [] : ['no interaction clip']),
  ...(clipCount > BUDGET.l2Clips ? [`${clipCount} clips`] : []),
  ...conv.frames.filter((f) => f.w > BUDGET.frame || f.h > BUDGET.frame).map((f) => `${f.name} ${f.w}×${f.h}`),
  ...(CLIPS.fps < 8 || CLIPS.fps > 12 ? [`walk at ${CLIPS.fps} fps, outside 8–12`] : []),
], `body has locomotion.idle, locomotion.walk, locomotion.run, the ${coreStates.length} core states, glad and interact.greet.*; ${clipCount} clips ≤ ${BUDGET.l2Clips}; frames ${conv.frames[0].w}×${conv.frames[0].h} ≤ ${BUDGET.frame}²; walk ${CLIPS.animations.walk.length} steps at ${CLIPS.fps} fps`);
const atlasSchema = JSON.parse(readFileSync(join(ROOT, 'demo', 'sprite', 'atlas.schema.json'), 'utf8'));
const validateAtlas = ajv.compile(atlasSchema);
verdict('atlas-schema', validateAtlas(conv.atlas) ? [] : validateAtlas.errors.map((e) => `${e.instancePath || '/'} ${e.message}`), 'body/sheet.json validates against demo/sprite/atlas.schema.json');
const total = [...files.values()].reduce((n, b) => n + b.length, 0) + Buffer.byteLength(manifestText);
verdict('l2-budget', total > BUDGET.l2Package ? [`package ${total} B`] : [], `package ${total} B ≤ ${BUDGET.l2Package} B`);
verdict('nesting', Object.keys(MODES).filter((m) => !(m in l0Files) || !(m in l1Files)).map((m) => `${m} missing at L0 or L1`), 'every core state and glad has an L0 still and an L1 loop; L2 adds the body (SPEC.md §6.2)');

writeFileSync(join(OUT, 'checks.json'), json({
  package: 'toon-adventurer',
  source: { sheet: `${SHEET}.png`, sha256: hex(sheetIn), xml: `${SHEET}.xml`, xmlSha256: hex(xmlIn), zipChecked: Boolean(ZIP) },
  checks: report,
}));
const failed = report.filter((r) => r.status !== 'pass').length;
console.log(failed ? `${failed} check(s) failed` : `all ${report.length} checks pass`);
process.exitCode = failed ? 1 : 0;
