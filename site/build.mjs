// Builds the Avatar Spec site into site/dist from the repository's own files.
// Usage: npm run build:site. No runtime framework: static HTML, one stylesheet, and the component's own JS.

import { readFileSync, writeFileSync, mkdirSync, renameSync, rmSync, cpSync, readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, join, posix, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked, Renderer } from 'marked';

const SITE_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(SITE_DIR);
// The site is built in DIST and moved to OUT once every check passes, so site/dist is always a whole, checked
// build or absent. The last build goes first, before the configuration loads, so a mistake there leaves none either.
const OUT = join(SITE_DIR, 'dist');
const DIST = join(SITE_DIR, 'dist.partial');
for (const d of [OUT, DIST]) rmSync(d, { recursive: true, force: true });
process.on('exit', (code) => { if (code) for (const d of [OUT, DIST]) rmSync(d, { recursive: true, force: true }); });

const { SITE, PAGES, SECTIONS, MOUNTS, REDIRECTS, FOOTER, COPY, COPY_FILES, HOLD, LISTINGS, folderUrl, RAW_MD, NAV, CSP, HEADERS, ADDRESS_FILES } = await import('./config.mjs');
const { checkSite, checkHeld, isHeld } = await import('./check.mjs');
const { checkAddresses, collect, count, merge } = await import('./addresses.mjs');
const { checkSeo } = await import('./seo.mjs');
const { planLicences, planPackages } = await import('./packages.mjs');
const { copyVendor } = await import('../tools/3d/copy-vendor.mjs');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

// "0.1.0-draft.3" → "0.1 · draft 3"
const VERSION = (() => {
  const m = /^(\d+)\.(\d+)\.\d+(?:-draft\.(\d+))?/.exec(pkg.version);
  return m ? `${m[1]}.${m[2]}${m[3] ? ` · draft ${m[3]}` : ''}` : pkg.version;
})();

const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const built = new Set(); // every page written, for sitemap.xml
const write = (sitePath, body, url = sitePath) => {
  if (sitePath.endsWith('/')) built.add(url);
  const file = join(DIST, sitePath.endsWith('/') ? `${sitePath}index.html` : sitePath);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
};

// ---------- what is served, and where a repository path lands on the site ----------

const pageByFile = new Map(PAGES.map((p) => [p.file, p]));
const held = { has: (p) => isHeld(p, HOLD) };
// What leaves packages/ and the LICENSES/ folders is a closed list, decided before anything is written (site/packages.mjs).
const packagesPlan = planPackages(ROOT, held.has);
const licencesPlan = planLicences(ROOT, 'LICENSES', held.has);
const planned = new Set([...packagesPlan.files, ...licencesPlan.files]);
const inPlannedFolder = (p) => ['packages', 'LICENSES'].some((dir) => p === dir || p.startsWith(`${dir}/`));
const planProblems = [...packagesPlan.problems, ...licencesPlan.problems];
if (planProblems.length) {
  console.error(`site: ${planProblems.length} problem(s)`);
  for (const x of planProblems) console.error(`  ${x}`);
  process.exit(1);
}
const isServedFile = (p) => {
  if (held.has(p)) return false;
  if (inPlannedFolder(p)) return planned.has(p);
  if (COPY_FILES.includes(p)) return true;
  return COPY.some((dir) => p.startsWith(`${dir}/`)) && existsSync(join(ROOT, p)) && statSync(join(ROOT, p)).isFile();
};
// Whether a mounted folder holds a demo page the site sets. A folder HOLD keeps back has none, so nothing links to it.
const hasDemo = (dir) => !held.has(dir) && existsSync(join(ROOT, dir, 'index.html'));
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
  if (d === 'packages') return '/packages/';
  return null;
};

// Map a link found in a repository file to a site URL. Anything not on the site goes to the source repository.
function siteHref(href, fromFile) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return href;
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
  if (asDir && (isDir || (existsSync(join(ROOT, p)) && statSync(join(ROOT, p)).isDirectory()))) return asDir + hash;
  return sourceHref(p) + hash;
}

// The address of a repository file or folder on GitHub. With SITE.packagesSource set, packages/ is a submodule, and
// GitHub serves its files only under its own repository.
function sourceHref(p) {
  const kind = existsSync(join(ROOT, p)) && statSync(join(ROOT, p)).isDirectory() ? 'tree' : 'blob';
  if (SITE.packagesSource && p.startsWith('packages/')) return `${SITE.packagesSource}/${kind}/main/${p.slice('packages/'.length)}`;
  return `${SITE.source}/${kind}/main/${p}`;
}

// ---------- markdown ----------

