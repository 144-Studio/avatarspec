// Reads packages/avatar-catalog.json for the gallery and the package pages, and stops the build on anything a page can't show.
// The catalog is written by the packages repository's own script. Its text can come from outside authors, so nothing here
// is trusted: addresses must match a strict pattern, and every word is escaped where it is put in a page.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const FILE = 'packages/avatar-catalog.json';
const PART = /^[a-z0-9][a-z0-9-]*$/; // one folder of a slug
// A folder may also be a version, for redrawn samples: samples/0.3.0/
const PICTURE = /^(?:(?:[a-z0-9][a-z0-9-]*|\d+\.\d+\.\d+)\/)*[a-z0-9][a-z0-9.-]*\.(?:png|svg|webp|apng)$/;
const COLOUR = /^#[0-9a-f]{6}$/i;
const NAME_MAX = 64;
const SUMMARY_MAX = 120;

const isSlug = (s) => typeof s === 'string' && s.split('/').length <= 2 && s.split('/').every((p) => PART.test(p));

/** What is wrong with one entry: nothing, or a reason for each thing a page could not show. */
export function entryProblems(entry, words, fileExists) {
  if (!isSlug(entry?.slug)) return [`an entry's slug is ${JSON.stringify(entry?.slug)}, which is not a package folder`];
  const problems = [];
  const bad = (what) => problems.push(`${entry.slug}: ${what}`);
  if (typeof entry.name !== 'string' || !entry.name.trim() || entry.name.length > NAME_MAX) bad(`its name must be 1 to ${NAME_MAX} characters`);
  if (entry.summary !== undefined && (typeof entry.summary !== 'string' || !entry.summary.trim() || entry.summary.length > SUMMARY_MAX)) bad(`its summary must be 1 to ${SUMMARY_MAX} characters`);
  if (!Object.hasOwn(words.formats, entry.format)) bad(`no words for the format ${JSON.stringify(entry.format)} in site/gallery/words.json`);
  if (!Array.isArray(entry.capabilities)) bad('no list of capabilities');
  else for (const c of entry.capabilities) if (!Object.hasOwn(words.capabilities, c)) bad(`no words for the capability ${JSON.stringify(c)} in site/gallery/words.json`);
  for (const s of [entry.states ?? [], entry.moods ?? []].flat()) if (!Object.hasOwn(words.states, s)) bad(`no words for the state ${JSON.stringify(s)} in site/gallery/words.json`);
  for (const key of ['stage', 'ground']) if (entry[key] !== undefined && !COLOUR.test(entry[key])) bad(`${key} is not a colour like #rrggbb`);
  const { base, still, loop } = entry.preview ?? {};
  if (typeof base !== 'string' || !base.startsWith(`${entry.slug}/`) || !base.endsWith('/')) bad('its pictures are not in its own folder');
  else {
    if (!still?.idle) bad('no still picture for idle');
    for (const file of [...Object.values(still ?? {}), ...Object.values(loop ?? {})]) {
      if (typeof file !== 'string' || !PICTURE.test(`${base}${file}`)) bad(`${JSON.stringify(file)} is not a picture's address`);
      else if (!fileExists(`packages/${base}${file}`)) bad(`${base}${file} is listed but does not exist`);
    }
  }
  return problems;
}

/** The catalog's packages in its own order, or an error that names every problem. */
export function readCatalog(root, words) {
  const { packages } = JSON.parse(readFileSync(join(root, FILE), 'utf8'));
  if (!Array.isArray(packages) || !packages.length) throw new Error(`${FILE}: no packages`);
  const problems = packages.flatMap((p) => entryProblems(p, words, (f) => existsSync(join(root, f))));
  const slugs = packages.map((p) => p.slug);
  for (const s of new Set(slugs.filter((s, i) => slugs.indexOf(s) !== i))) problems.push(`${s}: listed twice`);
  if (problems.length) throw new Error(`${FILE}: ${problems.length} problem(s)\n${problems.map((p) => `  ${p}`).join('\n')}`);
  return packages;
}

/** The address of one of a package's pictures, or null when it has none for that state or mood. */
export const picture = (p, kind, mode) => (p.preview[kind]?.[mode] ? `/packages/${p.preview.base}${p.preview[kind][mode]}` : null);

/**
 * The same picture as a drawing that is sharp at any size, where the package has one beside it; otherwise the picture.
 * @param {(path: string) => boolean} fileExists
 */
export function sharp(p, mode, fileExists) {
  const still = picture(p, 'still', mode), drawing = still?.replace(/(?:-\d+)?\.png$/, '.svg');
  return drawing && fileExists(drawing.slice(1)) ? drawing : still;
}

/**
 * One rule per package that names a colour: its own page, its card and every link to it share it. The first rule keeps a tile
 * without one from taking the colour of the page it is on. */
export const stageCss = (packages) => '[data-pack] { --stage: initial; }\n' + packages.map((p) => [p.slug, p.stage ?? p.ground]).filter(([, c]) => c).map(([slug, c]) => `[data-pack="${slug}"] { --stage: ${c}; }\n`).join('');
