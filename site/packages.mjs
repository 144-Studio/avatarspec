// Which files under packages/ the site publishes. packages/ is the sample packages repository, a git submodule, so
// what may leave it is a closed list, decided before anything is copied:
//   - PACKAGES.md, README.md, LICENCES.md and avatar-catalog.json at its root, and the .txt files of LICENSES/;
//   - the files of each package folder: a folder with an avatar.json, at the root or directly under a folder that
//     groups packages (a grouping folder's own files are not published).
// tools/, node_modules and every name starting with a dot (.git, .github) are never published. In a folder that is
// published, a symbolic link or a file type not listed here is a problem and fails the build: add a type to
// PACKAGE_TYPES when a package needs it.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';

const DOCUMENTS = new Set(['PACKAGES.md', 'README.md', 'LICENCES.md', 'avatar-catalog.json']);
const PACKAGE_TYPES = new Set(['.json', '.svg', '.png', '.apng', '.webp', '.md', '.vrm', '.vrma']); // exactly as written: .SVG is not .svg
const LICENCE_TYPES = new Set(['.txt']);

const neverPublished = (name) => name.startsWith('.') || name === 'node_modules';
const isFile = (p) => lstatSync(p, { throwIfNoEntry: false })?.isFile() === true;
const isFolder = (p) => lstatSync(p, { throwIfNoEntry: false })?.isDirectory() === true;

/** Every file under a published folder, or a problem for each entry that may not be published. */
function takeFolder(root, rel, types, isHeld, plan) {
  for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
    const p = `${rel}/${entry.name}`;
    if (neverPublished(entry.name) || isHeld(p)) continue;
    if (entry.isDirectory()) takeFolder(root, p, types, isHeld, plan);
    else if (!entry.isFile()) plan.problems.push(`${p}: ${entry.isSymbolicLink() ? 'a symbolic link' : 'not a regular file'}, which the site does not publish`);
    else if (!types.has(extname(entry.name))) plan.problems.push(`${p}: file type ${extname(entry.name) || '(none)'} is not one the site publishes from here`);
    else plan.files.push(p);
  }
}

/** The files of a LICENSES/ folder: licence texts only. */
export function planLicences(root, rel, isHeld) {
  const plan = { files: [], problems: [] };
  if (isFolder(join(root, rel))) takeFolder(root, rel, LICENCE_TYPES, isHeld, plan);
  return plan;
}

/** The repository paths to publish from packages/, and the problems that must fail the build. */
export function planPackages(root, isHeld) {
  const plan = { files: [], problems: [] };
  const base = join(root, 'packages');
  const isPackage = (rel) => isFolder(join(root, rel)) && isFile(join(root, rel, 'avatar.json'));
  const entries = isFolder(base) ? readdirSync(base, { withFileTypes: true }) : [];
  let packages = 0;
  const takePackage = (rel) => { packages += 1; takeFolder(root, rel, PACKAGE_TYPES, isHeld, plan); };
  for (const { name } of entries) {
    const p = `packages/${name}`;
    if (neverPublished(name) || name === 'tools' || isHeld(p)) continue;
    if (lstatSync(join(root, p)).isSymbolicLink()) plan.problems.push(`${p}: a symbolic link, which the site does not publish`);
    else if (DOCUMENTS.has(name) && isFile(join(root, p))) plan.files.push(p);
    else if (name === 'LICENSES') { const l = planLicences(root, p, isHeld); plan.files.push(...l.files); plan.problems.push(...l.problems); }
    else if (isPackage(p)) takePackage(p);
    else if (isFolder(join(root, p))) for (const child of readdirSync(join(root, p))) if (!neverPublished(child) && !isHeld(`${p}/${child}`) && isPackage(`${p}/${child}`)) takePackage(`${p}/${child}`);
  }
  if (packages === 0) plan.problems.push('packages/ is empty: check out the submodule (git submodule update --init) and build again');
  return plan;
}

/**
 * Samples that have left their package, kept at the addresses they were published at: `site/frozen/packages/…` holds
 * them, at the same paths. A file here never changes, and a package may not put another file at its address.
 */
export const FROZEN = 'site/frozen';
/**
 * Every version of the avatar tool in cli/versions.json as { from, to }: the current one from cli/, and earlier ones from
 * site/frozen/cli/. Throws when one is missing or isn't the file that was recorded, so a published address never changes.
 */
export function toolVersions(root) {
  const current = /^\/\/ Avatar Spec tool (\d+\.\d+\.\d+)\./m.exec(readFileSync(join(root, 'cli/avatar.mjs'), 'utf8'))?.[1];
  const recorded = JSON.parse(readFileSync(join(root, 'cli/versions.json'), 'utf8'));
  if (!Object.hasOwn(recorded, current)) throw new Error(`cli/versions.json has no version ${current}: run npm run build:cli`);
  return Object.entries(recorded).map(([version, hash]) => {
    const to = `cli/avatar-${version}.mjs`, from = version === current ? 'cli/avatar.mjs' : `${FROZEN}/${to}`;
    if (!isFile(join(root, from))) throw new Error(`${from} is missing: copy version ${version} of cli/avatar.mjs there, so its address keeps working`);
    if (createHash('sha256').update(readFileSync(join(root, from))).digest('hex') !== hash) throw new Error(`${from} is not the file recorded for version ${version} in cli/versions.json`);
    return { from, to };
  });
}
export function planFrozen(root) {
  const plan = { files: [], problems: [] };
  if (!isFolder(join(root, FROZEN, 'packages'))) return plan;
  takeFolder(join(root, FROZEN), 'packages', PACKAGE_TYPES, () => false, plan);
  for (const p of plan.files) {
    if (!/^packages\/(?:[\w-]+\/){1,2}samples\//.test(p)) plan.problems.push(`${FROZEN}/${p}: not a sample of a package`);
    else if (lstatSync(join(root, p), { throwIfNoEntry: false }) && !(isFile(join(root, p)) && readFileSync(join(root, p)).equals(readFileSync(join(root, FROZEN, p))))) plan.problems.push(`${p}: differs from the file published at this address before (${FROZEN}/)`);
  }
  return plan;
}

/** Whether a repository path is held back (config HOLD): an exact file, or anything under an entry ending in `/`. */
export function isHeld(path, hold) {
  return hold.some((h) => (h.endsWith('/') ? `${path}/`.startsWith(h) : path === h));
}
