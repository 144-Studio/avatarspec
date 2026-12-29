// Compares this project's pages with the same pages in site/dist: title, metadata, headings and their addresses,
// links, and text. While two builders can make these pages, they must say the same thing.
// Usage: npm run build:site at the repository root, npm run build here, then node compare.mjs
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const HERE = import.meta.dirname;
const OLD = join(HERE, '../dist');
const NEW = join(HERE, 'out');

const ENTITIES = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&', nbsp: '\u00a0' };
const decode = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, hex, dec, name) => (
  hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ENTITIES[name] ?? m));
const attributes = (tag) => Object.fromEntries([...tag.matchAll(/\s([\w:-]+)(?:="([^"]*)")?/g)].map((m) => [m[1].toLowerCase(), decode(m[2] ?? '')]));

// Parts of a page that are not its text: menus, buttons, icons and scripts, and the line on a part that opens. What is inside one counts.
const SKIP = new Set(['nav', 'summary', 'button', 'svg', 'script', 'style']);
const VOID = new Set(['br', 'img', 'hr', 'input', 'meta', 'link', 'wbr']);

/** What a page says, read from its HTML. */
export function readPage(html) {
  const head = html.slice(0, html.indexOf('</head>'));
  const meta = {};
  for (const [tag] of head.matchAll(/<(?:meta|link)\s[^>]*>/g)) {
    const a = attributes(tag);
    const name = a.property ?? a.name;
    if (name) meta[name] = a.content;
    else if (a.rel === 'canonical') meta.canonical = a.href;
    else if (/icon/.test(a.rel ?? '')) meta[`${a.rel} ${a.href}`] = `${a.type ?? ''} ${a.sizes ?? ''}`;
  }
  // These two belong to each builder's own styling and set-up.
  delete meta['color-scheme'];
  delete meta['next-size-adjust'];
  // Next.js repeats the og: values for Twitter, which reads the og: ones anyway. Only a different value matters.
  for (const key of Object.keys(meta)) {
    if (key.startsWith('twitter:') && meta[key] === meta[key.replace('twitter:', 'og:')]) delete meta[key];
  }

  const page = { title: decode(/<title>([^<]*)/.exec(head)?.[1] ?? ''), meta, headings: [], links: [], text: '' };
  const start = html.search(/<article[\s>]/);
  let skip = 0;
  let heading = null;
  const article = html.slice(start, html.indexOf('</article>', start)).replace(/<a class="anchor"[^>]*>#<\/a>/g, '')
    .replace(/<details class="fold (?:side|toc)-fold">[\s\S]*?<\/details>/g, '');
  for (const [token] of article.matchAll(/<[^>]+>|[^<]+/g)) {
    const name = /^<\/?([\w-]+)/.exec(token)?.[1];
    if (!name) {
      if (skip || token.startsWith('<')) continue;
      page.text += decode(token);
      if (heading) heading.text += decode(token);
      continue;
    }
    const closes = token.startsWith('</');
    if (SKIP.has(name)) skip += closes ? -1 : token.endsWith('/>') ? 0 : 1;
    if (skip || VOID.has(name)) continue;
    if (/^h[1-6]$/.test(name)) {
      if (closes) heading = null;
      else page.headings.push(heading = { level: name, id: attributes(token).id ?? null, text: '' });
    }
    // A heading's link to itself is decoration, and each builder draws its own.
    if (name === 'a' && !closes && !heading) page.links.push(`${attributes(token).href} ${attributes(token).rel ?? ''}`.trim());
  }
  page.text = page.text.replace(/\s+/g, '');
  page.headings = page.headings.map((h) => `${h.level}#${h.id ?? ''} ${h.text.replace(/\s+/g, ' ').trim()}`);
  return page;
}

const firstDifference = (a, b) => {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const near = (x) => JSON.stringify(typeof x === 'string' ? x.slice(Math.max(0, i - 20), i + 40) : x[i]);
  return `today ${near(a)}, here ${near(b)}`;
};

/** Every way two versions of a page differ. */
export function differences(before, after) {
  const problems = [];
  if (before.title !== after.title) problems.push(`title: ${firstDifference(before.title, after.title)}`);
  for (const key of new Set([...Object.keys(before.meta), ...Object.keys(after.meta)])) {
    if (before.meta[key] !== after.meta[key]) problems.push(`${key}: today ${JSON.stringify(before.meta[key])}, here ${JSON.stringify(after.meta[key])}`);
  }
  for (const key of ['headings', 'links', 'text']) {
    if (String(before[key]) !== String(after[key])) problems.push(`${key}: ${firstDifference(before[key], after[key])}`);
  }
  return problems;
}

if (import.meta.main) {
  // After the join, site/dist holds these same pages, and comparing them with themselves would prove nothing.
  if (existsSync(join(OLD, '_next'))) {
    console.error('compare: site/dist already has these pages joined in. Run npm run build:site first.');
    process.exit(1);
  }
  const pages = readdirSync(NEW, { recursive: true }).filter((f) => f.endsWith('/index.html') && !/^(404|_not-found)\//.test(f)).sort();
  let failed = 0;
  let headings = 0;
  let links = 0;
  for (const file of pages) {
    const before = existsSync(join(OLD, file)) && readPage(readFileSync(join(OLD, file), 'utf8'));
    const after = readPage(readFileSync(join(NEW, file), 'utf8'));
    headings += after.headings.length;
    links += after.links.length;
    const problems = before ? differences(before, after) : ['not in site/dist'];
    if (!after.text) problems.push('no text found');
    failed += problems.length;
    for (const p of problems) console.error(`compare: /${file.replace(/index\.html$/, '')}: ${p}`);
  }
  // Only pages move. A file beside one (a schema, a brand file, a licence) stays the file the site already serves.
  const own = new Set([...pages, '404.html']);
  const clashes = readdirSync(NEW, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => relative(NEW, join(e.parentPath, e.name)))
    .filter((f) => !own.has(f) && existsSync(join(OLD, f)));
  failed += clashes.length;
  for (const f of clashes) console.error(`compare: /${f}: would replace a file the site already serves`);
  if (failed || !pages.length) {
    console.error(`compare: ${pages.length} pages, ${failed} differences`);
    process.exitCode = 1;
  } else {
    console.log(`compare: ${pages.length} pages say the same as today's: ${headings} headings, ${links} links`);
  }
}
