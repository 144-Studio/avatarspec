// Builds the Avatar Spec site into site/dist from the repository's own files.
// Usage: npm run build:site. No runtime framework: static HTML, one stylesheet, and the component's own JS.

import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, join, posix, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked, Renderer } from 'marked';
import { SITE, PAGES, GOVERNANCE, COPY, COPY_FILES, HOLD, LISTINGS, RAW_MD, NAV, CSP, HEADERS } from './config.mjs';
import { checkHeld, checkPackages, checkSite, isHeld } from './check.mjs';

const SITE_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(SITE_DIR);
const DIST = join(SITE_DIR, 'dist');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

// "0.1.0-draft.3" → "0.1 · draft 3"
const VERSION = (() => {
  const m = /^(\d+)\.(\d+)\.\d+(?:-draft\.(\d+))?/.exec(pkg.version);
  return m ? `${m[1]}.${m[2]}${m[3] ? ` · draft ${m[3]}` : ''}` : pkg.version;
})();

const missingPackages = checkPackages(join(ROOT, 'packages'));
if (missingPackages) {
  console.error(`site: ${missingPackages}`);
  process.exit(1);
}

const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const write = (sitePath, body) => {
  const file = join(DIST, sitePath.endsWith('/') ? `${sitePath}index.html` : sitePath);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
};

// ---------- what is served, and where a repository path lands on the site ----------

const pageByFile = new Map(PAGES.map((p) => [p.file, p]));
const held = { has: (p) => isHeld(p, HOLD) };
// packages/ is the packages repository, a submodule. The site serves only its package folders (a folder with an
// avatar.json in it or in a folder directly under it), these documents and its licence texts: never tools/, .github/,
// the submodule's .git file or any other dotfile. Links to what is not served go to the source.
const PACKAGES_SERVED = new Set(['PACKAGES.md', 'README.md', 'LICENCES.md', 'LICENSES']);
const holdsPackage = (dir) => existsSync(join(dir, 'avatar.json')) || (statSync(dir).isDirectory() && readdirSync(dir).some((name) => existsSync(join(dir, name, 'avatar.json'))));
const isUnservedInPackages = (p) => {
  const [root, top, ...rest] = p.split('/');
  if (root !== 'packages' || top === undefined) return false;
  if (top === 'tools' || [top, ...rest].some((seg) => seg.startsWith('.'))) return true;
  return !PACKAGES_SERVED.has(top) && !(existsSync(join(ROOT, 'packages', top)) && holdsPackage(join(ROOT, 'packages', top)));
};
const isServedFile = (p) => {
  if (held.has(p) || isUnservedInPackages(p)) return false;
  if (COPY_FILES.includes(p)) return true;
  return COPY.some((dir) => p.startsWith(`${dir}/`)) && existsSync(join(ROOT, p)) && statSync(join(ROOT, p)).isFile();
};
const dirPage = (p) => {
  const d = p.replace(/\/$/, '');
  const page = PAGES.find((x) => x.file.startsWith(`${d}/`) && x.path === `/${d}/`);
  if (page) return page.path;
  if (LISTINGS.includes(d)) return `/${d}/`;
  if (d === 'packages') return '/packages/';
  return null;
};

// Map a link found in a repository file to a site URL. Anything not on the site goes to the source repository.
function siteHref(href, fromFile) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return href;
  if (href.startsWith('#')) return href;
  const [raw, frag = ''] = href.split('#');
  const hash = frag ? `#${frag}` : '';
  const isDir = raw.endsWith('/');
  let p = posix.normalize(posix.join(posix.dirname(fromFile), raw));
  if (p.startsWith('..')) return href;
  p = p.replace(/\/$/, '');
  if (p === 'LICENSE') return `/license/${hash}`;
  if (pageByFile.has(p)) return pageByFile.get(p).path + hash;
  if (!isDir && isServedFile(p)) return `/${p}${hash}`;
  const asDir = dirPage(p);
  if (asDir && (isDir || (existsSync(join(ROOT, p)) && statSync(join(ROOT, p)).isDirectory()))) return asDir + hash;
  const isRepoDir = existsSync(join(ROOT, p)) && statSync(join(ROOT, p)).isDirectory();
  const kind = isRepoDir ? 'tree' : 'blob';
  // GitHub does not serve a submodule's files under the parent repository.
  if (p.startsWith('packages/')) return `${SITE.packagesSource}/${kind}/main/${p.slice('packages/'.length)}${hash}`;
  return `${SITE.source}/${kind}/main/${p}${hash}`;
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
    return `<div class="table-wrap" role="region" aria-label="Table" tabindex="0">${Renderer.prototype.table.call(this, token)}</div>\n`;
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