const slug = (text) => text.toLowerCase()
  .replace(/<[^>]+>/g, '')
  .replace(/&[a-z]+;|&#\d+;/g, '')
  .replace(/[^a-z0-9\s.-]/g, '')
  .trim()
  .replace(/[\s.]+/g, '-')
  .replace(/-+/g, '-')
  .replace(/^-|-$/g, '');

function renderMarkdown(source, fromFile) {
  const headings = [];
  const used = new Set();
  const numbered = new Map();
  const renderer = new Renderer();
  renderer.heading = function ({ tokens, depth }) {
    const inner = this.parser.parseInline(tokens);
    const plain = inner.replace(/<[^>]+>/g, '');
    let id = slug(plain) || 'section';
    while (used.has(id)) id += '-1';
    used.add(id);
    const num = /^(?:Appendix\s+)?([A-Z]|\d+(?:\.\d+)*)\.?\s/.exec(plain.replace(/&amp;/g, '&'));
    if (num) numbered.set(num[1], id);
    headings.push({ depth, id, html: inner });
    const anchor = depth > 1 ? `<a class="anchor" href="#${id}" aria-label="Link to this section">#</a>` : '';
    return `<h${depth} id="${id}">${inner}${anchor}</h${depth}>\n`;
  };
  renderer.link = function ({ href, title, tokens }) {
    const text = this.parser.parseInline(tokens);
    const to = siteHref(href, fromFile);
    const external = /^https?:/.test(to);
    return `<a href="${esc(to)}"${title ? ` title="${esc(title)}"` : ''}${external ? ' rel="noreferrer"' : ''}>${text}</a>`;
  };
  renderer.table = function (token) {
    // Named by its columns. A group, not a region: a page can have a dozen tables, too many to be landmarks.
    const columns = token.header.map((cell) => this.parser.parseInline(cell.tokens).replace(/<[^>]+>/g, '')).filter(Boolean).join(', ');
    return `<div class="table-wrap" role="group" aria-label="Table: ${columns}" tabindex="0">${Renderer.prototype.table.call(this, token)}</div>\n`;
  };
  // A long line scrolls, so the block takes the keyboard's focus.
  renderer.code = function (token) {
    return Renderer.prototype.code.call(this, token).replace('<pre>', '<pre tabindex="0">');
  };
  // Raw HTML in a source file is shown as text, never passed into the page.
  renderer.html = ({ text }) => esc(text);
  const marked = new Marked({ gfm: true, renderer });
  const tokens = marked.lexer(source);
  let title = null;
  const first = tokens.findIndex((t) => t.type === 'heading');
  if (first !== -1 && tokens[first].depth === 1) {
    title = tokens[first].text;
    tokens.splice(first, 1);
  }
  const html = marked.parser(tokens);
  return { html, headings, numbered, title };
}

// Link bare "§3.2" references to the heading with that number, outside code, links and headings.
function linkSections(html, numbered) {
  let skip = 0;
  return html.split(/(<[^>]+>)/).map((part) => {
    if (part.startsWith('<')) {
      if (/^<(a|code|pre|h[1-6])[\s>]/.test(part)) skip++;
      else if (/^<\/(a|code|pre|h[1-6])>/.test(part)) skip = Math.max(0, skip - 1);
      return part;
    }
    if (skip) return part;
    return part.replace(/§(\d+(?:\.\d+)*)/g, (m, n) => (numbered.has(n) ? `<a href="#${numbered.get(n)}">${m}</a>` : m));
  }).join('');
}

function tocHtml(headings, { depth = 3 } = {}) {
  const items = headings.filter((h) => h.depth >= 2 && h.depth <= depth);
  let out = '<ol>';
  let open = false;
  for (const h of items) {
    const label = h.html.replace(/<a [^>]*>|<\/a>/g, '');
    if (h.depth === 2) {
      if (open) out += '</ol></li>';
      out += `<li><a href="#${h.id}">${label}</a>`;
      open = false;
      const next = items[items.indexOf(h) + 1];
      if (next && next.depth === 3) { out += '<ol>'; open = true; } else out += '</li>';
    } else {
      out += `<li><a href="#${h.id}">${label}</a></li>`;
      const next = items[items.indexOf(h) + 1];
      if (!next || next.depth === 2) { out += '</ol></li>'; open = false; }
    }
  }
  if (open) out += '</ol></li>';
  return `${out}</ol>`;
}

// ---------- the page shell ----------

// Every page the build will write, known up front so the nav, sidebars and footer never link to a page
// that is not built (a demo branch that has not merged yet, a docs page nobody has written).
const PLANNED = new Set();
const has = (href) => PLANNED.has(href) || /\.(txt|json|md)$/.test(href);

// The mark: an avatar tile with eyes and a cut-out state dot (site/brand/mark.svg). Drawn inline so it
// takes the ink colour; presentation attributes only, so the strict style-src holds.
const markSvg = (id, eyes = true) => `<svg class="mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><defs><mask id="${id}"><rect width="32" height="32" fill="#fff"/><circle cx="25" cy="25" r="8.5" fill="#000"/>${eyes ? '<rect x="8" y="8.5" width="3.2" height="7" rx="1.6" fill="#000"/><rect x="15.5" y="8.5" width="3.2" height="7" rx="1.6" fill="#000"/>' : ''}</mask></defs><rect class="mark-tile" x="1" y="1" width="25" height="25" rx="5.5" mask="url(#${id})"/><circle class="mark-dot" cx="25" cy="25" r="5.5"/></svg>`;

const ICON_THEME = '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 3.5a6.5 6.5 0 0 1 0 13z" fill="currentColor"/></svg>';

function sidebar(section, path) {
  const s = SECTIONS[section];
  if (!s) return '';
  const items = s.items.filter(([href]) => has(href));
  const links = items.map(([href, label]) => `<li><a href="${href}"${href === path ? ' aria-current="page"' : ''}>${esc(label)}</a></li>`).join('');
  return `<nav class="side" aria-label="${esc(s.label)}"><p class="side-title">${esc(s.label)}${section === 'spec' ? ` <span class="side-version">${esc(VERSION)}</span>` : ''}</p><ul>${links}</ul></nav>`;
}

function page({ path, title, description = SITE.description, nav, body, scripts = [], styles = [], bodyClass = '', bodyAttrs = '' }) {
  const fullTitle = path === '/' ? `${SITE.name}: avatars that show what an agent is doing` : `${title} · ${SITE.name}`;
  const navLinks = NAV.filter((n) => has(n.href)).map((n) => `<li><a href="${n.href}"${n.key === nav ? ' aria-current="page"' : ''}>${n.label}</a></li>`).join('');
  const foot = FOOTER.map(([label, links]) => {
    const li = links.filter(([href]) => has(href)).map(([href, text]) => `<li><a href="${href}">${esc(text)}</a></li>`).join('');
    return li ? `<div class="foot-col"><h2>${esc(label)}</h2><ul>${li}</ul></div>` : '';
  }).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light dark">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${SITE.origin}${path}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/brand/icon-192.png" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="/brand/apple-touch-icon.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${SITE.name}">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${SITE.origin}${path}">
<meta property="og:image" content="${SITE.origin}/brand/social-card.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Avatar Spec: avatars that show what an agent is doing. Six sample avatars, each labelled with its state.">
<meta name="twitter:card" content="summary_large_image">
<link rel="preload" href="/brand/fonts/atkinson-hyperlegible-mono-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/brand/fonts/atkinson-hyperlegible-next-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/brand/tokens.css">
${styles.map((s) => `<link rel="stylesheet" href="${s}">`).join('\n')}
<link rel="stylesheet" href="/assets/site.css">
<script src="/assets/theme.js"></script>
${scripts.map((s) => (typeof s === 'string' ? `<script type="module" src="${s}"></script>` : `<script${s.module ? ' type="module"' : ' defer'} src="${s.src}"></script>`)).join('\n')}
</head>
<body${bodyClass ? ` class="${bodyClass}"` : ''}${bodyAttrs}>
<a class="skip" href="#content">Skip to content</a>
<header class="site-head">
  <div class="site-head-in">
    <a class="brand" href="/"${path === '/' ? ' aria-current="page"' : ''} aria-label="avatarspec, home">${markSvg('mark-head')}<span aria-hidden="true">avatarspec</span></a>
    <span class="version">${esc(VERSION)}</span>
    <nav class="site-nav" aria-label="Site"><ul>${navLinks}</ul></nav>
    <div class="head-tools">
      <a class="tool" href="${SITE.source}" rel="noreferrer">github<span class="visually-hidden"> (source repository)</span></a>
      <button class="tool theme" type="button" hidden aria-label="Theme: system">${ICON_THEME}<span class="theme-label">system</span></button>
    </div>
  </div>
</header>
${body}
<footer class="site-foot">
  <div class="site-foot-in">
    <div class="foot-cols">${foot}</div>
    <div class="foot-base">
      <a class="brand brand-sm" href="/" aria-label="avatarspec, home">${markSvg('mark-foot')}<span aria-hidden="true">avatarspec</span></a>
      <p>${esc(VERSION)}. Text, schemas and code: <a href="/license/">Apache-2.0</a>. Sample art and fixtures: <a href="/LICENSES/CC0-1.0.txt">CC0 1.0</a>. The name and mark are not licensed: see <a href="/governance/trademarks/">Trademarks</a>.</p>
    </div>
  </div>
</footer>
</body>
</html>
`;
}

// ---------- pages from markdown ----------

function listingHtml(dir) {
  const abs = join(ROOT, dir);
  const entries = readdirSync(abs).filter((n) => !n.startsWith('.')).sort();
  const rows = [];
  for (const name of entries) {
    const p = `${dir}/${name}`;
    const isDir = statSync(join(ROOT, p)).isDirectory();
    if (!isDir && (!isServedFile(p) || name.endsWith('.md'))) continue;
    if (isDir) {
      const href = dirPage(p) ?? (existsSync(join(ROOT, p, 'index.json')) && isServedFile(`${p}/index.json`) ? `${urlFor(p)}/index.json` : null);
      if (!href) continue;
      rows.push(`<tr><td><a href="${href}"><code>${esc(name)}/</code></a></td><td class="num">folder</td></tr>`);
    } else {
      const size = statSync(join(ROOT, p)).size;
      const kb = size < 1024 ? `${size} B` : `${(size / 1024).toFixed(1)} KB`;
      rows.push(`<tr><td><a href="${urlFor(p)}"><code>${esc(name)}</code></a></td><td class="num">${kb}</td></tr>`);
    }
  }
  if (!rows.length) return '';
  return `<div class="table-wrap" role="region" aria-label="Files in ${esc(dir)}" tabindex="0"><table class="files"><thead><tr><th scope="col">File</th><th scope="col" class="num">Size</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}

// The document template: section sidebar (left), prose, contents (right). On a phone the sidebar and the
// contents fold into two <details> above the prose.
function docLayout({ section, path, h1, toc = '', inner }) {
  const side = sidebar(section, path);
  const sideTitle = section ? SECTIONS[section].label : '';
  return `<main id="content" class="doc${side ? ' has-side' : ''}${toc ? ' has-toc' : ''}">
  ${side}
  <article class="prose">
    ${side ? `<details class="fold side-fold"><summary>${esc(sideTitle)}</summary>${side.replace(/^<nav class="side"/, '<nav class="side-in"')}</details>` : ''}
    <h1>${h1}</h1>
    ${toc ? `<details class="fold toc-fold"><summary>On this page</summary><nav class="toc-in" aria-label="On this page">${toc}</nav></details>` : ''}
    ${inner}
  </article>
  ${toc ? `<nav class="toc" aria-label="On this page"><p class="toc-title">On this page</p>${toc}</nav>` : ''}
</main>`;
}

function buildDocPage(cfg) {
  const { html, headings, numbered, title } = renderMarkdown(read(cfg.file), cfg.file);
  const body = cfg.file === 'SPEC.md' ? linkSections(html, numbered) : html;
  // A page renamed from its file (ADAPTERS.md → Mappings) names the file under its title, so references resolve.
  const h1 = cfg.subtitle ? `${esc(cfg.title)}<span class="doc-subtitle">${esc(cfg.subtitle)}</span>`
    : title ? new Marked().parseInline(title) : esc(cfg.title);
  const wantToc = cfg.toc === 'full' || headings.filter((h) => h.depth === 2).length >= 5;
  const toc = wantToc ? tocHtml(headings) : '';
  const listing = cfg.listing ? `<h2 id="files">Files</h2>${listingHtml(cfg.listing)}` : '';
  const source = `<p class="doc-source">Source: <a href="${sourceHref(cfg.file)}" rel="noreferrer"><code>${esc(cfg.file)}</code></a>${RAW_MD.includes(cfg.file) ? ` · <a href="/${cfg.file}">Markdown</a>` : ''}</p>`;
  const content = docLayout({ section: cfg.section, path: cfg.path, h1, toc, inner: `${body}\n${listing}\n${source}` });
  write(cfg.path, page({ path: cfg.path, title: cfg.title, nav: cfg.nav, body: content }));
}

function buildListing(dir) {
  if (PAGES.some((p) => p.path === `/${dir}/`)) return;
  const path = folderUrl(dir);
  const section = dir.startsWith('schema') ? 'spec' : undefined;
  const nav = dir.startsWith('schema') ? 'spec' : dir.startsWith('packages') ? 'packages' : undefined;
  const inner = `${listingHtml(dir)}
    <p class="doc-source">Source: <a href="${sourceHref(dir)}" rel="noreferrer"><code>${esc(dir)}/</code></a></p>`;
  const content = docLayout({ section, path, h1: `<code>${esc(dir)}/</code>`, inner });
  write(`/${dir}/`, page({ path, title: `${dir}/`, nav, body: content }), path);
}

// ---------- home, getting started, gallery ----------

const STATES = ['idle', 'listening', 'thinking', 'working', 'speaking', 'needs-you', 'error', 'offline'];
const HERO_ROWS = [
  { pkg: 'moods-states', seed: 'scout', name: 'Scout', label: 'Moods', hero: true },
  { pkg: 'lorelei-states', seed: 'nova', name: 'Nova', label: 'Lorelei', ground: true },
  { pkg: 'open-peeps-states', seed: 'echo', name: 'Echo', label: 'Open Peeps', ground: true },
  { pkg: 'minimal-l0', seed: 'disc', name: 'Disc', label: 'Disc' },
];
// Preferred hero crowd, in order; the build keeps the ones whose package exists.
const CROWD = [
  { pkg: 'moods-states', seed: 'scout' }, { pkg: 'pixel-art-states', seed: 'juno' }, { pkg: 'cats-states', seed: 'orbit' },
  { pkg: 'line-face-states', seed: 'ada', ground: true }, { pkg: 'marbles-states', seed: 'pip' }, { pkg: 'sprouts-states', seed: 'fern' },
  { pkg: 'notionists-neutral-states', seed: 'quill', ground: true }, { pkg: 'pixelbot-states', seed: 'bolt' }, { pkg: 'dogs-states', seed: 'rex' },
  { pkg: 'lorelei-neutral-states', seed: 'nova', ground: true }, { pkg: 'critters-states', seed: 'moss' }, { pkg: 'thumbs-states', seed: 'dot' },
  { pkg: 'lorelei-states', seed: 'nova', ground: true }, { pkg: 'open-peeps-states', seed: 'echo', ground: true }, { pkg: 'minimal-l0', seed: 'disc' },
];

function buildHome() {
  const cols = STATES.map((state) => `<li class="state-col">
        <p class="state-name">${state}</p>
        <ul class="state-cells">${HERO_ROWS.map((r) => `<li${r.ground ? ' class="ground"' : ''}><as-avatar src="/packages/${r.pkg}/avatar.json" name="${r.seed}" state="${state}" attention="approval" size="64" trusted${r.hero ? ' hero' : ''}></as-avatar></li>`).join('')}</ul>
      </li>`).join('\n      ');
  // The hero crowd: eight avatars, one per core state (and so inside the component's eight-loop budget), each
  // from a different package that exists in this build, with the
  // state's name as text beside it (colour and motion are never the only cue). These are this repository's own
  // checked packages, so they are `trusted`: the art's own marks carry needs-you, error and offline, with no
  // second badge on top.
  const crowd = CROWD.filter((c) => existsSync(join(ROOT, 'packages', c.pkg, 'avatar.json'))).slice(0, 8)
    .map((c, i) => `<li${c.ground ? ' class="ground"' : ''}><as-avatar src="/packages/${c.pkg}/avatar.json" name="${c.seed}" state="${STATES[i % 8]}" attention="approval" size="104" trusted${i === 0 ? ' hero' : ''}></as-avatar><span class="state-name">${STATES[i % 8]}</span></li>`).join('');
  const paths = [
    ['hosts', 'Render avatars', 'Show any agent\'s avatar in your app: one component, any package.', has('/docs/hosts/') ? '/docs/hosts/' : '/spec/#8-the-host-contract', 'get started'],
    ['authors', 'Make an avatar', 'Ship a package: an avatar.json and art, from one still image to a rigged 3D body.', has('/docs/authors/') ? '/docs/authors/' : '/packages/', has('/docs/authors/') ? 'make a package' : 'see the packages'],
    ['producers', 'Emit state', 'Let your agent drive its avatar: six-field frames over Server-Sent Events.', has('/streams/') ? '/streams/' : '/stream/', has('/streams/') ? 'see the streams' : 'read the stream spec'],
  ].map(([k, h, d, href, cta]) => `<li class="path"><p class="path-kicker">${k}</p><h3>${h}</h3><p>${d}</p><a href="${href}">${cta}<span aria-hidden="true"> →</span></a></li>`).join('');
  const levels = [
    ['L0', 'Still', 'One image per state.', '/gallery/'],
    ['L1', 'Animated face', 'Blink, talk, marks; the 25 faces.', '/gallery/'],
    ['L2', 'Sprite', 'A body that walks and gestures.', '/gallery/sprite/'],
    ['L3', '3D', 'A rigged model with poses.', '/gallery/3d/'],
  ].map(([l, h, d, href]) => `<li><span class="level">${l}</span><span class="level-name">${has(href) ? `<a href="${href}">${h}</a>` : h}</span><span class="level-desc">${d}</span></li>`).join('');
  const body = `<main id="content" class="home">
  <section class="intro" aria-labelledby="intro-title">
    <div class="intro-text">
      <h1 id="intro-title">Avatars that show what an agent is doing.</h1>
      <p class="lede">An open specification for agent avatars: eight states, one package format and one host contract. Any agent, any host, any fidelity, with no code written for the pair.</p>
      <ul class="actions">
        <li><a class="btn primary" href="${has('/docs/hosts/') ? '/docs/hosts/' : '/spec/'}">get started</a></li>
        <li><a class="btn" href="/spec/">read the spec</a></li>
      </ul>
    </div>
    <ul class="crowd" aria-label="Sample avatars, each in a different state">${crowd}</ul>
  </section>
  <section class="paths-sec" aria-labelledby="paths-title">
    <h2 id="paths-title" class="sec-title">Three ways in</h2>
    <ul class="paths">${paths}</ul>
  </section>
  <section class="hero-gallery" aria-labelledby="gallery-title">
    <h2 id="gallery-title" class="sec-title">Eight states, every package</h2>
    <p class="sec-lede">The same vocabulary drives every avatar. A host maps an agent's activity to one of eight states; the package decides how it looks.</p>
    <div class="states-scroll" role="region" aria-label="The eight core states in four packages" tabindex="0">
    <ul class="states">
      ${cols}
    </ul>
    </div>
    <p class="caption">Rows: Moods, Lorelei and Open Peeps (DiceBear styles, CC0 1.0, with states added) and Disc, drawn by the reference <code>&lt;as-avatar&gt;</code> element. <a href="/gallery/">The full gallery</a></p>
  </section>
  <section class="levels-sec" aria-labelledby="levels-title">
    <h2 id="levels-title" class="sec-title">Any fidelity</h2>
    <ul class="levels">${levels}</ul>
  </section>
</main>`;
  write('/', page({ path: '/', title: SITE.name, body, scripts: ['/component/as-avatar.js'], bodyClass: 'is-home' }));
}

function buildGettingStarted() {
  const { html, headings, title } = renderMarkdown(readFileSync(join(SITE_DIR, 'content', 'getting-started.md'), 'utf8'), 'site/content/getting-started.md');
  const toc = tocHtml(headings, { depth: 2 });
  const live = `<figure class="live" aria-labelledby="live-cap">
      <div class="live-row">${['idle', 'working', 'needs-you'].map((s) => `<div class="live-cell"><as-avatar src="/packages/moods-states/avatar.json" name="scout" seed="scout" state="${s}" attention="approval" size="96" hero></as-avatar><span class="state-name">${s}</span></div>`).join('')}</div>
      <figcaption id="live-cap">The snippet above, live, with <code>state</code> set to three values.</figcaption>
    </figure>`;
  const body = html.replace('<p>{{live}}</p>', live);
  const content = docLayout({ section: 'docs', path: '/docs/hosts/', h1: esc(title), toc, inner: body });
  write('/docs/hosts/', page({ path: '/docs/hosts/', title, nav: 'docs', body: content, scripts: ['/component/as-avatar.js'] }));
}

// Docs pages written as markdown in site/content/: each is built only when its file exists, and the sidebar,
// footer and /docs/ cards pick it up on their own. The first # heading is the page title.
const DOC_CONTENT = [
  ['authors.md', '/docs/authors/', 'Authors: make a package'],
  ['producers.md', '/docs/producers/', 'Producers: emit state', '/streams/'], // walks through the demos there: no page without them
  ['npm.md', '/docs/npm/', 'npm packages'],
];
const docContentFile = (name) => join(SITE_DIR, 'content', name);
function buildDocContent() {
  for (const [name, path, fallback] of DOC_CONTENT) {
    if (!has(path)) continue;
    const { html, headings, title } = renderMarkdown(readFileSync(docContentFile(name), 'utf8'), `site/content/${name}`);
    const toc = headings.filter((h) => h.depth === 2).length >= 3 ? tocHtml(headings, { depth: 2 }) : '';
    const t = title || fallback;
    write(path, page({ path, title: t, nav: 'docs', body: docLayout({ section: 'docs', path, h1: esc(t), toc, inner: html }), scripts: ['/component/as-avatar.js'] }));
  }
}

// /docs/: the three ways in, pointing at what exists today.
function buildDocsHub() {
  const cards = [
    ['hosts', 'Render avatars', 'Load the component, point it at a package, set a state.', [['/docs/hosts/', 'Get started'], ['/docs/component/', 'The <as-avatar> component'], ['/spec/#8-the-host-contract', 'The host contract']]],
    ['authors', 'Make an avatar', 'A package is a folder: an avatar.json manifest and its art.', [['/docs/authors/', 'Make a package'], ['/packages/', 'The sample packages'], ['/examples/', 'Example manifests'], ['/spec/#7-the-avatar-package', 'The package format']]],
    ['producers', 'Emit state', 'An agent publishes six-field frames; any front end follows them.', [['/docs/producers/', 'Emit state'], ['/streams/', 'SDK streams'], ['/stream/', 'The stream spec']]],
  ].map(([k, h, d, links]) => `<li class="path"><p class="path-kicker">${k}</p><h2>${h}</h2><p>${d}</p><ul>${links.filter(([href]) => has(href.split('#')[0])).map(([href, t]) => `<li><a href="${href}">${esc(t)}</a></li>`).join('')}</ul></li>`).join('');
  const npm = has('/docs/npm/') ? '<p>Install from npm: see <a href="/docs/npm/">npm packages</a>.</p>' : '';
  const inner = `<p class="lede">Avatar Spec has three kinds of implementer. Pick yours.</p><ul class="paths paths-docs">${cards}</ul>${npm}`;
  write('/docs/', page({ path: '/docs/', title: 'Docs', nav: 'docs', body: docLayout({ section: 'docs', path: '/docs/', h1: 'Docs', inner }) }));
}

// /brand/: the kit and its rules, from site/brand/.
function buildBrand() {
  const { html } = renderMarkdown(readFileSync(join(SITE_DIR, 'brand', 'BRAND.md'), 'utf8'), 'site/brand/BRAND.md');
  const marks = `<div class="brand-marks">
    <figure><div class="brand-tile">${markSvg('mark-brand-a')}</div><figcaption><a href="/brand/mark.svg">mark.svg</a> · 20 px and up</figcaption></figure>
    <figure><div class="brand-tile">${markSvg('mark-brand-b', false)}</div><figcaption><a href="/brand/mark-16.svg">mark-16.svg</a> · under 20 px</figcaption></figure>
    <figure><div class="brand-tile brand-word"><span class="brand">${markSvg('mark-brand-c')}<span>avatarspec</span></span></div><figcaption>The wordmark, set in Atkinson Hyperlegible Mono</figcaption></figure>
  </div>`;
  const inner = `${marks}${html}<p class="doc-source">Files: <a href="/brand/tokens.css"><code>tokens.css</code></a> · <a href="/brand/mark.svg"><code>mark.svg</code></a> · <a href="/brand/mark-16.svg"><code>mark-16.svg</code></a> · <a href="/favicon.svg"><code>favicon.svg</code></a> · fonts under the <a href="/brand/fonts/OFL.txt">SIL Open Font License</a></p>`;
  write('/brand/', page({ path: '/brand/', title: 'Brand', body: docLayout({ section: 'project', path: '/brand/', h1: 'Brand', inner }) }));
}

// The gallery page is the repository's demo/index.html, set inside the site's shell.
// A mounted section's tabs: its overview and each demo folder that exists.
function mountTabs(m, current) {
  const tabs = m.tabs.filter(([dir]) => !dir || hasDemo(`${m.from}/${dir}`));
  if (tabs.length < 2) return '';
  const links = tabs.map(([dir, label]) => {
    const href = `/${m.to}/${dir ? `${dir}/` : ''}`;
    return `<li><a href="${href}"${href === current ? ' aria-current="page"' : ''}>${esc(label)}</a></li>`;
  }).join('');
  return `<nav class="tabs" aria-label="${esc(m.label)}"><ul>${links}</ul></nav>`;
}

// A demo page (the minimal-chrome rule: it carries content, data and its own logic) set in the site's shell,
// written over its own copied index.html so every path it resolves against the page still works.
// Its stylesheets and scripts keep their order; relative links become site paths; its own header, main and
// footer become plain blocks inside the site's landmarks; its <body> data attributes move to the site's body.
function wrapDemo(m, dir) {
  const srcFile = `${dir}/index.html`;
  const src = read(srcFile);
  const head = (/<head>([\s\S]*?)<\/head>/.exec(src) || [, ''])[1];
  const bodyMatch = /<body([^>]*)>([\s\S]*)<\/body>/.exec(src);
  if (!bodyMatch) throw new Error(`${srcFile}: no <body>`);
  const title = ((/<title>([\s\S]*?)<\/title>/.exec(head) || [, m.label])[1]).trim();
  const abs = (href) => siteHref(href, srcFile);
  const styles = [...head.matchAll(/<link[^>]+rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g)].map((x) => abs(x[1]));
  const scripts = [...src.matchAll(/<script([^>]*)src="([^"]+)"[^>]*><\/script>/g)]
    .map((x) => ({ src: abs(x[2]), module: /type="module"/.test(x[1]) }));
  const bodyAttrs = (bodyMatch[1].match(/\sdata-[a-z0-9-]+="[^"]*"/g) || []).join('');
  let inner = bodyMatch[2].replace(/<script[\s\S]*?<\/script>/g, '');
  // Only inside tags: a code sample's escaped src="…" is text for the reader and stays as written.
  inner = inner.replace(/<[a-z][^>]*>/gi, (tag) => tag.replace(/\s(src|href)="(?!#)([^"]+)"/g, (all, attr, href) => ` ${attr}="${esc(abs(href.replace(/&amp;/g, '&')))}"`));
  // The demo's own landmarks become blocks marked x-<tag>, so the site's stylesheet can give a demo its layout
  // back without the demo's element selectors (main, header, footer) reaching the site's own landmarks.
  inner = inner.replace(/<(header|footer|main)\b([^>]*)>/g, (all, tag, attrs) => (/\sclass="/.test(attrs)
    ? `<div${attrs.replace(/\sclass="([^"]*)"/, ` class="x-${tag} $1"`)}>`
    : `<div class="x-${tag}"${attrs}>`));
  inner = inner.replace(/<\/(header|footer|main)>/g, '</div>');
  const path = `${urlFor(dir)}/`;
  const body = `<main id="content" class="demo">${mountTabs(m, path)}<div class="demo-body">${inner}</div></main>`;
  write(path, page({ path, title, nav: m.nav, body, styles, scripts, bodyClass: `is-demo is-${m.to}`, bodyAttrs }));
}

function buildMounts() {
  for (const m of MOUNTS) {
    if (!existsSync(join(ROOT, m.from))) continue;
    if (hasDemo(m.from)) wrapDemo(m, m.from);
    else if (existsSync(join(ROOT, m.from, 'README.md'))) {
      const file = `${m.from}/README.md`;
      const { html, title } = renderMarkdown(read(file), file);
      const inner = `${mountTabs(m, `/${m.to}/`)}<article class="prose">${title ? `<h1>${new Marked().parseInline(title)}</h1>` : ''}${html}<p class="doc-source">Source: <a href="${sourceHref(file)}" rel="noreferrer"><code>${esc(file)}</code></a></p></article>`;
      write(`/${m.to}/`, page({ path: `/${m.to}/`, title: m.label, nav: m.nav, body: `<main id="content" class="demo is-hub">${inner}</main>` }));
    }
    for (const [dir] of m.tabs) if (dir && hasDemo(`${m.from}/${dir}`)) wrapDemo(m, `${m.from}/${dir}`);
  }
}

function buildLicense() {
  const content = `<main id="content" class="doc">
  <article class="prose">
    <h1>Licence</h1>
    <p>The specification text, schemas, code and tests are under the Apache License 2.0, below. The sample art and fixtures are under <a href="/LICENSES/CC0-1.0.txt">CC0 1.0</a>. Neither licence covers the Avatar Spec name: see <a href="/governance/trademarks/">Trademarks</a>.</p>
    <pre class="license">${esc(read('LICENSE'))}</pre>
  </article>
</main>`;
  write('/license/', page({ path: '/license/', title: 'Licence', body: content }));
}

function buildNotFound() {
  const content = `<main id="content" class="doc">
  <article class="prose">
    <h1>Not found</h1>
    <p>Nothing lives at this address. Try the <a href="/spec/">specification</a> or the <a href="/">home page</a>.</p>
  </article>
</main>`;
  writeFileSync(join(DIST, '404.html'), page({ path: '/404.html', title: 'Not found', body: content }));
}

// ---------- llms.txt, headers ----------

function buildLlms() {
  const lines = [
    `# ${SITE.name}`,
    '',
    `> ${SITE.description}`,
    '',
    `Version ${VERSION.replace(' · ', ', ')}. Specification text, schemas and code: Apache-2.0. Sample art: CC0 1.0.`,
    '',
    '## Specification',
    '',
    `- [SPEC.md](${SITE.origin}/SPEC.md): the core. States, precedence and time to live, the expression record, extensions, fidelity levels, the avatar package and avatar.json, the host contract, conformance and versioning.`,
    `- [STREAM.md](${SITE.origin}/STREAM.md): the state protocol. Frames, event types, ordering and resume, and the Server-Sent Events binding.`,
    `- [SCENE.md](${SITE.origin}/SCENE.md): companion. Bodies, pose and path events, facing and gaze, and the avatar-to-avatar handshake.`,
    `- [ADAPTERS.md](${SITE.origin}/ADAPTERS.md): informative mappings (page: ${SITE.origin}/mappings/). How common agent runtimes map onto the vocabulary.`,
    '',
    '## Schemas',
    '',
    ...readdirSync(join(ROOT, 'schema', '0.1')).filter((n) => n.endsWith('.json')).sort().map((n) => `- [${n}](${SITE.origin}/schema/0.1/${n})`),
    '',
    '## Reference code',
    '',
    `- [resolver.mjs](${SITE.origin}/resolver/resolver.mjs): the reference resolver, with normative vectors at ${SITE.origin}/resolver/vectors.json`,
    `- [as-avatar.js](${SITE.origin}/component/as-avatar.js): the reference web component; documentation at ${SITE.origin}/docs/component/`,
    `- [Getting started](${SITE.origin}/docs/hosts/): render an avatar in a page`,
    '',
    '## Governance',
    '',
    `- [CHARTER.md](${SITE.origin}/CHARTER.md)`,
    `- [GOVERNANCE.md](${SITE.origin}/GOVERNANCE.md)`,
    `- [VERSIONING.md](${SITE.origin}/VERSIONING.md)`,
    `- [TRADEMARKS.md](${SITE.origin}/TRADEMARKS.md)`,
    '',
  ];
  writeFileSync(join(DIST, 'llms.txt'), lines.join('\n'));
}

// robots.txt and sitemap.xml: every page this build wrote (the 404 page is not one).
function buildSitemap() {
  const urls = [...built].sort().map((p) => `  <url><loc>${esc(SITE.origin + p)}</loc></url>`);
  writeFileSync(join(DIST, 'sitemap.xml'), ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...urls, '</urlset>', ''].join('\n'));
  writeFileSync(join(DIST, 'robots.txt'), ['User-agent: *', 'Allow: /', '', `Sitemap: ${SITE.origin}/sitemap.xml`, ''].join('\n'));
}

function buildHeaders() {
  const headers = Object.entries(HEADERS).map(([key, value]) => ({ key, value }));
  const vercel = {
    $schema: 'https://openapi.vercel.sh/vercel.json',
    cleanUrls: false,
    trailingSlash: true,
    redirects: REDIRECTS.map(([source, destination]) => ({ source, destination, permanent: true })),
    headers: [
      { source: '/(.*)', headers },
      { source: '/schema/(.*)', headers: [{ key: 'Access-Control-Allow-Origin', value: '*' }] },
      { source: '/(.*)\\.mjs', headers: [{ key: 'Content-Type', value: 'text/javascript; charset=utf-8' }] },
    ],
  };
  writeFileSync(join(DIST, 'vercel.json'), `${JSON.stringify(vercel, null, 2)}\n`);
  const twin = ['/*', ...Object.entries(HEADERS).map(([k, v]) => `  ${k}: ${v}`), '/schema/*', '  Access-Control-Allow-Origin: *', ''].join('\n');
  writeFileSync(join(DIST, '_headers'), twin);
}

// ---------- copy ----------

function copyRepoFiles() {
  const filter = (src) => {
    const rel = relative(ROOT, src).split('\\').join('/');
    return !held.has(rel) && !rel.split('/').some((seg) => seg.startsWith('.') || seg === 'node_modules');
  };
  for (const dir of COPY.filter((d) => !inPlannedFolder(d))) {
    // A mounted folder is copied once, to its mount, never also to its repository path.
    const mounted = MOUNTS.filter((m) => m.from === dir || m.from.startsWith(`${dir}/`));
    cpSync(join(ROOT, dir), join(DIST, dir), {
      recursive: true,
      filter: (src) => filter(src) && !mounted.some((m) => {
        const rel = relative(ROOT, src).split('\\').join('/');
        return rel === m.from || rel.startsWith(`${m.from}/`);
      }),
    });
  }
  for (const m of MOUNTS) {
    if (existsSync(join(ROOT, m.from))) cpSync(join(ROOT, m.from), join(DIST, m.to), { recursive: true, filter });
  }
  if (existsSync(join(DIST, 'demo')) && !readdirSync(join(DIST, 'demo')).length) rmSync(join(DIST, 'demo'), { recursive: true });
  cpSync(join(SITE_DIR, 'brand'), join(DIST, 'brand'), { recursive: true, filter: (src) => !src.endsWith('.md') });
  for (const f of [...COPY_FILES, ...planned]) {
    mkdirSync(dirname(join(DIST, f)), { recursive: true });
    cpSync(join(ROOT, f), join(DIST, f));
  }
  for (const f of RAW_MD) cpSync(join(ROOT, f), join(DIST, f));
  cpSync(join(SITE_DIR, 'assets'), join(DIST, 'assets'), { recursive: true });
  cpSync(join(SITE_DIR, 'brand', 'favicon.svg'), join(DIST, 'favicon.svg'));
}

// ---------- run ----------

// A page set from a held file would carry its words in new markup, which the check by content cannot see.
const pageSources = [...PAGES.map((p) => p.file), ...MOUNTS.filter((m) => !hasDemo(m.from)).map((m) => `${m.from}/README.md`)];
const heldPages = pageSources.filter((p) => held.has(p) && existsSync(join(ROOT, p)));
if (heldPages.length) {
  console.error(`site: held (config HOLD) but set as a page: ${heldPages.join(', ')}`);
  process.exit(1);
}

mkdirSync(DIST, { recursive: true });
copyRepoFiles();
for (const p of ['/', '/docs/', '/docs/hosts/', '/brand/', '/license/']) PLANNED.add(p);
for (const cfg of PAGES) PLANNED.add(cfg.path);
for (const dir of LISTINGS) if (existsSync(join(ROOT, dir))) PLANNED.add(folderUrl(dir));
for (const m of MOUNTS) for (const [dir] of m.tabs) {
  const d = dir ? `${m.from}/${dir}` : m.from;
  if (hasDemo(d) || (!dir && existsSync(join(ROOT, d, 'README.md')))) PLANNED.add(`/${m.to}/${dir ? `${dir}/` : ''}`);
}
for (const [name, path, , needs] of DOC_CONTENT) if (existsSync(docContentFile(name)) && (!needs || has(needs))) PLANNED.add(path);
for (const cfg of PAGES) buildDocPage(cfg);
for (const dir of LISTINGS) buildListing(dir);
buildHome();
buildGettingStarted();
buildDocContent();
buildDocsHub();
buildBrand();
buildMounts();
buildLicense();
buildNotFound();
buildLlms();
buildSitemap();
buildHeaders();
copyVendor(DIST, urlFor('demo')); // the 3D demo's pinned libraries, from node_modules, checked in the folder that is served

// A step that writes into a mounted folder by its repository path (dist/demo/…) lands in the mount instead.
for (const m of MOUNTS) {
  const stray = join(DIST, m.from);
  if (!existsSync(stray)) continue;
  cpSync(stray, join(DIST, m.to), { recursive: true });
  rmSync(stray, { recursive: true, force: true });
}

const problems = [...checkSite(DIST, [{ source: SITE.source, root: ROOT }, { source: SITE.packagesSource, root: join(ROOT, 'packages') }]), ...checkHeld(DIST, HOLD, ROOT, MOUNTS)];
const addresses = JSON.parse(readFileSync(join(SITE_DIR, 'addresses.json'), 'utf8'));
problems.push(...checkAddresses(DIST, addresses), ...checkSeo(DIST, SITE.origin));
const fresh = count(merge(addresses, collect(DIST, { keep: ADDRESS_FILES }))) - count(addresses);
if (problems.length) {
  console.error(`site: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
renameSync(DIST, OUT);
console.log(`site: built ${relative(ROOT, OUT)} (${VERSION})`);
if (fresh) console.log(`site: ${fresh} new address(es) not in site/addresses.json yet; add them with npm run site:addresses`);
