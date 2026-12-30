// `new` copies the starter. `build` makes the PNGs, the lists and the hashes of a still avatar from its SVGs.
import { createHash, randomUUID } from 'node:crypto';
import { basename, dirname, resolve } from 'node:path';
import { lstatSync, realpathSync } from 'node:fs';
import { schema } from '../../conformance/manifest-schema.mjs';
import { FORMAT_EXT, PACKAGE_DOC, extOf, has, isObj, safePath, siblingWith } from '../../conformance/rules.mjs';
import { CannotCheck, checkFolder, COMPUTER_FILES, openFolder, parseManifest, pictureFinding, readTree, MANIFEST_LIMIT } from './check.mjs';
import { ConvertError, GET_CONVERTER, OutOfTime, findConverter, startConverter } from './converter.mjs';
import { makeFolder, writeInto } from './disk.mjs';
import { pictureProblems } from './picture.mjs';
import { starter } from './starter.mjs';
import { clean, listed, quote } from './text.mjs';

const CORE = schema.$defs.coreState.enum;
const MUST_SIZES = [64, 512]; // px; build always makes both
const START_SIZES = [64, 128, 512];
const MAX_SIZES = 12, MAX_PICTURES = 100;

/** avatar.json for a new avatar with these states. The license is for its maker to choose. */
function firstManifest(name, states) {
  return {
    $schema: 'https://avatarspec.org/schema/0.1/avatar.json',
    avatarSpec: '0.1',
    kind: 'instance',
    id: `urn:uuid:${randomUUID()}`,
    name,
    levels: ['L0'],
    label: Object.fromEntries(CORE.map((s) => [s, s === 'idle' ? '{name}' : `{name}, ${s === 'needs-you' ? 'needs you' : s}`])),
    assets: { L0: { formats: ['image/svg+xml', 'image/png'], sizes: { 'image/png': START_SIZES }, files: Object.fromEntries(states.map((s) => [s, `${s}.svg`])) } },
    license: { code: 'TBD', art: 'TBD' },
  };
}
const nameFrom = (folder) => { const words = clean(basename(folder), 60).replace(/[-_\s]+/g, ' ').trim(); return words ? words[0].toUpperCase() + words.slice(1) : 'Avatar'; };
const asFile = (m) => Buffer.from(`${JSON.stringify(m, null, 2)}\n`);

/** Makes `folder` with the starter in it. */
export function newFolder(folder) {
  const path = resolve(folder);
  let parent;
  try { parent = realpathSync(dirname(path)); } catch { throw new CannotCheck(`There is no folder at ${quote(dirname(path), 200)}.`, 'Make it first, or choose another place.'); }
  if (!lstatSync(parent).isDirectory()) throw new CannotCheck(`${quote(dirname(path), 200)} isn’t a folder.`, 'Choose another place.');
  try { makeFolder(path); } catch (e) {
    if (e.code === 'EEXIST') throw new CannotCheck(`${quote(folder, 200)} is already there, so nothing was changed.`, 'Choose a name that isn’t used yet.');
    throw e;
  }
  const root = realpathSync(path);
  for (const [state, svg] of Object.entries(starter)) writeInto(root, `${state}.svg`, Buffer.from(svg));
  writeInto(root, 'avatar.json', asFile(firstManifest(nameFrom(path), CORE)));
  return { files: [...CORE.map((s) => `${s}.svg`), 'avatar.json'] };
}

/**
 * Builds the still avatar in `folder`: a PNG of every SVG at every size, then `formats`, `sizes` and `integrity` in
 * avatar.json. Without an avatar.json it starts one from idle.svg, listening.svg and so on. All pictures are checked and
 * drawn before the first file is written. Returns { made, started, notes, result }, where result is checkFolder's; or
 * { refused } with findings, when a picture can't be used and nothing was changed.
 */
