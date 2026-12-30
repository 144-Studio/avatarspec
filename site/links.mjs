// Where a repository file lands on the site, and how a link between two repository files is rewritten for it.
// The rules are in site/config.mjs. Nothing is written here, so any page builder can use it.

import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { COPY, COPY_FILES, GUIDES, HOLD, LISTINGS, MOUNTS, PAGES, SITE, folderUrl } from './config.mjs';
import { isHeld, planFrozen, planLicences, planPackages } from './packages.mjs';

/**
 * A repository file set as a page. It must be a regular file at its own path: a symbolic link, to it or on the way
 * to it, could bring in a file from outside the repository.
 */
export function readDocument(root, p) {
  const file = join(root, p);
  if (posix.normalize(p) !== p || p.startsWith('../') || realpathSync(file) !== join(realpathSync(root), p) || !lstatSync(file).isFile()) throw new Error(`${p}: not a regular file in the repository, so the site does not publish it`);
  return readFileSync(file, 'utf8');
}

/** Whether a document may link to an address: the web, an email address, or somewhere on this site. */
function isAllowed(href) {
  if (/^\s|[\u0000-\u001f\\]|^\/\//.test(href)) return false;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(href)?.[1].toLowerCase();
  return !scheme || ['https', 'http', 'mailto'].includes(scheme);
}

/** The site's link rules for the checkout at `root`. `planProblems` lists files the site must not publish. */
export function createLinks(root) {
  const pageByFile = new Map([...PAGES, ...GUIDES].filter((p) => existsSync(join(root, p.file))).map((p) => [p.file, p]));
  const held = { has: (p) => isHeld(p, HOLD) };
  // What leaves packages/ and the LICENSES/ folders is a closed list, decided before anything is written (site/packages.mjs).
  const packagesPlan = planPackages(root, held.has);
  const licencesPlan = planLicences(root, 'LICENSES', held.has);
  const planned = new Set([...packagesPlan.files, ...licencesPlan.files]);
  const inPlannedFolder = (p) => ['packages', 'LICENSES'].some((dir) => p === dir || p.startsWith(`${dir}/`));
  const planProblems = [...packagesPlan.problems, ...licencesPlan.problems, ...planFrozen(root).problems];
  const isServedFile = (p) => {
    if (held.has(p)) return false;
    if (inPlannedFolder(p)) return planned.has(p);
    if (COPY_FILES.includes(p)) return true;
    return COPY.some((dir) => p.startsWith(`${dir}/`)) && existsSync(join(root, p)) && statSync(join(root, p)).isFile();
  };
  // Whether a mounted folder holds a demo page the site sets. A folder HOLD keeps back has none, so nothing links to it.
  const hasDemo = (dir) => !held.has(dir) && existsSync(join(root, dir, 'index.html'));
  // The site path of a served repository file, after MOUNTS ("demo/x.js" → "/gallery/x.js").
  const mountOf = (p) => MOUNTS.find((m) => p === m.from || p.startsWith(`${m.from}/`));
  const urlFor = (p) => {
    const m = mountOf(p);
    return m ? `/${m.to}${p.slice(m.from.length)}` : `/${p}`;
  };
  const dirPage = (p) => {
    const d = p.replace(/\/$/, '');
    const m = mountOf(d);
    if (m && (d === m.from || hasDemo(d))) return `${urlFor(d)}/`;
    const page = PAGES.find((x) => x.file.startsWith(`${d}/`) && x.path === `/${d}/`);
    if (page) return page.path;
    if (LISTINGS.includes(d)) return folderUrl(d);
    // A package has a page of its own, and a folder of packages is the gallery.
    if (planned.has(`${d}/avatar.json`)) return `/${d}/`;
    if (d === 'packages' || [...planned].some((f) => f.startsWith(`${d}/`) && d.startsWith('packages/') && f.endsWith('/avatar.json'))) return '/gallery/';
    return null;
  };

  // Map a link found in a repository file to a site URL. Anything not on the site goes to the source repository.
  function siteHref(href, fromFile) {
    if (!isAllowed(href)) throw new Error(`${fromFile}: ${JSON.stringify(href.slice(0, 80))} is not an address a document may link to`);
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return href;
    if (href.startsWith('#')) return href;
    // Already a site path. It passes through as written, and the check fails the build if nothing is served there.
    if (href.startsWith('/')) return href;
    const [raw, frag = ''] = href.split('#');
    const hash = frag ? `#${frag}` : '';
    const isDir = raw.endsWith('/');
    let p = posix.normalize(posix.join(posix.dirname(fromFile), raw));
    if (p.startsWith('..')) return href;
    p = p.replace(/\/$/, '');
    if (p === 'LICENSE') return `/license/${hash}`;
    if (pageByFile.has(p)) return pageByFile.get(p).path + hash;
    if (!isDir && isServedFile(p)) return `${urlFor(p)}${hash}`;
    const asDir = dirPage(p);
    if (asDir && (isDir || (existsSync(join(root, p)) && statSync(join(root, p)).isDirectory()))) return asDir + hash;
    return sourceHref(p) + hash;
  }

  /** A document as plain Markdown to serve on its own: every link, outside code, is a full address. */
  function plainMarkdown(source, fromFile) {
    const full = (href) => {
      const to = siteHref(href, fromFile);
      return to.startsWith('/') ? SITE.origin + to : to;
    };
    return source.split(/(^```[\s\S]*?^```$)/m).map((part, i) => (i % 2 ? part : part.replace(/\]\(([^()\s]+)\)/g, (all, href) => `](${full(href)})`))).join('');
  }

  // The address of a repository file or folder on GitHub. With SITE.packagesSource set, packages/ is a submodule, and
  // GitHub serves its files only under its own repository.
  function sourceHref(p) {
    const kind = existsSync(join(root, p)) && statSync(join(root, p)).isDirectory() ? 'tree' : 'blob';
    if (SITE.packagesSource && p.startsWith('packages/')) return `${SITE.packagesSource}/${kind}/main/${p.slice('packages/'.length)}`;
    return `${SITE.source}/${kind}/main/${p}`;
  }

  /** The served files and folders in a repository folder, for a listing: name, address, and size in bytes for a file. */
  function listFolder(dir) {
    const rows = [];
    for (const name of readdirSync(join(root, dir)).filter((n) => !n.startsWith('.')).sort()) {
      const p = `${dir}/${name}`;
      const info = statSync(join(root, p));
      if (!info.isDirectory()) {
        if (isServedFile(p) && !name.endsWith('.md')) rows.push({ name, href: urlFor(p), size: info.size });
        continue;
      }
      const href = dirPage(p) ?? (existsSync(join(root, p, 'index.json')) && isServedFile(`${p}/index.json`) ? `${urlFor(p)}/index.json` : null);
      if (href) rows.push({ name: `${name}/`, href });
    }
    return rows;
  }

  return { held, planned, planProblems, inPlannedFolder, isServedFile, hasDemo, urlFor, dirPage, siteHref, plainMarkdown, sourceHref, listFolder };
}

/**
 * A listing's size column: "folder", or bytes or kilobytes.
 * @param {{ size?: number }} row
 */
export const sizeLabel = ({ size }) => (size === undefined ? 'folder' : size < 1024 ? `${size} B` : size < 1024 ** 2 ? `${(size / 1024).toFixed(1)} KB` : `${(size / 1024 ** 2).toFixed(1)} MB`);
