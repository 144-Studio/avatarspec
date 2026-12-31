// Checks one avatar folder against Avatar Spec 0.1. It only reads: it runs nothing from the avatar, follows no symbolic
// links and uses no network. The rules are the conformance runner's own (conformance/rules.mjs) and the manifest schema.
import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { motion, schema } from '../../conformance/manifest-schema.mjs';
import {
  BUDGET, FORMAT_EXT, PACKAGE_DOC, READ_LIMIT, averageRate, burstRate, definitionProblems, diskTree, extOf, fileReferences, frameLimit, has, hostMotionProblems, isObj, kb,
  mouthFile, mouthProblems, rasterFacts, safePath, siblingWith, sriEntries, svgProblems, sweepTree, templateRule,
} from '../../conformance/rules.mjs';
import { placeOf, shapeProblems } from './shape.mjs';
import { clean, closest, inWords, listed, quote } from './text.mjs';

export const MANIFEST_LIMIT = 1_000_000; // bytes of avatar.json
const MAX_FILES = 50_000;
const MAX_DEPTH = 32; // folders inside folders
const MAX_LISTED = 200; // problems, and warnings, in one result; `counts` has the real numbers
const MAX_BYTES = 1024 ** 3;
const MAX_IMPLIED = 20_000; // files × sizes one manifest may ask for
const MAX_PER_STATE = 50; // files one state may name
const MAX_INDEXES = 64_000_000; // bytes of index.json files read to look for stills
const MAX_GUESSES = 50, MAX_COMPARED = 500; // "Did you mean" for this many names, against this many files

const STATES = schema.$defs.coreState.enum;
const NAMES = [...STATES, ...schema.$defs.coreMood.enum, ...schema.$defs.coreEvent.enum];
const EXTENSION = new RegExp(schema.$defs.extensionValue.pattern, 'u');
export const COMPUTER_FILES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);

/** A folder the checker can't start on, with what to try. */
export class CannotCheck extends Error {
  constructor(message, fix) { super(message); this.fix = fix; }
}