export function buildFolder(folder, { converter } = {}) {
  const root = openFolder(folder);
  const tree = readTree(root);
  const { files } = tree;
  if (tree.links.length) throw new CannotCheck(`This folder has a symbolic link: ${quote(tree.links[0])}. Nothing was changed.`, 'Put a copy of the file in its place.');
  if ([...files.keys()].some((f) => f.endsWith('/avatar.json'))) throw new CannotCheck('This folder has other avatars inside it. Nothing was changed.', 'Build one avatar’s folder at a time.');

  let m;
  const started = !files.has('avatar.json');
  if (started) {
    const states = CORE.filter((s) => files.has(`${s}.svg`));
    if (!states.includes('idle')) throw new CannotCheck(`There is no avatar.json in ${quote(folder, 200)}, and no idle.svg to start one from.`, `Name your pictures ${CORE.map((s) => `${s}.svg`).join(', ')}.`);
    m = firstManifest(nameFrom(root), states);
  } else {
    const file = files.get('avatar.json');
    m = file.size > MANIFEST_LIMIT ? undefined : parseManifest(file.read().toString('utf8')).value;
    if (!isObj(m) || !isObj(m.assets) || !isObj(m.assets.L0) || !isObj(m.assets.L0.files)) throw new CannotCheck('avatar.json can’t be read, or has no assets.L0.files. Nothing was changed.', 'Run check on this folder. It says what to fix.');
    if (m.kind === 'generator' || has(m, 'urls')) throw new CannotCheck('This avatar is a generator. Nothing was changed.', 'build only makes avatars of one character.');
  }

  const set = m.assets.L0;
  const named = [...new Set(Object.values(set.files).flat())];
  const refused = [];
  for (const p of named) if (!safePath(root, p) || !files.has(p)) refused.push({ id: 'file-missing', at: 'avatar.json, assets.L0.files', problem: `${quote(p)} isn’t in this folder.`, expected: 'the name of a file that is here', fix: 'Add the file, or take its name out.', rule: '§7.4' });
  const svgs = named.filter((p) => files.has(p) && extOf(p) === '.svg');
  if (svgs.length > MAX_PICTURES) throw new CannotCheck(`avatar.json names ${svgs.length} SVGs, over ${MAX_PICTURES}. Nothing was changed.`, 'List fewer pictures.');
  const bytes = new Map();
  for (const p of svgs) {
    const f = files.get(p);
    const problems = pictureProblems(f.size > 1e6 ? Buffer.alloc(1e6) : f.read());
    if (problems.length) refused.push(...problems.map((x) => pictureFinding(p, x)));
    else bytes.set(p, f.read());
  }
  if (refused.length) return { refused };

  const notes = [], out = new Map();
  if (svgs.length) {
    const listedSizes = [isObj(set.sizes) ? set.sizes['image/png'] ?? [] : []].flat().filter((n) => Number.isInteger(n) && n > 0 && n <= 2048);
    const sizes = [...new Set([...MUST_SIZES, ...listedSizes])].sort((a, b) => a - b);
    if (sizes.length > MAX_SIZES) throw new CannotCheck(`avatar.json lists ${sizes.length} PNG sizes, over ${MAX_SIZES}. Nothing was changed.`, 'List fewer sizes.');
    const tool = converter ?? open(root);
    try {
      if (tool.old) notes.push('This computer’s rsvg-convert has a known security bug that a newer version fixes. Update it before you build pictures from someone you don’t trust.');
      for (const p of svgs) for (const px of sizes) {
        try { out.set(siblingWith(p, `-${px}.png`), tool.toPng(bytes.get(p), px)); } catch (e) {
          if (e instanceof OutOfTime) throw new CannotCheck(`Making the PNGs ${e.message}. Nothing was changed.`, 'Make the SVGs simpler, or list fewer pictures or sizes.');
          if (!(e instanceof ConvertError)) throw e;
          return { refused: [pictureFinding(p, e.message)] };
        }
      }
    } finally { tool.close(); }
    set.formats = [...new Set([...[set.formats ?? []].flat(), 'image/svg+xml', 'image/png'])].filter((f) => has(FORMAT_EXT, f));
    set.sizes = { ...(isObj(set.sizes) ? set.sizes : {}), 'image/png': sizes };
  } else notes.push('No SVG is listed, so no PNG was made. Only the hashes were.');

  const content = (p) => out.get(p) ?? files.get(p).read();
  const hashed = [...new Set([...files.keys(), ...out.keys()])].filter((p) => p !== 'avatar.json' && (p.includes('/') || !PACKAGE_DOC.test(p)) && !COMPUTER_FILES.has(p.split('/').pop())).sort();
  m.integrity = Object.fromEntries(hashed.map((p) => [p, `sha256-${createHash('sha256').update(content(p)).digest('base64')}`]));
  out.set('avatar.json', asFile(m)); // last, so it never names a file that isn't there yet

  const made = [];
  for (const [p, b] of out) if (!files.has(p) || !files.get(p).read().equals(b)) { writeInto(root, p, b); made.push(p); }
  if (isObj(m.license) && [m.license.code, m.license.art].includes('TBD')) notes.push('The license in avatar.json says "TBD". Choose one before you share the avatar, such as "CC0-1.0" for the art.');
  return { made, started, notes, result: checkFolder(folder) };
}

function open(root) {
  const file = findConverter(root);
  if (!file) throw new CannotCheck('Making PNGs needs rsvg-convert, and this computer doesn’t have it. Nothing was changed.', GET_CONVERTER);
  return startConverter(file);
}

/** What `new` and `build` did, in words. */
export const madeText = (made) => (made.length ? `Wrote ${made.length} file${made.length === 1 ? '' : 's'}: ${listed(made.map((x) => quote(x)), 6)}.` : 'Everything was up to date, so nothing was written.');
