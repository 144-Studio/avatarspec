// Builds the Avatar Spec site into site/dist from the repository's own files.
// Usage: npm run build:site. No runtime framework: static HTML, one stylesheet, and the component's own JS.

import { readFileSync, writeFileSync, mkdirSync, renameSync, rmSync, cpSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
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

const { SITE, PAGES, SECTIONS, MOUNTS, WORLDS, REDIRECTS, COPY, COPY_FILES, TEXT_FILES, HOLD, LISTINGS, LISTING_NOTES, LISTING_TITLES, folderUrl, RAW_MD, DOC_CONTENT, DOCS_HUB, CSP, HEADERS, ADDRESS_FILES, PASSING_IDS, LIVE_PAGE, NEXT_LIVE, KEPT_IDS } = await import('./config.mjs');
const { connectPolicy, connectProblems, splitPolicy } = await import('./policy.mjs');
const { checkSite, checkHeld } = await import('./check.mjs');
const { checkAddresses, collect, count, merge } = await import('./addresses.mjs');
const { checkSeo } = await import('./seo.mjs');
const { createLinks, readDocument, sizeLabel } = await import('./links.mjs');
const { createShell, markSvg } = await import('./shell.mjs');
const { esc } = await import('./paths.mjs');
const { descriptionOf, drawsLetter, kindOf, packageHtml, scriptsOf } = await import('./gallery/package.mjs');
const { REQUEST_LIMIT, galleryHtml, mostPictures } = await import('./gallery/gallery.mjs');
const { picture, readCatalog, sharp, stageCss } = await import('./gallery/catalog.mjs');
const { edges } = await import('./gallery/edges.mjs');
const { mouthsFor } = await import('./gallery/mouths.mjs');
const { foldSections, headingIds, linkSections, plainText, sectionNumber } = await import('./headings.mjs');
const { copyVendor } = await import('../tools/3d/copy-vendor.mjs');
const { copyVendor: copyWorldsVendor } = await import('../tools/worlds/copy-vendor.mjs');
const read = (p) => readDocument(ROOT, p);
const built = new Set(); // every page written, for sitemap.xml
const write = (sitePath, body, url = sitePath) => {
  if (sitePath.endsWith('/')) built.add(url);
  const file = join(DIST, sitePath.endsWith('/') ? `${sitePath}index.html` : sitePath);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
};

// ---------- what is served, and where a repository path lands on the site ----------

const { held, planned, planProblems, inPlannedFolder, hasDemo, urlFor, siteHref, sourceHref, listFolder } = createLinks(ROOT);
if (planProblems.length) {
  console.error(`site: ${planProblems.length} problem(s)`);
  for (const x of planProblems) console.error(`  ${x}`);
  process.exit(1);
}

const shell = createShell(ROOT);
const { VERSION, has } = shell;

// ---------- markdown ----------

function renderMarkdown(source, fromFile, kept = KEPT_IDS[fromFile]) {
  const headings = [];
  const idFor = headingIds(kept);
  const numbered = new Map();
  const renderer = new Renderer();
  renderer.heading = function ({ tokens, depth }) {
    const inner = this.parser.parseInline(tokens);
    const text = plainText(inner);
    const id = idFor(text);
    const number = sectionNumber(text);
    if (number) numbered.set(number, id);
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
  renderer.image = function (token) {
    siteHref(token.href, fromFile); // stops the build on an address that is not allowed
    return Renderer.prototype.image.call(this, token);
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

function sidebar(section, path) {
  const s = SECTIONS[section];
  if (!s) return '';
  const items = s.items.filter(([href]) => has(href));
  const links = items.map(([href, label]) => `<li><a href="${href}"${href === path ? ' aria-current="page"' : ''}>${esc(label)}</a></li>`).join('');
  return `<nav class="side" aria-label="${esc(s.label)}"><p class="side-title">${esc(s.label)}${section === 'spec' ? ` <span class="side-version">${esc(VERSION)}</span>` : ''}</p><ul>${links}</ul></nav>`;
}

function page({ path, title, description = SITE.description, nav, body, scripts = [], styles = [], bodyClass = '', bodyAttrs = '', csp = CSP }) {
  const fullTitle = path === '/' ? `${SITE.name}: avatars that show what an agent is doing` : `${title} · ${SITE.name}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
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
<meta property="og:image:alt" content="Avatar Spec: avatars that show what an agent is doing. Six sample avatars, each labeled with its state.">
<meta name="twitter:card" content="summary_large_image">
<link rel="preload" href="/type/anybody-headline.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/type/atkinson-text.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/brand/tokens.css">
<link rel="stylesheet" href="/type/type.css">
${styles.map((s) => `<link rel="stylesheet" href="${s}">`).join('\n')}
<link rel="stylesheet" href="/assets/site.css">
<script src="/assets/theme.js"></script>
<script type="module" src="/assets/folds.js"></script>
${scripts.map((s) => (typeof s === 'string' ? `<script type="module" src="${s}"></script>` : `<script${s.module ? ' type="module"' : ' defer'} src="${s.src}"></script>`)).join('\n')}
</head>
<body${bodyClass ? ` class="${bodyClass}"` : ''}${bodyAttrs}>
<a class="skip" href="#content">Skip to content</a>
${shell.header(nav, path)}
${body}
${shell.footer}
</body>
</html>
`;
}

// ---------- pages from markdown ----------

function listingHtml(dir) {
  const rows = listFolder(dir).map((f) => `<tr><td><a href="${f.href}"><code>${esc(f.name)}</code></a></td><td class="num">${sizeLabel(f)}</td></tr>`);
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

/** The link at the end of a page to the one to read after it. */
const nextHtml = (href, label) => `<p class="next"><a href="${href}">Next: ${esc(label)}<span aria-hidden="true"> →</span></a></p>`;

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
  const next = cfg.next ? nextHtml(...cfg.next) : '';
  const content = docLayout({ section: cfg.section, path: cfg.path, h1, toc, inner: `${body}\n${listing}\n${next}\n${source}` });
  write(cfg.path, page({ path: cfg.path, title: cfg.title, nav: cfg.nav, body: content }));
}

function buildListing(dir) {
  if (PAGES.some((p) => p.path === `/${dir}/`)) return;
  const path = folderUrl(dir);
  const section = dir.startsWith('schema') ? 'spec' : undefined;
  const nav = dir.startsWith('schema') ? 'spec' : undefined;
  const inner = `${LISTING_NOTES[dir] ? `<p>${esc(LISTING_NOTES[dir])}</p>` : ''}${listingHtml(dir)}
    <p class="doc-source">Source: <a href="${sourceHref(dir)}" rel="noreferrer"><code>${esc(dir)}/</code></a></p>`;
  const content = docLayout({ section, path, h1: LISTING_TITLES[dir] ? esc(LISTING_TITLES[dir]) : `<code>${esc(dir)}/</code>`, inner });
  write(`/${dir}/`, page({ path, title: LISTING_TITLES[dir] ?? `${dir}/`, nav, body: content }), path);
}

// ---------- home, getting started, gallery ----------

const STATES = ['idle', 'listening', 'thinking', 'working', 'speaking', 'needs-you', 'error', 'offline'];
const HERO_ROWS = [
  { pkg: 'moods-states', seed: 'scout', name: 'Scout', label: 'Moods', hero: true },
  { pkg: 'lorelei-states', seed: 'nova', name: 'Nova', label: 'Lorelei', ground: true },
  { pkg: 'open-peeps-states', seed: 'echo', name: 'Echo', label: 'Open Peeps', ground: true },
  { pkg: 'minimal-l0', seed: 'disc', name: 'Disc', label: 'Disc' },
];

// The wall the home page opens with: the part of demo/wall/index.html from its heading to its player, with its addresses
// made site paths and its heading one level down. Its script finds everything else from its own address.
function wallHtml() {
  const file = 'demo/wall/index.html', part = /<div class="lead"[\s\S]*<\/as-talk>/.exec(read(file));
  if (!part) throw new Error(`${file}: no wall`);
  return part[0].replace(/\s(src|srcset)="([^"]+)"/g, (all, attr, href) => ` ${attr}="${siteHref(href, file)}"`).replace(/<(\/?)h1\b/g, '<$1h2');
}

function buildHome() {
  const cols = STATES.map((state) => `<li class="state-col">
        <p class="state-name">${state}</p>
        <ul class="state-cells">${HERO_ROWS.map((r) => `<li${r.ground ? ' class="ground"' : ''}><as-avatar src="/packages/${r.pkg}/avatar.json" name="${r.seed}" state="${state}" attention="approval" size="64" trusted${r.hero ? ' hero' : ''}></as-avatar></li>`).join('')}</ul>
      </li>`).join('\n      ');
  const paths = [
    ['hosts', 'Render avatars', 'Show any agent\'s avatar in your app: one component, any package.', has('/docs/hosts/') ? '/docs/hosts/' : '/spec/#8-the-host-contract', 'get started'],
    ['authors', 'Make an avatar', 'Ship a package: an avatar.json and art, from one still image to a rigged 3D body.', has('/docs/authors/') ? '/docs/authors/' : '/gallery/', has('/docs/authors/') ? 'make a package' : 'see the packages'],
    ['producers', 'Emit state', 'Let your agent drive its avatar: six-field frames over Server-Sent Events.', has('/streams/') ? '/streams/' : '/stream/', has('/streams/') ? 'see the streams' : 'read the stream spec'],
  ].map(([k, h, d, href, cta]) => `<li class="path"><p class="path-kicker">${k}</p><h3>${h}</h3><p>${d}</p><a href="${href}">${cta}<span aria-hidden="true"> →</span></a></li>`).join('');
  // The four levels in order, then talking, which is not a level. A card needs its page.
  const levels = [
    ['L0', 'Still', 'One image per state.', '/gallery/'],
    ['L1', 'Animated face', '25 faces that blink and change mood.', '/gallery/'],
    ['L2', 'Sprite', 'A body that walks and gestures.', '/packages/toon-adventurer/'],
    ['L3', '3D', 'A rigged model with poses.', '/packages/understudy/'],
    ['draft', 'Talking', 'The same 25 faces and five more, with a voice.', '/gallery/voice/'],
  ].filter(([,,, href]) => has(href)).map(([l, h, d, href]) => `<li><span class="level">${l}</span><span class="level-name"><a href="${href}">${h}</a></span><span class="level-desc">${d}</span></li>`).join('');
  const body = `<main id="content" class="home">
  <section class="intro" aria-labelledby="intro-title">
    <h1 id="intro-title">Avatars that show what an agent is doing.</h1>
    <p class="lede">An open specification: eight states, one package format, one host contract. Any agent, any host.</p>
  </section>
  <ul class="actions">
    <li><a class="btn primary" href="${has('/docs/hosts/') ? '/docs/hosts/' : '/spec/'}">get started</a></li>
    <li><a class="btn" href="/spec/">read the spec</a></li>
  </ul>
  <section class="wall-sec" aria-labelledby="wall-title">
    ${wallHtml()}
    <p class="caption">One small file holds the words, the mouth timings and the interruption, and each body draws what it can. <a href="/gallery/voice/">More talking avatars</a> · <a href="/voice/">The voice standard, a draft</a></p>
    <p class="caption">The voices are computer-made, with Kokoro. Its makers don’t say where each voice comes from. <a href="/voice/sources/five-bodies/">Sources and licences</a></p>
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
  <section class="paths-sec" aria-labelledby="paths-title">
    <h2 id="paths-title" class="sec-title">Three ways in</h2>
    <ul class="paths">${paths}</ul>
  </section>
  ${nextHtml('/gallery/voice/', 'more talking avatars')}
</main>`;
  write('/', page({ path: '/', title: SITE.name, body, styles: ['/gallery/wall/wall.css'], scripts: ['/gallery/wall/start.js', '/component/as-avatar.js'], bodyClass: 'is-home' }));
}

function buildGettingStarted() {
  const { html, headings, title } = renderMarkdown(read('site/content/getting-started.md'), 'site/content/getting-started.md');
  const toc = tocHtml(headings, { depth: 2 });
  const live = `<figure class="live" aria-labelledby="live-cap">
      <div class="live-row">${['idle', 'working', 'needs-you'].map((s) => `<div class="live-cell"><as-avatar src="/packages/moods-states/avatar.json" name="scout" seed="scout" state="${s}" attention="approval" size="96" hero></as-avatar><span class="state-name">${s}</span></div>`).join('')}</div>
      <figcaption id="live-cap">The snippet above, live, with <code>state</code> set to three values.</figcaption>
    </figure>`;
  const body = html.replace('<p>{{live}}</p>', live);
  const content = docLayout({ section: 'docs', path: '/docs/hosts/', h1: esc(title), toc, inner: body });
  write('/docs/hosts/', page({ path: '/docs/hosts/', title, nav: 'docs', body: content, scripts: ['/component/as-avatar.js'] }));
}

const docContentFile = (name) => join(SITE_DIR, 'content', name);
function buildDocContent() {
  for (const [name, path, fallback] of DOC_CONTENT) {
    if (!has(path)) continue;
    const { html, headings, title } = renderMarkdown(read(`site/content/${name}`), `site/content/${name}`);
    const toc = headings.filter((h) => h.depth === 2).length >= 3 ? tocHtml(headings, { depth: 2 }) : '';
    const t = title || fallback;
    write(path, page({ path, title: t, nav: 'docs', body: docLayout({ section: 'docs', path, h1: esc(t), toc, inner: html }), scripts: ['/component/as-avatar.js'] }));
  }
}

// /docs/: the three ways in, pointing at what exists today.
function buildDocsHub() {
  const cards = DOCS_HUB.map(({ kicker: k, title: h, text: d, links }) => `<li class="path"><p class="path-kicker">${k}</p><h2>${h}</h2><p>${d}</p><ul>${links.filter(([href]) => has(href.split('#')[0])).map(([href, t]) => `<li><a href="${href}">${esc(t)}</a></li>`).join('')}</ul></li>`).join('');
  const npm = has('/docs/npm/') ? '<p>Install from npm: see <a href="/docs/npm/">npm packages</a>.</p>' : '';
  const inner = `<p class="lede">What would you like to do?</p><ul class="paths paths-docs">${cards}</ul>${npm}`;
  write('/docs/', page({ path: '/docs/', title: 'Docs', nav: 'docs', body: docLayout({ section: 'docs', path: '/docs/', h1: 'Docs', inner }) }));
}

// /brand/: the kit and its rules, from site/brand/.
function buildBrand() {
  const { html } = renderMarkdown(read('site/brand/BRAND.md'), 'site/brand/BRAND.md');
  const marks = `<div class="brand-marks">
    <figure><div class="brand-tile">${markSvg('mark-brand-a')}</div><figcaption><a href="/brand/mark.svg">mark.svg</a> · 20 px and up</figcaption></figure>
    <figure><div class="brand-tile">${markSvg('mark-brand-b', false)}</div><figcaption><a href="/brand/mark-16.svg">mark-16.svg</a> · under 20 px</figcaption></figure>
    <figure class="brand-wide"><div class="brand-tile brand-word"><span class="brand">${markSvg('mark-brand-c')}<span>avatarspec</span></span></div><figcaption>The wordmark, set in Anybody</figcaption></figure>
  </div>
  <div class="brand-type">
    <figure><div class="brand-tile"><span class="is-headline">Give any agent a face</span></div><figcaption>Anybody, for headlines</figcaption></figure>
    <figure><div class="brand-tile"><span class="is-text">See what it’s doing at a glance.</span></div><figcaption>Atkinson Hyperlegible Next, for everything else</figcaption></figure>
    <figure><div class="brand-tile"><code class="is-code">state="thinking"</code></div><figcaption>Atkinson Hyperlegible Mono, for code</figcaption></figure>
  </div>`;
  const inner = `${marks}${html}<p class="doc-source">Files: <a href="/brand/tokens.css"><code>tokens.css</code></a> · <a href="/brand/mark.svg"><code>mark.svg</code></a> · <a href="/brand/mark-16.svg"><code>mark-16.svg</code></a> · <a href="/favicon.svg"><code>favicon.svg</code></a> · fonts, all under the SIL Open Font License: <a href="/type/licenses/Anybody-OFL.txt">Anybody</a>, <a href="/type/licenses/Atkinson-Hyperlegible-Next-OFL.txt">Atkinson Hyperlegible Next</a>, <a href="/type/licenses/Atkinson-Hyperlegible-Mono-OFL.txt">Atkinson Hyperlegible Mono</a></p>`;
  write('/brand/', page({ path: '/brand/', title: 'Brand', body: docLayout({ section: 'project', path: '/brand/', h1: 'Brand', inner }) }));
}

// The gallery and a page for each package, from the packages' own catalog (site/gallery/).
const inRepo = (p) => existsSync(join(ROOT, p));

// The colour behind an avatar: the package's own, or the one its picture ends in. `open` is a picture that needs no tile.
function withStage(p) {
  const { colour, open } = edges(readFileSync(join(ROOT, picture(p, 'still', 'idle').slice(1))));
  return { ...p, open, stage: p.stage ?? p.ground ?? colour ?? undefined };
}

/** A character of ours can come with a picture for its stage and a line of its own, in demo/3d/<name>/. */
function toyPage(p, manifest) {
  const own = (file) => (inRepo(`demo/3d/${p.slug}/${file}`) ? `/gallery/3d/${p.slug}/${file}` : undefined);
  const { file } = manifest.body.model, model = listFolder(`packages/${p.slug}`).find((f) => f.name === file);
  if (!model) throw new Error(`${p.slug}: its model, ${file}, is not in its folder`);
  return { poster: own('poster.webp'), line: own('hello.ndjson'), model: { href: model.href, size: sizeLabel(model) } };
}

/** What a package's page needs from the package's folder. */
function packagePage(p, manifest) {
  const dir = `packages/${p.slug}`, kind = kindOf(p, manifest), folder = p.slug.split('/').pop();
  const file = `demo/voice/faces/${folder.replace(/-states$/, '')}.json`, face = inRepo(file) ? JSON.parse(read(file)) : null;
  const generative = kind === 'generative', { renderer } = manifest, style = generative ? JSON.parse(read(`${dir}/${renderer.definition}`)) : null;
  const list = (at) => listFolder(`${dir}/${at}`.replace(/\/$/, '')).map((f) => ({ name: `${at}${f.name}`, href: f.href, size: sizeLabel(f) }));
  const inside = readdirSync(join(ROOT, dir), { withFileTypes: true }).filter((e) => e.isDirectory() && e.name !== 'samples').map((e) => `${e.name}/`);
  const mouths = generative && face && p.capabilities.includes('talks') ? mouthsFor(face, renderer, style) : null;
  return {
    kind, seed: p.preview.seed ?? p.name, mouths, letter: generative && drawsLetter(style), source: sourceHref(dir),
    talks: generative ? !!mouths : p.format === '3d' ? p.capabilities.includes('talks') : !!face,
    ...(kind === 'toy' && toyPage(p, manifest)),
    face: face && urlFor(file),
    samples: generative ? JSON.parse(read(`${dir}/samples/index.json`)).avatars.filter((a) => /^[0-9a-f]{64}$/.test(a.hash)).map((a) => ({ name: a.name, picture: `/${dir}/samples/${a.hash}/idle.svg` })) : [],
    files: ['', ...inside].flatMap(list),
    sharp: (state) => sharp(p, state, inRepo),
  };
}

function buildGallery() {
  const words = JSON.parse(read('site/gallery/words.json'));
  const packages = readCatalog(ROOT, words).map(withStage);
  if (mostPictures(packages) > REQUEST_LIMIT) throw new Error(`/gallery/: a visit could ask for ${mostPictures(packages)} pictures, over the limit of ${REQUEST_LIMIT}`);
  // The old packages page moved to /docs/packages/, and its link targets answer here too.
  const { headings } = renderMarkdown(read('packages/PACKAGES.md'), 'packages/PACKAGES.md');
  const made = [['howto-title', '/docs/hosts/', 'Use one in your app'], ...headings.filter((h) => h.depth > 1).map((h) => [h.id, `/docs/packages/#${h.id}`, plainText(h.html)])];
  const styles = ['/assets/gallery.css'];
  write('/assets/gallery.css', `${read('site/gallery/gallery.css')}${stageCss(packages)}`);
  write('/gallery/', page({ path: '/gallery/', title: words.gallery.title, description: words.gallery.description.replace('{count}', packages.length), nav: 'gallery', body: galleryHtml(packages, words, made), styles, scripts: ['/assets/gallery.js'] }));
  write('/assets/package.css', read('site/gallery/package.css'));
  write('/as-avatar.js', read('component/dist/as-avatar.js')); // the component as one file, for other people's pages
  for (const p of packages) {
    const manifest = JSON.parse(read(`packages/${p.slug}/avatar.json`)), found = packagePage(p, manifest);
    write(`/packages/${p.slug}/`, page({ path: `/packages/${p.slug}/`, title: p.name, description: descriptionOf(p, manifest, words), nav: 'gallery', body: packageHtml(p, manifest, packages, words, found), styles: [...styles, '/assets/package.css'], scripts: scriptsOf(found.kind) }));
  }
}

// A mounted section's tabs: its overview and each demo folder that exists. A world's page lists only the worlds.
function mountTabs(m, current) {
  const worlds = m.from === 'demo' && WORLDS.some((w) => current === `/${m.to}/${w.dir}/`);
  const tabs = (worlds ? WORLDS.map((w) => [w.dir, w.name]) : m.tabs).filter(([dir]) => !dir || hasDemo(`${m.from}/${dir}`));
  if (tabs.length < 2) return '';
  const links = tabs.map(([dir, label]) => {
    const href = `/${m.to}/${dir ? `${dir}/` : ''}`;
    return `<li><a href="${href}"${href === current ? ' aria-current="page"' : ''}>${esc(label)}</a></li>`;
  }).join('');
  return `<nav class="tabs" aria-label="${worlds ? 'Worlds' : esc(m.label)}"><ul>${links}</ul></nav>`;
}

// A demo page (the minimal-chrome rule: it carries content, data and its own logic) set in the site's shell,
// written over its own copied index.html so every path it resolves against the page still works.
// Its stylesheets and scripts keep their order, without the ones marked data-own-page, which are for the page alone; relative links become site paths; its own header, main and
// footer become plain blocks inside the site's landmarks; its <body> data attributes move to the site's body.
// A page whose body says data-look="own" keeps its own buttons and text, without the site's styles for demos.
function wrapDemo(m, dir) {
  const srcFile = `${dir}/index.html`;
  const src = read(srcFile);
  const head = (/<head>([\s\S]*?)<\/head>/.exec(src) || [, ''])[1];
  const bodyMatch = /<body([^>]*)>([\s\S]*)<\/body>/.exec(src);
  if (!bodyMatch) throw new Error(`${srcFile}: no <body>`);
  const title = ((/<title>([\s\S]*?)<\/title>/.exec(head) || [, m.label])[1]).trim();
  const abs = (href) => siteHref(href, srcFile);
  const styles = [...head.matchAll(/<link[^>]+rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g)].filter((x) => !/\sdata-own-page[\s>]/.test(x[0])).map((x) => abs(x[1]));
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
  const body = `<main id="content" class="demo">${mountTabs(m, path)}<div class="${bodyAttrs.includes('data-look="own"') ? 'demo-own' : 'demo-body'}">${inner}</div></main>`;
  write(path, page({ path, title, nav: WORLDS.some((w) => `${m.from}/${w.dir}` === dir) ? 'worlds' : m.nav, body, styles, scripts, bodyClass: `is-demo is-${m.to}`, bodyAttrs, ...(dir === LIVE_PAGE.from && { csp: connectPolicy(CSP, LIVE_PAGE.connect) }) }));
}

// The overview of a mounted folder is its README, or the shorter page in site/content/ named after the mount. That page
// takes what it shares with the README from there: {{first words}} stands for the README's block that starts with them.
function overview(m) {
  const file = `${m.from}/README.md`, short = `site/content/${m.to}.md`, readme = read(file);
  if (!existsSync(join(ROOT, short))) return renderMarkdown(readme, file);
  const blocks = readme.split(/\n{2,}/);
  const source = read(short).replace(/^\{\{(.+)\}\}$/gm, (all, start) => {
    const found = blocks.find((b) => b.startsWith(start));
    if (!found) throw new Error(`${short}: nothing in ${file} starts with ${JSON.stringify(start)}`);
    return found;
  });
  const { html, title } = renderMarkdown(source, file, KEPT_IDS[short]); // its links are the README's
  return { html: foldSections(html, m.folded ?? []), title };
}

function buildMounts() {
  for (const m of MOUNTS) {
    if (!existsSync(join(ROOT, m.from))) continue;
    if (existsSync(join(ROOT, m.from, 'README.md'))) {
      const file = `${m.from}/README.md`;
      const { html, title } = overview(m);
      const inner = `${mountTabs(m, `/${m.to}/`)}<article class="prose">${title ? `<h1>${new Marked().parseInline(title)}</h1>` : ''}${html}<p class="doc-source">Source: <a href="${sourceHref(file)}" rel="noreferrer"><code>${esc(file)}</code></a></p></article>`;
      write(`/${m.to}/`, page({ path: `/${m.to}/`, title: m.label, nav: m.nav, body: `<main id="content" class="demo is-hub">${inner}</main>` }));
    }
    for (const [dir] of m.tabs) if (dir && hasDemo(`${m.from}/${dir}`)) wrapDemo(m, `${m.from}/${dir}`);
  }
}

// The places where avatars meet, one card each.
function buildWorlds() {
  const lede = 'Places where avatars meet, move and talk to each other.';
  const image = (src, size, only = '') => `<img${only && ` class="${only}"`} src="/gallery/${src}" alt="" width="${size[0]}" height="${size[1]}" loading="lazy">`;
  const cards = WORLDS.filter((w) => hasDemo(`demo/${w.dir}`)).map((w) => `<li><a href="/gallery/${w.dir}/">${w.dark ? image(w.picture, w.size, 'in-light') + image(w.dark, w.size, 'in-dark') : image(w.picture, w.size)}<span class="name">${esc(w.name)}</span><span class="text">${esc(w.text)}</span></a></li>`).join('');
  write('/worlds/', page({ path: '/worlds/', title: 'Worlds', description: lede, nav: 'worlds', body: `<main id="content" class="demo worlds-page"><h1>Worlds</h1><p class="lede">${lede}</p><ul class="worlds">${cards}</ul></main>` }));
}

function buildLicense() {
  const content = `<main id="content" class="doc">
  <article class="prose">
    <h1>License</h1>
    <p>The specification text, schemas, code and tests are under the Apache License 2.0, below. The sample art and fixtures are under <a href="/LICENSES/CC0-1.0.txt">CC0 1.0</a>, except the four people in the <a href="/gallery/worlds/corner/">street corner</a>: they are Microsoft's, under the <a href="/gallery/worlds/people/LICENSE.md">MIT license</a>. Neither license covers the Avatar Spec name: see <a href="/governance/trademarks/">Trademarks</a>.</p>
    <pre class="license">${esc(read('LICENSE'))}</pre>
  </article>
</main>`;
  write('/license/', page({ path: '/license/', title: 'License', body: content }));
}

function buildNotFound() {
  const content = `<main id="content" class="doc">
  <article class="prose">
    <h1>Page not found</h1>
    <p>There’s no page here. Try the <a href="/">home page</a> or the <a href="/gallery/">gallery</a>.</p>
  </article>
</main>`;
  writeFileSync(join(DIST, '404.html'), page({ path: '/404.html', title: 'Page not found', body: content }));
}

// ---------- llms.txt, headers ----------

function buildLlms() {
  const lines = [
    `# ${SITE.name}`,
    '',
    `> ${SITE.description}`,
    '',
    `Version ${VERSION.replace(' · ', ', ')}. Specification text, schemas and code: Apache-2.0. Sample art: CC0 1.0, except the street corner's people: MIT, Microsoft.`,
    '',
    '## Specification',
    '',
    `- [SPEC.md](${SITE.origin}/SPEC.md): the core. States, precedence and time to live, the expression record, extensions, fidelity levels, the avatar package and avatar.json, the host contract, conformance and versioning.`,
    `- [STREAM.md](${SITE.origin}/STREAM.md): the state protocol. Frames, event types, ordering and resume, and the Server-Sent Events binding.`,
    `- [SCENE.md](${SITE.origin}/SCENE.md): companion. Bodies, pose and path events, facing and gaze, and the avatar-to-avatar handshake.`,
    `- [VOICE.md](${SITE.origin}/VOICE.md): draft companion with its own version. How speech drives a face: five messages, 15 mouth shapes, the clock, interruptions and captions.`,
    `- [PERFORMANCE.md](${SITE.origin}/PERFORMANCE.md): draft companion. The file that records a conversation so that it plays the same way every time.`,
    `- [VOICE-ADAPTERS.md](${SITE.origin}/VOICE-ADAPTERS.md): informative notes on voice services, from their documents and not tried.`,
    `- [ADAPTERS.md](${SITE.origin}/ADAPTERS.md): informative mappings (page: ${SITE.origin}/mappings/). How common agent runtimes map onto the vocabulary.`,
    '',
    '## Schemas',
    '',
    ...['schema/0.1', 'schema/voice/0.1'].flatMap((dir) => readdirSync(join(ROOT, dir)).filter((n) => n.endsWith('.json')).sort().map((n) => `- [${n}](${SITE.origin}/${dir}/${n})`)),
    '',
    '## Reference code',
    '',
    `- [resolver.mjs](${SITE.origin}/resolver/resolver.mjs): the reference resolver, with normative vectors at ${SITE.origin}/resolver/vectors.json`,
    `- [as-avatar.js](${SITE.origin}/component/as-avatar.js): the reference web component; documentation at ${SITE.origin}/docs/component/`,
    `- [as-talk.js](${SITE.origin}/voice/dist/as-talk.js): the reference player for talking avatars, one file; documentation at ${SITE.origin}/docs/talking/`,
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

const CORS = ['voice/dist', 'gallery/voice'];
function buildHeaders() {
  const missing = TEXT_FILES.filter((f) => !existsSync(join(DIST, f)));
  if (missing.length) throw new Error(`TEXT_FILES in site/config.mjs names files that are not published: ${missing.join(', ')}`);
  const headers = Object.entries(HEADERS).map(([key, value]) => ({ key, value }));
  const vercel = {
    $schema: 'https://openapi.vercel.sh/vercel.json',
    cleanUrls: false,
    trailingSlash: true,
    redirects: REDIRECTS.map(([source, destination, permanent = true]) => ({ source, destination, permanent })),
    headers: [
      { source: '/(.*)', headers },
      { source: '/schema/(.*)', headers: [{ key: 'Access-Control-Allow-Origin', value: '*' }] },
      // The voice player and its sample conversation, so that the first example in its documentation works in any page.
      ...CORS.map((dir) => ({ source: `/${dir}/(.*)`, headers: [{ key: 'Access-Control-Allow-Origin', value: '*' }] })),
      { source: '/(.*)\\.mjs', headers: [{ key: 'Content-Type', value: 'text/javascript; charset=utf-8' }] },
      // The host adds a slash to an address with no ending, so each rule covers both forms.
      ...TEXT_FILES.map((f) => ({ source: `/${f}(/?)`, headers: [{ key: 'Content-Type', value: 'text/plain; charset=utf-8' }] })),
    ],
  };
  // With the Next.js pages, site/join.mjs writes every policy that isn't the site's own.
  if (LIVE_PAGE.on && !NEXT_LIVE) vercel.headers = splitPolicy(vercel.headers, 'Content-Security-Policy', new Map([[LIVE_PAGE.path, connectPolicy(HEADERS['Content-Security-Policy'], LIVE_PAGE.connect)]]));
  writeFileSync(join(DIST, 'vercel.json'), `${JSON.stringify(vercel, null, 2)}\n`);
  const twin = ['/*', ...Object.entries(HEADERS).map(([k, v]) => `  ${k}: ${v}`), '/schema/*', '  Access-Control-Allow-Origin: *', ...CORS.flatMap((dir) => [`/${dir}/*`, '  Access-Control-Allow-Origin: *']), ''].join('\n');
  writeFileSync(join(DIST, '_headers'), twin);
}

// ---------- copy ----------

const STYLES = ['base.css', 'shell.css', 'pages.css', 'cards.css', 'prose.css', 'more.css', 'folds.css', 'worlds.css'];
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
  cpSync(join(SITE_DIR, 'type'), join(DIST, 'type'), { recursive: true });
  for (const f of [...COPY_FILES, ...planned]) {
    mkdirSync(dirname(join(DIST, f)), { recursive: true });
    cpSync(join(ROOT, f), join(DIST, f));
  }
  for (const f of RAW_MD) cpSync(join(ROOT, f), join(DIST, f));
  cpSync(join(SITE_DIR, 'assets'), join(DIST, 'assets'), { recursive: true });
  // One stylesheet, kept in parts so the Next.js pages can use the ones they share.
  writeFileSync(join(DIST, 'assets', 'site.css'), STYLES.map((f) => readFileSync(join(SITE_DIR, 'styles', f), 'utf8')).join(''));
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
for (const cfg of PAGES) buildDocPage(cfg);
for (const dir of LISTINGS) buildListing(dir);
buildHome();
buildGettingStarted();
buildDocContent();
buildDocsHub();
buildBrand();
buildMounts();
buildGallery();
buildWorlds();
buildLicense();
buildNotFound();
buildLlms();
buildSitemap();
buildHeaders();
copyVendor(DIST, urlFor('demo')); // the 3D demo's pinned libraries, from node_modules, checked in the folder that is served
copyWorldsVendor(DIST, urlFor('demo')); // the same for the worlds

// A step that writes into a mounted folder by its repository path (dist/demo/…) lands in the mount instead.
for (const m of MOUNTS) {
  const stray = join(DIST, m.from);
  if (!existsSync(stray)) continue;
  cpSync(stray, join(DIST, m.to), { recursive: true });
  rmSync(stray, { recursive: true, force: true });
}

const problems = [...checkSite(DIST, [{ source: SITE.source, root: ROOT }, { source: SITE.packagesSource, root: join(ROOT, 'packages') }]), ...checkHeld(DIST, HOLD, ROOT, MOUNTS)];
if (!NEXT_LIVE) problems.push(...connectProblems(new Map(readdirSync(DIST, { recursive: true }).map(String).filter((f) => f.endsWith('.html')).map((f) => [`/${f.split('\\').join('/')}`, readFileSync(join(DIST, f), 'utf8')])), JSON.parse(readFileSync(join(DIST, 'vercel.json'), 'utf8')).headers, LIVE_PAGE.on ? LIVE_PAGE.path : null, LIVE_PAGE.connect, { header: HEADERS['Content-Security-Policy'], meta: CSP }));
const addresses = JSON.parse(readFileSync(join(SITE_DIR, 'addresses.json'), 'utf8'));
problems.push(...checkAddresses(DIST, addresses), ...checkSeo(DIST, SITE.origin));
const fresh = count(merge(addresses, collect(DIST, { keep: ADDRESS_FILES, passing: PASSING_IDS }))) - count(addresses);
if (problems.length) {
  console.error(`site: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
renameSync(DIST, OUT);
console.log(`site: built ${relative(ROOT, OUT)} (${VERSION})`);
if (fresh) console.log(`site: ${fresh} new address(es) not in site/addresses.json yet; add them with npm run site:addresses`);