function page({ path, title, description = SITE.description, nav, body, scripts = [], styles = [], bodyClass = '' }) {
  const fullTitle = path === '/' ? `${SITE.name}: avatars that show what an agent is doing` : `${title} · ${SITE.name}`;
  const navLinks = NAV.map((n) => `<li><a href="${n.href}"${n.key === nav ? ' aria-current="page"' : ''}>${n.label}</a></li>`).join('');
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
${styles.map((s) => `<link rel="stylesheet" href="${s}">`).join('\n')}
<link rel="stylesheet" href="/assets/site.css">
${scripts.map((s) => `<script type="module" src="${s}"></script>`).join('\n')}
</head>
<body${bodyClass ? ` class="${bodyClass}"` : ''}>
<a class="skip" href="#content">Skip to content</a>
<header class="site-head">
  <div class="site-head-in">
    <a class="brand" href="/"${path === '/' ? ' aria-current="page"' : ''}><img src="/favicon.svg" alt="" width="20" height="20"><span>Avatar Spec</span></a>
    <span class="version">${esc(VERSION)}</span>
    <nav class="site-nav" aria-label="Site"><ul>${navLinks}</ul></nav>
  </div>
</header>
${body}
<footer class="site-foot">
  <div class="site-foot-in">
    <p>Avatar Spec ${esc(VERSION)}. Text, schemas and code: <a href="/license/">Apache-2.0</a>. Sample art and fixtures: <a href="/LICENSES/CC0-1.0.txt">CC0 1.0</a>. The name is not licensed: see <a href="/governance/trademarks/">Trademarks</a>.</p>
    <ul class="foot-links">
      <li><a href="/changelog/">Changelog</a></li>
      <li><a href="/contributing/">Contributing</a></li>
      <li><a href="/security/">Security</a></li>
      <li><a href="/registry/">Registries</a></li>
      <li><a href="/llms.txt">llms.txt</a></li>
      <li><a href="${SITE.source}" rel="noreferrer">Source</a></li>
    </ul>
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
      const href = dirPage(p) ?? (existsSync(join(ROOT, p, 'index.json')) && isServedFile(`${p}/index.json`) ? `/${p}/index.json` : null);
      if (!href) continue;
      rows.push(`<tr><td><a href="${href}"><code>${esc(name)}/</code></a></td><td class="num">folder</td></tr>`);
    } else {
      const size = statSync(join(ROOT, p)).size;
      const kb = size < 1024 ? `${size} B` : `${(size / 1024).toFixed(1)} KB`;
      rows.push(`<tr><td><a href="/${p}"><code>${esc(name)}</code></a></td><td class="num">${kb}</td></tr>`);
    }
  }
  if (!rows.length) return '';
  return `<div class="table-wrap" role="region" aria-label="Files in ${esc(dir)}" tabindex="0"><table class="files"><thead><tr><th scope="col">File</th><th scope="col" class="num">Size</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}

function govNav(path) {
  const links = GOVERNANCE.map((p) => {
    const pg = PAGES.find((x) => x.path === p);
    return `<li><a href="${p}"${p === path ? ' aria-current="page"' : ''}>${esc(pg.title)}</a></li>`;
  }).join('');
  return `<nav class="subnav" aria-label="Governance"><ul>${links}</ul></nav>`;
}

function buildDocPage(cfg) {
  const { html, headings, numbered, title } = renderMarkdown(read(cfg.file), cfg.file);
  const body = cfg.file === 'SPEC.md' ? linkSections(html, numbered) : html;
  const h1 = title ? new Marked().parseInline(title) : esc(cfg.title);
  const wantToc = cfg.toc === 'full' || headings.filter((h) => h.depth === 2).length >= 5;
  const toc = wantToc ? tocHtml(headings) : '';
  const listing = cfg.listing ? `<h2 id="files">Files</h2>${listingHtml(cfg.listing)}` : '';
  const source = `<p class="doc-source">Source: <a href="${SITE.source}/blob/main/${cfg.file}" rel="noreferrer"><code>${esc(cfg.file)}</code></a>${RAW_MD.includes(cfg.file) ? ` · <a href="/${cfg.file}">Markdown</a>` : ''}</p>`;
  const layout = toc ? 'doc has-toc' : 'doc';
  const content = `<main id="content" class="${layout}">
  ${toc ? `<nav class="toc" aria-label="Contents"><p class="toc-title">Contents</p>${toc}</nav>` : ''}
  <article class="prose">
    ${cfg.section === 'governance' ? govNav(cfg.path) : ''}
    <h1>${h1}</h1>
    ${toc ? `<details class="toc-mobile"><summary>Contents</summary>${toc}</details>` : ''}
    ${body}
    ${listing}
    ${source}
  </article>
