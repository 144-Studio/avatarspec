// Checks a built site: every local link and fragment resolves, no inline script or style, nothing unpublishable.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, posix, relative } from 'node:path';
import { isHeld } from './packages.mjs';
import { walk } from './paths.mjs';

// Words that must never ship: chat and agent ids, local paths. Names to keep out (people, other work) go one per
// line in site/walls.local.txt, which is not committed, so the list itself is never published.
const LOCAL_WALLS = new URL('./walls.local.txt', import.meta.url);
const WALLS = [
  ...(existsSync(LOCAL_WALLS) ? readFileSync(LOCAL_WALLS, 'utf8').split('\n').map((w) => w.trim()).filter(Boolean)
    .map((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')) : []),
  /dork:chat/i, /\bchat [0-9a-f]{8}-/i, /\.dork\//i, /\/Users\//, /\/home\/[a-z]/,
  // A ULID (agent and chat ids), other than the made-up one the stream example uses.
  /\b(?!01J9Z3K8QW4V6X2M7N5P0R1T8A\b)(?=[0-9A-Z]*[A-Z])[0-7][0-9A-HJKMNP-TV-Z]{25}\b/,
];

/** packages/ is a submodule: a checkout without it holds no package, and a site without packages must not ship. */
export function checkPackages(dir) {
  const found = existsSync(dir) && readdirSync(dir).some((name) => existsSync(join(dir, name, 'avatar.json')));
  return found ? null : 'packages/ is empty: check out the submodule (git submodule update --init) and build again';
}

// The repository's files as GitHub will show them: what git tracks, plus new files not ignored. Not the disk, which
// also holds ignored files and, on some systems, forgives a wrong letter case. Without git (a build from an
// unpacked archive) the disk is all there is.
function repoTree(root) {
  let files, from = 'git';
  try {
    files = execFileSync('git', ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\0').filter((p) => p && existsSync(join(root, p)));
  } catch {
    from = 'the disk';
    files = readdirSync(root, { recursive: true }).map((p) => p.split('\\').join('/'))
      .filter((p) => !/(^|\/)(node_modules|\.git)(\/|$)/.test(p) && statSync(join(root, p)).isFile());
  }
  const dirs = new Set(['']);
  for (const p of files) for (let d = posix.dirname(p); d !== '.'; d = posix.dirname(d)) dirs.add(d);
  return { files: new Set(files), dirs, from };
}

/** Every file under a HOLD entry, spelled exactly as on disk; empty when the entry matches nothing. */
function heldFiles(entry, root) {
  const parts = entry.replace(/\/$/, '').split('/');
  let dir = root;
  for (const [i, part] of parts.entries()) {
    if (!statSync(dir).isDirectory() || !readdirSync(dir).includes(part)) return [];
    dir = join(dir, part);
    if (i === parts.length - 1 && statSync(dir).isDirectory() !== entry.endsWith('/')) return [];
  }
  return entry.endsWith('/') ? walk(dir) : [dir];
}

/** Nothing held may reach the built site: every HOLD entry must match something in the repository, no built file
 *  may sit under a held folder, and no built file may have the content of a held one, wherever it sits
 *  (the site may write its own page at a held path, as it does for demo/index.html). A mounted folder is held at the
 *  address `mounts` serves it from as well as at its repository path. */
export function checkHeld(dist, hold, root, mounts = []) {
  const problems = [];
  const sha256 = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
  const content = new Map();
  for (const entry of hold) {
    const files = heldFiles(entry, root);
    if (!files.length) problems.push(`HOLD entry ${entry} matches nothing in the repository`);
    for (const f of files) content.set(sha256(f), relative(root, f).split('\\').join('/'));
  }
  const folders = hold.filter((h) => h.endsWith('/'));
  for (const f of walk(dist)) {
    const p = relative(dist, f).split('\\').join('/');
    // The repository paths this file may have come from: its own, and the one behind a mount.
    const sources = [p, ...mounts.filter((m) => p.startsWith(`${m.to}/`)).map((m) => m.from + p.slice(m.to.length))];
    if (sources.some((s) => isHeld(s, folders))) { problems.push(`/${p}: held (config HOLD) but in the build`); continue; }
    const from = content.get(sha256(f));
    if (from) problems.push(`/${p}: has the content of ${from}, which is held (config HOLD)`);
  }
  return problems;
}

// `repos` pairs each repository's web address with its checkout: a link to its blob/main/… or tree/main/… must name a
// file or folder that exists there. Links to any other host are not checked.
// `ownPolicy` holds the pages with a policy header of their own (site/join.mjs). They may have inline scripts and
// styles, which site/policy.mjs checks against that header. Everything else here still applies to them.
export function checkSite(dist, repos, { ownPolicy = new Set() } = {}) {
  const problems = [];
  const trees = repos.map(({ source, root }) => ({ source, tree: repoTree(root) }));
  console.log(`site: links to source files are checked against ${trees.map(({ source, tree }) => `${tree.from} (${source.split('/').pop()})`).join(' and ')}`);
  const repoLink = (ref) => {
    const repo = trees.find(({ source }) => ref.toLowerCase().startsWith(`${source.toLowerCase()}/`));
    const m = repo && /^(blob|tree)\/main(?:\/([^?#]*))?(?:[?#]|$)/.exec(ref.slice(repo.source.length + 1));
    return m && { tree: repo.tree, kind: m[1], path: decodeURIComponent(m[2] ?? '').replace(/\/$/, '') };
  };
  const files = walk(dist);
  for (const e of readdirSync(dist, { recursive: true, withFileTypes: true })) if (e.isSymbolicLink()) problems.push(`${join(e.parentPath, e.name)}: a symbolic link, which the site does not publish`);
  const noPackages = checkPackages(join(dist, 'packages'));
  if (noPackages) problems.push(noPackages);
  const ids = new Map();
  const htmlFiles = files.filter((f) => f.endsWith('.html'));
  const urlOf = (f) => `/${relative(dist, f).split('\\').join('/')}`;
  for (const f of htmlFiles) {
    const html = readFileSync(f, 'utf8');
    ids.set(urlOf(f), new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])));
  }
  const resolveTarget = (url) => {
    const clean = decodeURIComponent(url);
    const p = join(dist, clean);
    // A folder with a dot in its last segment is served without the slash (config folderUrl); the slash form redirects.
    if (/\.\w+\/$/.test(clean)) return null;
    if (/\.\w+$/.test(clean) && existsSync(join(p, 'index.html'))) return `${clean}/index.html`;
    if (clean.endsWith('/')) return existsSync(join(p, 'index.html')) ? `${clean}index.html` : null;
    if (existsSync(p) && statSync(p).isFile()) return clean;
    return null;
  };
  for (const f of htmlFiles) {
    const html = readFileSync(f, 'utf8');
    const here = urlOf(f);
    const canonical = /<link rel="canonical" href="([^"]+)"/.exec(html);
    if (canonical && resolveTarget(new URL(canonical[1]).pathname) !== here) problems.push(`${here}: canonical address ${canonical[1]} is not where this page is served`);
    if (!ownPolicy.has(here)) {
      if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(html)) problems.push(`${here}: inline <script>`);
      if (/<style[\s>]/i.test(html)) problems.push(`${here}: <style> element`);
      if (/\sstyle="/i.test(html)) problems.push(`${here}: style attribute`);
    }
    if (/\son[a-z]+="/i.test(html)) problems.push(`${here}: inline event handler`);
    const refs = [...html.matchAll(/<[a-z][a-z0-9-]*\s[^>]*>/gi)].flatMap((tag) => [...tag[0].matchAll(/\s(?:href|src)="([^"]+)"/g)].map((m) => m[1]));
    for (const raw of refs) {
      const ref = raw.replace(/&amp;/g, '&');
      const inRepo = repoLink(ref);
      if (inRepo && !(inRepo.kind === 'blob' ? inRepo.tree.files : inRepo.tree.dirs).has(inRepo.path)) {
        problems.push(`${here}: no such ${inRepo.kind === 'blob' ? 'file' : 'folder'} in the repository: ${ref}`);
      }
      if (/^[a-z][a-z0-9+.-]*:/i.test(ref) || ref.startsWith('//')) continue;
      const [path, frag] = ref.split('#');
      let target;
      if (path === '') target = here;
      else {
        const abs = path.startsWith('/') ? path : posix.join(posix.dirname(here), path) + (path.endsWith('/') ? '/' : '');
        target = resolveTarget(abs);
        if (!target) { problems.push(`${here}: broken link ${ref}`); continue; }
      }
      if (frag && target.endsWith('.html') && !ids.get(target)?.has(decodeURIComponent(frag))) {
        problems.push(`${here}: missing fragment ${ref}`);
      }
    }
  }
  for (const f of files) {
    if (!/\.(html|md|json|txt|js|mjs|css|svg|sse|xml)$/.test(f)) continue;
    const text = readFileSync(f, 'utf8');
    for (const re of WALLS) {
      const m = re.exec(text);
      if (m) problems.push(`${urlOf(f)}: walls match ${re} near "${text.slice(Math.max(0, m.index - 30), m.index + 40).replace(/\s+/g, ' ')}"`);
    }
  }
  return problems;
}
