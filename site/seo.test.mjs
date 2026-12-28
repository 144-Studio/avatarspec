// Tests for the search and link preview checks. Run: node --test site/seo.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { checkSeo } from './seo.mjs';

const O = 'https://x.test';
const html = (path, title) => `<!doctype html><html lang="en"><head><title>${title}</title><meta name="description" content="About"><link rel="canonical" href="${O}${path}">
<meta property="og:type" content="website"><meta property="og:site_name" content="X"><meta property="og:title" content="${title}"><meta property="og:description" content="About">
<meta property="og:url" content="${O}${path}"><meta property="og:image" content="${O}/card.png"><meta name="twitter:card" content="summary"></head><body><h1>${title}</h1></body></html>`;
const SITE = {
  'index.html': html('/', 'Home'),
  'v/0.1/index.html': html('/v/0.1', 'Version'),
  'card.png': 'x',
  'sitemap.xml': `<urlset><url><loc>${O}/</loc></url><url><loc>${O}/v/0.1</loc></url></urlset>`,
  'robots.txt': `Sitemap: ${O}/sitemap.xml\n`,
};

function check(t, change = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'site-seo-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [p, text] of Object.entries({ ...SITE, ...change })) {
    if (text === null) continue;
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), text);
  }
  return checkSeo(dir, O);
}

test('a complete site passes', (t) => assert.deepEqual(check(t), []));

test('each missing or wrong tag is reported', (t) => {
  const home = SITE['index.html'];
  const broken = (from, to) => check(t, { 'index.html': home.replace(from, to) });
  assert.match(broken(' lang="en"', '')[0], /no lang/);
  assert.match(broken('<title>Home</title>', '')[0], /<title>/);
  assert.match(broken('<title>Home<', '<title>Version<')[0], /same <title>/);
  assert.match(broken('<title>Home<', '<title>Home · X · X<')[0], /name twice/);
  assert.match(broken('<h1>', '<h1>One</h1><h1>')[0], /2 <h1>/);
  assert.match(broken(`rel="canonical" href="${O}/"`, `rel="canonical" href="${O}/home/"`)[0], /canonical/);
  assert.match(broken('<meta name="description" content="About">', '')[0], /description/);
  assert.match(broken('/card.png', '/none.png')[0], /og:image/);
  assert.match(broken('</head>', '<meta name="robots" content="noindex"></head>')[0], /not to list/);
});

test('the sitemap lists every page and nothing else, and robots.txt names it', (t) => {
  assert.match(check(t, { 'new/index.html': html('/new/', 'New') })[0], /new\/ is missing/);
  assert.match(check(t, { 'v/0.1/index.html': null })[0], /is not a page/);
  assert.match(check(t, { 'robots.txt': null })[0], /robots/);
});