</main>`;
  write(cfg.path, page({ path: cfg.path, title: cfg.title, nav: cfg.nav, body: content }));
}

function buildListing(dir) {
  if (PAGES.some((p) => p.path === `/${dir}/`)) return;
  const content = `<main id="content" class="doc">
  <article class="prose">
    <h1><code>${esc(dir)}/</code></h1>
    ${listingHtml(dir)}
    <p class="doc-source">Source: <a href="${SITE.source}/tree/main/${dir}" rel="noreferrer"><code>${esc(dir)}/</code></a></p>
  </article>
</main>`;
  write(`/${dir}/`, page({ path: `/${dir}/`, title: `${dir}/`, body: content }));
}

// ---------- home, getting started, gallery ----------

const STATES = ['idle', 'listening', 'thinking', 'working', 'speaking', 'needs-you', 'error', 'offline'];
const HERO_ROWS = [
  { pkg: 'moods-states', seed: 'scout', name: 'Scout', label: 'Moods', hero: true },
  { pkg: 'lorelei-states', seed: 'nova', name: 'Nova', label: 'Lorelei', ground: true },
  { pkg: 'open-peeps-states', seed: 'echo', name: 'Echo', label: 'Open Peeps', ground: true },
  { pkg: 'minimal-l0', seed: 'disc', name: 'Disc', label: 'Disc' },
];

function buildHome() {
  const cols = STATES.map((state) => `<li class="state-col">
        <p class="state-name">${state}</p>
        <ul class="state-cells">${HERO_ROWS.map((r) => `<li${r.ground ? ' class="ground"' : ''}><as-avatar src="/packages/${r.pkg}/avatar.json" name="${r.seed}" state="${state}" attention="approval" size="64"${r.hero ? ' hero' : ''}></as-avatar></li>`).join('')}</ul>
      </li>`).join('\n      ');
  const body = `<main id="content" class="home">
  <section class="intro" aria-labelledby="intro-title">
    <h1 id="intro-title">Avatars that show what an agent is doing.</h1>
    <p class="lede">Avatar Spec is an open specification for agent avatars: eight states, one package format and one host contract. Any agent, any host, any fidelity, with no code written for the pair.</p>
    <ul class="actions">
      <li><a class="btn primary" href="/spec/">Read the specification</a></li>
      <li><a class="btn" href="/getting-started/">Get started</a></li>
      <li><a class="btn" href="/demo/">Open the gallery</a></li>
    </ul>
  </section>
  <section class="hero-gallery" aria-labelledby="gallery-title">
    <h2 id="gallery-title" class="visually-hidden">The eight core states</h2>
    <ul class="states">
      ${cols}
    </ul>
    <p class="caption">The eight core states in four sample packages, drawn by the reference <code>&lt;as-avatar&gt;</code> element. Rows, top to bottom: Moods, Lorelei and Open Peeps (DiceBear styles, CC0 1.0, with states added) and Disc. <a href="/demo/">All packages, sizes and moods</a></p>
  </section>
  <section class="parts" aria-labelledby="parts-title">
    <h2 id="parts-title" class="visually-hidden">What the specification covers</h2>
    <dl>
      <div><dt><a href="/spec/#3-the-core-vocabulary">Vocabulary</a></dt><dd>Eight states with precedence and time to live, moods, one-shot events, and a rule for adding values without breaking anyone.</dd></div>
      <div><dt><a href="/spec/#7-the-avatar-package">Packages</a></dt><dd>A folder with an <code>avatar.json</code> manifest: one character or a generator, from a still image (L0) to a rigged 3D body (L3).</dd></div>
      <div><dt><a href="/spec/#8-the-host-contract">Host contract</a></dt><dd>What any app that shows avatars must do to load any package safely and accessibly.</dd></div>
      <div><dt><a href="/stream/">Stream</a></dt><dd>How an agent publishes its state over Server-Sent Events, so any front end can follow it.</dd></div>
    </dl>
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
  const content = `<main id="content" class="doc has-toc">
  <nav class="toc" aria-label="Contents"><p class="toc-title">Steps</p>${toc}</nav>
  <article class="prose">
    <h1>${esc(title)}</h1>
    ${body}
  </article>
</main>`;
  write('/getting-started/', page({ path: '/getting-started/', title, nav: 'start', body: content, scripts: ['/component/as-avatar.js'] }));
}