// What to do about a problem the shared rules report, by the words they use. The first that fits is taken.
const ADVICE = [
  [/<script>|event handler/, 'no scripts and no on… attributes', 'Remove it. A picture may not run code.', '§7.4'],
  [/SMIL/, 'no animation elements', 'Remove it. A still avatar doesn’t need it; an animated one uses CSS in a <style> element.', '§7.4'],
  [/<foreignObject>|XHTML/, 'only SVG shapes', 'Draw it with SVG shapes instead.', '§7.4'],
  [/@import|url\(|fragment|loads a file|xml-stylesheet/, 'nothing loaded from another file or address', 'Put what it needs inside this SVG, and point to it with #its-id.', '§7.4'],
  [/embedded picture|includes another file/, 'only shapes, or a small PNG or JPEG inside the file', 'Draw it with SVG shapes, or embed it as PNG.', '§7.4'],
  [/can’t be drawn|took longer/, 'a picture the converter can draw', 'Make the drawing simpler, and export it again as plain SVG.', '§7.4'],
  [/well-formed|cannot be screened|DOCTYPE|entity|UTF-8|not screened/, 'plain SVG that is well-formed XML in UTF-8', 'Export the picture again as plain SVG.', '§7.4'],
  [/is a symbolic link|neither a file nor a folder/, 'only real files', 'Put a copy of the file here in its place.', '§7.1'],
  [/SVG .* over 128 KB/, 'at most 128 KB', 'Simplify the drawing, or remove hidden layers and embedded pictures.', '§8.4'],
  [/still .* over 20 KB/, 'at most 20 KB for a picture up to 64 px wide', 'Compress the PNG, or use fewer colors.', '§8.4'],
  [/still .* over 100 KB/, 'at most 100 KB for a picture over 64 px wide', 'Compress the PNG, or use fewer colors.', '§8.4'],
  [/core states .* over 512 KB/, 'at most 512 KB for the eight states together, per format', 'Make the largest pictures smaller.', '§8.4'],
  [/loop .* over 512 KiB/, 'at most 512 KiB for a loop', 'Use fewer frames or colors, or a smaller picture.', '§8.4'],
  [/loop canvas .* over 512 px/, 'at most 512 px on a side for a loop', 'Export the loop again at 512 px or smaller.', '§8.4'],
  [/loop lasts .* over 5 s/, 'at most 5 seconds for one pass', 'Use fewer frames, or show each one for less time.', '§7.4'],
  [/loop runs at/, 'at most 30 frames a second, or 60 when the loop is 128 px or smaller', 'Use fewer frames, and show each one for longer.', '§8.4'],
  [/frames of this loop/, 'an animated WebP or APNG with its frames in it', 'Export the loop again.', '§7.4'],
  [/its name says/, 'a square picture of the size in its name', 'Make the PNG again at that size, or rename it.', '§7.4'],
  [/over 2048 px/, 'at most 2048 px on a side', 'Make the picture smaller.', '§8.4'],
  [/L0 still is animated/, 'a picture that doesn’t move', 'Use one frame here. Moving pictures go under assets.L1.', '§6.1'],
  [/its bytes are|bytes are not|cannot read its|is not a format/, 'a picture in the format its name says', 'Export the picture again in that format.', '§7.4'],
  [/over |no download cap/, 'files within the size limits', 'Make the files smaller.', '§8.4'],
  [/sha256 does not match|is missing|does not list|lists no file/, 'an index that matches the files', 'Make the index again from the files.', '§7.3'],
];
/** `own` is false when the message repeats text from the avatar, which is then shown in quotes. */
function fromRule(id, at, text, own = false) {
  const [, expected, fix, rule] = ADVICE.find(([re]) => re.test(text)) ?? [null, 'a file or value that fits the rule', 'Change it to fit.', '§7'];
  return { id, at, problem: own ? `${text[0].toUpperCase()}${text.slice(1)}.` : `This breaks a rule: ${quote(text, 200)}.`, expected, fix, rule };
}
/** A picture that `build` or `preview` won't use. */
export function pictureFinding(path, text) {
  if (text === 'is not square') return { id: 'not-square', at: quote(path), problem: 'This picture isn’t square.', expected: 'a square canvas', fix: 'Give the <svg> a square viewBox, such as viewBox="0 0 128 128", with no width and height.', rule: '§7.4' };
  const own = /^(?:contains|is|can’t|took) /.test(text);
  return fromRule('picture', quote(path), own ? `this picture ${text}` : text, own);
}
/** A rule's message starts with the file it is about, when there is one. */
function splitFile(text, files) {
  for (let at = text.indexOf(': '); at > 0; at = text.indexOf(': ', at + 1)) if (files.has(text.slice(0, at))) return [text.slice(0, at), text.slice(at + 2)];
  return ['avatar.json', text];
}

/** Lines and columns count from 1. The parser's own message quotes the file, so it isn't repeated. */
export function parseManifest(text) {
  try {
    return { value: JSON.parse(text) };
  } catch (e) {
    const at = Number(/at position (\d+)/.exec(e.message)?.[1] ?? NaN);
    const before = Number.isNaN(at) ? null : text.slice(0, at).split('\n');
    return { where: before ? `line ${before.length}, column ${before.at(-1).length + 1}` : null };
  }
}

/** The real path of a folder given on the command line. */
export function openFolder(folder) {
  let root;
  try { root = realpathSync(folder); } catch { throw new CannotCheck(`There is no folder at ${quote(folder)}.`, 'Give the path of the folder that holds avatar.json.'); }
  if (!lstatSync(root).isDirectory()) throw new CannotCheck(`${quote(folder)} is a file.`, 'Give the folder that holds avatar.json, not a file in it.');
  return root;
}
/** Every file in the folder, within the limits. */
export function readTree(root) {
  let tree;
  try { tree = diskTree(root, [], MAX_FILES, MAX_DEPTH); } catch (e) {
    if (e.code !== 'TOO_MANY_FILES' && e.code !== 'TOO_DEEP') throw e;
    throw new CannotCheck(e.code === 'TOO_DEEP' ? `This folder has folders more than ${MAX_DEPTH} deep.` : `This folder holds more than ${MAX_FILES} files.`, 'Is it the right folder? An avatar’s folder holds only its own files.');
  }
  if ([...tree.files.values()].reduce((n, f) => n + f.size, 0) > MAX_BYTES) throw new CannotCheck('This folder holds more than 1 GB.', 'Is it the right folder? A whole still avatar is a few megabytes at most.');
  return tree;
}

/**
 * Checks the avatar in `folder`. Returns { conforms, counts, errors, warnings, notChecked }, where an error or a warning is
 * { id, at, problem, expected, fix, rule }. Throws CannotCheck when there is no avatar to check.
 */
export function checkFolder(folder) {
  const root = openFolder(folder);
  const entries = readdirSync(root, { withFileTypes: true });
  if (!entries.some((e) => e.name === 'avatar.json')) {
    const inside = entries.filter((e) => e.isDirectory() && safeHas(join(root, e.name))).map((e) => quote(e.name));
    const near = entries.map((e) => e.name).find((n) => /\.json$/i.test(n) && closest(n, ['avatar.json']));
    throw new CannotCheck(`There is no avatar.json in ${quote(folder)}.`,
      inside.length ? `Check one of the folders in it: ${listed(inside)}.` : near ? `Rename ${quote(near)} to "avatar.json".` : 'Every avatar has an avatar.json that describes it. “Make an avatar” shows one: https://avatarspec.org/docs/authors.md');
  }

  const errors = [], warnings = [];
  const error = (id, at, problem, expected, fix, rule) => errors.push({ id, at, problem, expected, fix, rule });
  const warn = (id, at, problem, expected, fix, rule) => warnings.push({ id, at, problem, expected, fix, rule });
  const done = (m) => finish(m, errors, warnings);

  let tree = readTree(root);
  const inner = [...tree.files.keys()].filter((f) => f.endsWith('/avatar.json')).map((f) => f.slice(0, -'avatar.json'.length));
  if (inner.length) {
    const own = (p) => !inner.some((d) => p.startsWith(d));
    tree = { files: new Map([...tree.files].filter(([p]) => own(p))), links: tree.links.filter(own), others: tree.others.filter(own) };
    warn('avatar-inside', quote(inner[0]), `${inner.length === 1 ? 'This folder has' : `${inner.length} folders inside have`} an avatar.json of its own, so it counts as another avatar and wasn’t checked.`, 'one avatar per folder', 'Check it on its own.', '§7.1');
  }
  const { files } = tree;

  // ---- avatar.json
  const file = files.get('avatar.json');
  if (!file) { error('manifest-file', 'avatar.json', 'avatar.json isn’t a regular file.', 'a real file, not a link', 'Put the file itself here.', '§7.1'); return done(null); }
  if (file.size > MANIFEST_LIMIT) { error('manifest-size', 'avatar.json', `avatar.json is ${kb(file.size)}.`, `at most ${kb(MANIFEST_LIMIT)}`, 'Keep pictures in files of their own.', '§7.1'); return done(null); }
  const { value: m, where } = parseManifest(file.read().toString('utf8'));
  if (m === undefined) { error('manifest-json', where ? `avatar.json, ${where}` : 'avatar.json', 'This isn’t valid JSON.', 'JSON, with straight quotes, no comments and no comma after the last item', 'Look just before this place for a missing comma, quote or bracket.', '§7.1'); return done(null); }
  if (!isObj(m)) { error('manifest-json', 'avatar.json', 'avatar.json doesn’t hold an object.', 'one object, { … }', 'Start the file with { and end it with }.', '§7.1'); return done(null); }

  const seen = new Set();
  for (const p of shapeProblems(schema, m)) {
    const at = `avatar.json, ${placeOf(p.path)}`;
    if (seen.has(at + p.problem)) continue;
    seen.add(at + p.problem);
    error('manifest-schema', at, p.problem, p.expected, p.fix, p.path[0] === 'assets' ? '§7.4' : '§7.2');
  }
  let guesses = MAX_GUESSES;
  for (const k of Object.keys(m)) {
    if (guesses <= 0) break;
    if (has(schema.properties, k) || k.startsWith('$') || k.includes(':')) continue;
    guesses -= 1;
    const near = closest(k, Object.keys(schema.properties).filter((x) => !has(m, x)));
    if (near) warn('unknown-member', `avatar.json, ${placeOf([k])}`, `Apps ignore ${quote(k)}: the specification has no such member.`, quote(near), `Did you mean ${quote(near)}?`, '§7.2');
  }

  // ---- how many files avatar.json names, before anything reads them
  const sets = Object.values(isObj(m.assets) ? m.assets : {}).filter(isObj);
  const implied = sets.reduce((n, s) => n + Object.values(isObj(s.files) ? s.files : {}).flat().length * (1 + [s.sizes?.['image/png'] ?? []].flat().length), 0);
  const most = Math.max(0, ...STATES.map((s) => [m.assets?.L0?.files?.[s] ?? []].flat().length));
  // These are this tool's limits, not the specification's, so there is no result rather than a problem.
  if (implied > MAX_IMPLIED) throw new CannotCheck(`avatar.json asks for ${implied} files, and this tool reads at most ${MAX_IMPLIED}.`, 'List fewer files or sizes.');
  if (most > MAX_PER_STATE) throw new CannotCheck(`One state names ${most} files, and this tool reads at most ${MAX_PER_STATE}.`, 'List fewer files for each state.');

  // ---- the files avatar.json names
  const refs = fileReferences(m).filter((r) => r.file && safePath(root, r.path));
  const missing = new Map();
  for (const r of refs) if (!files.has(r.path) && !missing.has(r.path)) missing.set(r.path, r.where);
  const lower = new Map([...files.keys()].map((f) => [f.toLowerCase(), f]));
  const compared = [...files.keys()].slice(0, MAX_COMPARED);
  guesses = MAX_GUESSES;
  for (const [path, at] of missing) {
    const sized = extOf(path) === '.png' && [512, 64].map((px) => siblingWith(path, `-${px}.png`)).find((p) => files.has(p));
    const other = lower.get(path.toLowerCase()) ?? (!sized && guesses-- > 0 ? closest(path, compared) : null);
    error('file-missing', `avatar.json, ${clean(at, 120)}`, `${quote(path)} isn’t in this folder.`, 'the name of a file that is here, with the same capital letters',
      other ? `Did you mean ${quote(other)}?` : sized ? `Keep the name, and add a copy of ${quote(sized)} under it. 0.1 needs a real file for every name here.` : 'Add the file, or take its name out.', '§7.4');
  }

  states(m, files, root, error, warn);
  const stillUnknown = m.kind === 'generator' && generatorStill(m, files, warn) === null;
  hashes(m, files, root, error, warn);
  svgs(m, files, error);
  if (isObj(m.renderer) && has(m.renderer, 'hostMotion')) {
    const core = new Set(NAMES);
    for (const p of hostMotionProblems(m.renderer.hostMotion, new Set(Object.keys(motion.hostMoves)), (v) => core.has(v) || EXTENSION.test(v))) error('host-motion', 'avatar.json, renderer.hostMotion', `This breaks a rule: ${quote(p, 200)}.`, `moves from ${Object.keys(motion.hostMoves).join(', ')}`, 'Use one of these moves.', '§7.3');
  }

  // ---- every file in the folder, and its size
  let r;
  try { r = sweepTree(m, tree, root, new Set(STATES), new Set(schema.$defs.coreEvent.enum)); } catch { error('files', 'avatar.json', 'The folder’s files couldn’t be matched to avatar.json.', 'the forms in “Make an avatar”', 'Fix the other problems, then check again.', '§7'); }
  if (r) {
    const elsewhere = typeof m.urls?.index === 'string' && !/\/packages\/[^/]+\//.test(m.urls.index);
    for (const text of r.links) errors.push(fromRule('not-a-file', quote(text.replace(/ is (a symbolic link|neither).*$/s, '')), text));
    if (!elsewhere) {
      for (const text of r.index) { const [at, words] = splitFile(text, files); errors.push(fromRule('index', at === 'avatar.json' ? at : quote(at), words)); }
      for (const text of r.orphans) {
        const path = text.replace(/ is reached by nothing in avatar\.json.*$/s, '');
        error('extra-file', quote(path), 'Nothing in avatar.json uses this file.', 'only the avatar’s own files, and a README or LICENSE',
          COMPUTER_FILES.has(path.split('/').pop()) ? 'Delete it. Your computer made it.' : 'Name it in avatar.json, or move it out of this folder.', '§7.4');
      }
    }
    loops(m, files, root, r.loops, error, warn);
    for (const text of r.budget) {
      // A file that nothing uses has been reported already, and so has an SVG too big to read.
      const [at, words] = splitFile(text, files);
      errors.push(fromRule('size-limit', at === 'avatar.json' ? at : quote(at), words, at !== 'avatar.json' || /^assets\.L[01](\.small)?: /.test(words)));
    }
    return finish(m, errors, warnings, elsewhere, stillUnknown);
  }
  return finish(m, errors, warnings, false, stillUnknown);
}

const safeHas = (dir) => { try { return lstatSync(join(dir, 'avatar.json')).isFile(); } catch { return false; } };

/** The eight states, their labels, and the PNG and other files the set promises. */
function states(m, files, root, error, warn) {
  if (isObj(m.label)) {
    const none = STATES.filter((s) => !has(m.label, s));
    if (none.includes('idle')) error('label-missing', 'avatar.json, label.idle', 'There is no label for idle.', 'a label for idle, which the other states fall back to', 'Add "idle": "{name}".', '§7.2');
    else if (none.length) warn('label-missing', 'avatar.json, label', `There is no label for ${none.join(', ')}. Screen readers will say the idle label.`, 'a label for each of the eight states', `Add one for each, such as "${none[0]}": "{name}, ${none[0]}".`, '§7.2');
  }
  const set = isObj(m.assets) ? m.assets.L0 : null;
  if (!isObj(set) || !isObj(set.files)) return;
  const named = Object.entries(set.files).map(([mode, v]) => [mode, [v].flat().filter((p) => safePath(root, p))]);
  const at = 'avatar.json, assets.L0.files';
  // A state whose name is mistyped is reported once, by its name.
  const meant = new Set(Object.keys(set.files).filter((k) => !NAMES.includes(k)).map((k) => closest(k, NAMES)));
  const none = STATES.filter((s) => !has(set.files, s) && !meant.has(s));
  if (none.includes('idle')) error('state-missing', at, 'There is no picture for idle.', 'at least idle, which the other states fall back to', 'Add "idle" with its file.', '§6.1');
  else if (none.length && m.kind !== 'generator') warn('state-missing', at, `There is no picture for ${inWords(none)}. Apps will show the idle picture.`, 'one picture for each of the eight states', 'Draw the missing ones, and add them here.', '§6.1');
  for (const [mode] of named) {
    if (NAMES.includes(mode) || EXTENSION.test(mode)) continue;
    const near = closest(mode, NAMES);
    if (/^[a-z][a-z0-9-]*$/.test(mode)) warn('unknown-state', `avatar.json, ${placeOf(['assets', 'L0', 'files', mode])}`, `${quote(mode)} isn’t a state, mood or event, so apps never show it.`, `one of ${NAMES.join(', ')}`, near ? `Did you mean ${quote(near)}?` : 'Use one of these names, or remove it.', '§3.1');
  }

  // Two states with one picture: the same file, or files with the same bytes.
  const byPicture = new Map(), hashOf = new Map();
  for (const [mode, paths] of named) for (const p of STATES.includes(mode) ? paths : []) {
    const f = files.get(p);
    if (!f || f.size > READ_LIMIT) continue;
    const id = hashOf.get(p) ?? createHash('sha256').update(f.read()).digest('hex');
    hashOf.set(p, id);
    byPicture.set(id, (byPicture.get(id) ?? new Set()).add(mode));
  }
  for (const modes of byPicture.values()) if (modes.size > 1) warn('same-picture', at, `${[...modes].join(', ')} ${modes.size === 2 ? 'both' : 'all'} show the same picture, so nobody can tell them apart.`, 'a different picture for each state', 'Draw a different picture for each.', '§7.2');

  // What `formats` and `sizes` promise. In 0.1 a promise that isn't kept is a warning, not a failure.
  const formats = [set.formats ?? []].flat().filter((f) => typeof f === 'string' && has(FORMAT_EXT, f));
  const sizes = [set.sizes?.['image/png'] ?? []].flat().filter(Number.isInteger).slice(0, 100);
  const lost = new Set(), noFormat = new Map(), tooFew = new Set();
  let anyPng = false, vectorOnly = false;
  for (const [mode, paths] of named) for (const p of paths) {
    if (!files.has(p)) continue; // reported as missing
    const pngs = [...new Set([p, siblingWith(p, '.png'), ...sizes.map((px) => siblingWith(p, `-${px}.png`))])].filter((q) => extOf(q) === '.png');
    const here = pngs.filter((q) => files.has(q));
    if (here.length) anyPng = true;
    for (const px of sizes) if (!files.has(siblingWith(p, `-${px}.png`))) lost.add(siblingWith(p, `-${px}.png`));
    for (const f of formats) {
      const has1 = f === 'image/png' ? here.length > 0 || sizes.length > 0 : files.has(siblingWith(p, FORMAT_EXT[f])) || (f === 'image/jpeg' && files.has(siblingWith(p, '.jpeg')));
      if (!has1) noFormat.set(f, (noFormat.get(f) ?? new Set()).add(siblingWith(p, FORMAT_EXT[f])));
    }
    const vector = formats.includes('image/svg+xml') && files.has(siblingWith(p, '.svg'));
    if (vector && here.length === 0) vectorOnly = true;
    if (!vector && STATES.includes(mode)) {
      const px = new Set(here.map((q) => rasterFacts(files.get(q).head())?.width));
      if (!px.has(64) || !px.has(512)) tooFew.add(mode);
    }
  }
  if (lost.size) warn('png-missing', 'avatar.json, assets.L0.sizes', `${lost.size === 1 ? 'A listed PNG isn’t' : `${lost.size} listed PNGs aren’t`} here: ${listed([...lost].map((x) => quote(x)))}.`, 'a file for every size you list', 'Make the PNGs, or take the sizes you don’t have out of the list.', '§7.4');
  for (const [f, paths] of noFormat) warn('format-missing', 'avatar.json, assets.L0.formats', `The list has ${quote(f)}, but ${listed([...paths].map((x) => quote(x)))} ${paths.size === 1 ? 'isn’t' : 'aren’t'} here.`, 'a file for every format you list', 'Make the files, or take the format out of the list. Keep "image/png", which 0.1 requires.', '§7.4');
  if (vectorOnly && !anyPng) warn('svg-only', 'avatar.json, assets.L0', 'This avatar has no PNG. Some apps can’t show SVG, so they may show nothing.', 'PNGs at 64 and 512 px beside each SVG', 'Make them, and list both sizes under "sizes".', '§7.9');
  if (tooFew.size) error('png-sizes', 'avatar.json, assets.L0', `There is no PNG at both 64 and 512 px for ${[...tooFew].join(', ')}, and no SVG.`, 'a PNG at 64 px and at 512 px for each state, or an SVG', 'Make idle-64.png and idle-512.png, and so on, and list both sizes under "sizes". Add a copy named idle.png, and name that one in "files".', '§6.1');
}

/** The loops of an avatar that says it is animated. sweepTree holds each one to the limits; these are about the set. */
function loops(m, files, root, found, error, warn) {
  const names = (list) => listed(list.map((l) => quote(l.rel)));
  if (Array.isArray(m.levels) && m.levels.includes('L1')) {
    const set = isObj(m.assets) && isObj(m.assets.L1) && isObj(m.assets.L1.files) ? m.assets.L1.files : {};
    const gone = Object.values(set).flat().some((p) => safePath(root, p) && !files.has(p)); // reported as missing
    const broken = Object.values(set).flat().some((p) => typeof p === 'string' && ['.webp', '.apng'].some((x) => files.has(siblingWith(p, x)))); // reported by the limits
    if (!found.length && !gone && !broken) {
      const say = ['loops-missing', 'avatar.json, levels', 'The list has "L1", which is for moving pictures, but there is no animated WebP or APNG here.', 'an animated WebP or APNG for each of the eight states', 'Add the loops under assets.L1, or take "L1" out of the list.', '§6.1'];
      if (m.kind === 'instance') error(...say);
      else if (isObj(m.renderer) && m.renderer.type === 'module') warn(...say);
    } else if (m.kind === 'instance' && !gone && found.length) {
      const none = STATES.filter((s) => !found.some((l) => l.modes.has(s)));
      // An app at L0 shows the state's own still. Without one, the state falls back to idle (§7.4).
      const stills = isObj(m.assets) && isObj(m.assets.L0) && isObj(m.assets.L0.files) ? m.assets.L0.files : {};
      const drawn = none.filter((s) => [stills[s] ?? []].flat().some((p) => files.has(p))), bare = none.filter((s) => !drawn.includes(s));
      const badged = bare.filter((s) => ['needs-you', 'error', 'offline'].includes(s));
      const say = [];
      if (drawn.length) say.push(`There is no loop for ${inWords(drawn)}. Apps can show ${drawn.length === 1 ? 'its still picture' : 'their still pictures'} instead.`);
      if (bare.length) say.push(`There is no loop for ${inWords(bare)}.${bare.includes('idle') ? '' : ` Apps will show idle instead${badged.length ? `, with their own badge for ${inWords(badged)}` : ''}.`}`);
      if (none.length) warn('loop-missing', 'avatar.json, assets.L1.files', say.join(' '), 'one loop for each of the eight states', 'Make the missing ones, and add them here.', '§6.1');
    }
  }
  if (found.length && found.every((l) => l.ms && l.ms.length < 2)) warn('loops-still', 'avatar.json, assets.L1', 'None of the loops here move: each one has a single frame.', 'loops with more than one frame, at least for the states that move', 'Export them again with all their frames, or take "L1" out of levels.', '§6.1');
  const lasting = (l) => [...l.modes].some((x) => NAMES.includes(x) && !schema.$defs.coreEvent.enum.includes(x));
  const ends = found.filter((l) => l.ms?.length > 1 && l.plays > 0 && lasting(l));
  if (ends.length) warn('loop-stops', 'avatar.json, assets.L1.files', `${ends.length === 1 ? 'A loop stops' : `${ends.length} loops stop`} by ${ends.length === 1 ? 'itself' : 'themselves'}: ${names(ends)}.`, 'a loop for a state or a mood that repeats without end', 'Export it again with a loop count of 0, which means forever.', '§7.4');
  // One that is too fast as a whole is a problem already.
  const bursts = found.filter((l) => l.ms && burstRate(l.ms, frameLimit(l.side)) && !averageRate(l.ms, frameLimit(l.side)));
  if (bursts.length) warn('loop-burst', 'avatar.json, assets.L1.files', `${bursts.length === 1 ? 'A loop has a part that runs' : `${bursts.length} loops have a part that runs`} too fast: ${names(bursts)}.`, 'at most 30 frames in any second, or 60 when the loop is 128 px or smaller', 'Use fewer frames there, and show each one for longer.', '§8.4');
}

/** Whether a generator has a picture for apps that can't run its renderer: true, false after a warning, or null if unknown. */
function generatorStill(m, files, warn) {
  if ([m.assets?.L0?.files?.idle ?? []].flat().length) return true;
  const none = (problem) => {
    warn('generator-still', 'avatar.json', `${problem} An app that can’t run its renderer has nothing of yours to show.`, 'an idle still under assets.L0, or one listed in the index.json of each avatar', 'Add an "idle" still under assets.L0. We plan to require it in version 0.2.', '§7.3');
    return false;
  };
  const { L0, index } = isObj(m.urls) ? m.urls : {};
  if (typeof L0 !== 'string' || typeof index !== 'string') return none('This generator has no still picture.');
  // The indexes of single avatars, in any folder here. One that lists avatars has no `files`.
  const found = [];
  let read = 0;
  for (const [path, f] of files) {
    if (basename(path) !== 'index.json' || f.size > MANIFEST_LIMIT) continue;
    if ((read += f.size) > MAX_INDEXES) return null;
    let idx;
    try { idx = JSON.parse(f.read().toString('utf8')); } catch { continue; }
    if (isObj(idx?.files)) found.push(Object.keys(idx.files));
  }
  const address = L0.replace(/[?#].*$/s, '');
  if (!address.includes('{mode}')) return null; // it can't say which file is idle
  if (!found.length) return /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(index) ? null : none('This generator has no still picture.');
  // The idle still's name as an index lists it: its path from the folder of the index.
  const beside = `${dirname(index)}/`, inFolder = address.startsWith(beside);
  const fits = templateRule((inFolder ? address.slice(beside.length) : basename(address)).replaceAll('{mode}', 'idle'));
  const without = found.filter((names) => !names.some((n) => fits(inFolder ? n : basename(n)))).length;
  if (!without) return true;
  return none(without === found.length ? 'This generator has no still picture.' : `${without} of this generator’s ${found.length} sample avatars list no idle still.`);
}

/** Every declared hash against its file, and the files without one. */
function hashes(m, files, root, error, warn) {
  const covered = new Set();
  for (const e of sriEntries(m, schema.properties)) {
    const at = `avatar.json, ${e.where === 'renderer.integrity' ? e.where : placeOf(['integrity', e.file])}`;
    const want = typeof e.value === 'string' ? /^sha(256|384|512)-([A-Za-z0-9+/]+)={0,2}$/.exec(e.value) : null;
    if (e.file !== null) covered.add(e.file);
    if (!want || !safePath(root, e.file)) continue; // the schema check or the path rule reports it
    const f = files.get(e.file);
    if (!f || f.size > READ_LIMIT) continue; // reported as missing, or by its size
    const real = createHash(`sha${want[1]}`).update(f.read()).digest('base64');
    if (real.replace(/=+$/, '') !== want[2]) error('hash', at, `This hash doesn’t match ${quote(e.file)}. The file changed after the hash was made, or the hash is wrong.`, `"sha${want[1]}-${real}"`, 'If the file is right, write this hash in its place. Make the hashes last, after every other change.', '§7.4');
  }
  const bare = [...files.keys()].filter((p) => !covered.has(p) && (p.includes('/') || !PACKAGE_DOC.test(p)) && !COMPUTER_FILES.has(p.split('/').pop()));
  if (bare.length && !has(m, 'urls')) warn('hash-missing', 'avatar.json, integrity', `${bare.length === 1 ? 'A file has' : `${bare.length} files have`} no hash: ${listed(bare.map((x) => quote(x)))}.`, 'a hash for every file except avatar.json', 'Add them. “Make an avatar” shows how: https://avatarspec.org/docs/authors.md', '§7.4');
}

/** The SVG content rule, over every SVG, style definition and mouth file. */
function svgs(m, files, error) {
  const report = (path, problems) => {
    for (const x of new Set(problems)) {
      const own = x.startsWith('contains ');
      const f = fromRule('svg-content', quote(path), own ? `it ${x}` : x, own);
      error(f.id, f.at, f.problem, f.expected, f.fix, f.rule);
    }
  };
  for (const [path, f] of files) {
    if (extOf(path) !== '.svg' || f.size > BUDGET.svg) continue;
    const text = f.read().toString('utf8');
    if (!/<(?:[\w.-]+:)?svg[\s>/]/.test(text)) error('svg-content', quote(path), 'There is no <svg> element in this file.', 'an SVG picture', 'Export the picture again as SVG.', '§7.4');
    report(path, svgProblems(text));
  }
  const parsed = (path, limit) => {
    const f = typeof path === 'string' ? files.get(path) : null;
    if (!f || f.size > limit) return null;
    try { return JSON.parse(f.read().toString('utf8')); } catch { error('file-json', quote(path), 'This isn’t valid JSON.', 'a JSON file', 'Make the file again.', '§7.3'); return null; }
  };
  const definition = isObj(m.renderer) ? parsed(m.renderer.definition, READ_LIMIT) : null;
  if (definition) report(m.renderer.definition, definitionProblems(definition));
  const mouth = parsed(mouthFile(m), BUDGET.mouth);
  if (isObj(mouth)) report(mouthFile(m), mouthProblems(mouth));
}

/** Findings with every text made safe to print. */
export const tidy = (list) => list.slice(0, MAX_LISTED).map((f) => ({ id: f.id, at: clean(f.at, 600), problem: clean(f.problem, 1200), expected: clean(f.expected, 300), fix: clean(f.fix, 300), rule: `SPEC.md ${f.rule}` }));

/** The result, with every text from the avatar made safe to print, and what a person still has to look at. */
function finish(m, errors, warnings, samplesElsewhere = false, stillUnknown = false) {
  const levels = isObj(m) && Array.isArray(m.levels) ? m.levels : [];
  const notChecked = [
    'Whether the states look different, and fit what they mean. Open every picture at 16, 24, 64 and 512 px, on a light and a dark background.',
    'Whether every picture opens and shows what you meant.',
  ];
  if (levels.includes('L1')) notChecked.push(`Movement: ${m.kind === 'generator' ? 'whether every state has a loop, ' : ''}whether loops are smooth, and how often they flash.`);
  if (levels.includes('L2')) notChecked.push('The 2D body: its clips, its directions and how it moves.');
  if (levels.includes('L3')) notChecked.push('The 3D model: its skeleton, its clips and how it moves.');
  if (isObj(m) && m.kind === 'generator') notChecked.push('What the generator draws for other names.');
  if (stillUnknown) notChecked.push('Whether each of the generator’s avatars has an idle still. Its index.json files aren’t here, or don’t show it.');
  if (samplesElsewhere) notChecked.push('The files at the generator’s own address, and extra files in this folder.');
  return { conforms: errors.length === 0, counts: { errors: errors.length, warnings: warnings.length }, errors: tidy(errors), warnings: tidy(warnings), notChecked };
}