// The gallery page is the repository's demo/index.html, set inside the site's shell.
function buildDemo() {
  const src = read('demo/index.html');
  const bodyMatch = /<body>([\s\S]*)<\/body>/.exec(src);
  if (!bodyMatch) throw new Error('demo/index.html: no <body>');
  let inner = bodyMatch[1];
  const swaps = [
    [/<header class="top">/, '<div class="top">'],
    [/<\/header>/, '</div>'],
    [/<main id="gallery"><\/main>/, '<div id="gallery"></div>'],
    [/<footer class="foot">([\s\S]*?)<\/footer>/, '<div class="foot">$1</div>'],
  ];
  for (const [re, to] of swaps) {
    if (!re.test(inner)) throw new Error(`demo/index.html changed shape: ${re}`);
    inner = inner.replace(re, to);
  }
  const body = `<main id="content" class="demo">${inner}</main>`;
  write('/demo/', page({ path: '/demo/', title: 'Gallery', nav: 'demo', body, styles: ['/demo/demo.css'], scripts: ['/component/as-avatar.js', '/demo/demo.js'], bodyClass: 'is-demo' }));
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
    `- [ADAPTERS.md](${SITE.origin}/ADAPTERS.md): informative. How common agent runtimes map onto the vocabulary.`,
    '',
    '## Schemas',
    '',
    ...readdirSync(join(ROOT, 'schema', '0.1')).filter((n) => n.endsWith('.json')).sort().map((n) => `- [${n}](${SITE.origin}/schema/0.1/${n})`),
    '',
    '## Reference code',
    '',
    `- [resolver.mjs](${SITE.origin}/resolver/resolver.mjs): the reference resolver, with normative vectors at ${SITE.origin}/resolver/vectors.json`,
    `- [as-avatar.js](${SITE.origin}/component/as-avatar.js): the reference web component; documentation at ${SITE.origin}/component/`,
    `- [Getting started](${SITE.origin}/getting-started/): render an avatar in a page`,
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

function buildHeaders() {
  const headers = Object.entries(HEADERS).map(([key, value]) => ({ key, value }));
  const vercel = {
    $schema: 'https://openapi.vercel.sh/vercel.json',
    cleanUrls: false,
    trailingSlash: true,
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
  for (const dir of COPY) {
    cpSync(join(ROOT, dir), join(DIST, dir), {
      recursive: true,
      filter: (src) => {
        const rel = relative(ROOT, src).split('\\').join('/');
        return !held.has(rel) && !isUnservedInPackages(rel) && !rel.split('/').some((seg) => seg.startsWith('.') || seg === 'node_modules');
      },
    });
  }
  for (const f of COPY_FILES) {
    mkdirSync(dirname(join(DIST, f)), { recursive: true });
    cpSync(join(ROOT, f), join(DIST, f));
  }
  for (const f of RAW_MD) cpSync(join(ROOT, f), join(DIST, f));
  cpSync(join(SITE_DIR, 'assets'), join(DIST, 'assets'), { recursive: true });
  cpSync(join(SITE_DIR, 'assets', 'favicon.svg'), join(DIST, 'favicon.svg'));
}

// ---------- run ----------

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });
copyRepoFiles();
for (const cfg of PAGES) buildDocPage(cfg);
for (const dir of LISTINGS) buildListing(dir);
buildHome();
buildGettingStarted();
buildDemo();
buildLicense();
buildNotFound();
buildLlms();
buildHeaders();

const problems = [...checkSite(DIST), ...checkHeld(DIST, HOLD, ROOT)];
if (problems.length) {
  console.error(`site: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`site: built ${relative(ROOT, DIST)} (${VERSION})`);
