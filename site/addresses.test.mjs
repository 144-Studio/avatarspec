// Tests for the list of published addresses. Run: node --test site/addresses.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { checkAddresses, checkLive, collect, compareBuilds, count, merge } from './addresses.mjs';

const SITE = {
  'index.html': '<h1 id="home">Home</h1><a href="/spec/#states">States</a><a href="notes/#aside">Aside</a><a href="https://x.test/#far">Far</a>',
  'spec/index.html': '<h1>Spec</h1><h2 id="states">States</h2><div id="internal"></div><h2 class="x" id="a&amp;b">A</h2>',
  'notes/index.html': '<p id="aside">Aside</p><p id="other">Other</p>',
  'schema/0.1/index.html': '<h2 id="files">Files</h2>',
  'schema/0.1/avatar.json': '{}',
  'app.js': '1',
  'vercel.json': JSON.stringify({ redirects: [{ source: '/old/', destination: '/spec/' }] }),
};
const keep = (p) => p.startsWith('/schema/');

function lay(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'site-addresses-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [p, text] of Object.entries(files)) {
    if (text === null) continue;
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), text);
  }
  return dir;
}

test('collects pages, saved link targets, chosen files and redirects', (t) => {
  assert.deepEqual(collect(lay(t, SITE), { keep }), {
    pages: { '/': ['home'], '/notes/': ['aside'], '/schema/0.1': ['files'], '/spec/': ['a&b', 'states'] },
    files: ['/schema/0.1/avatar.json'],
    redirects: { '/old/': '/spec/' },
  });
});

test('a link target that is only there for now is left out', (t) => {
  const { pages } = collect(lay(t, SITE), { keep, passing: (page, id) => page === '/spec/' && id === 'states' });
  assert.deepEqual(pages['/spec/'], ['a&b']);
});

test('an unchanged build, and one that only adds, pass', (t) => {
  const list = collect(lay(t, SITE), { keep });
  assert.deepEqual(checkAddresses(lay(t, SITE), list), []);
  assert.deepEqual(checkAddresses(lay(t, { ...SITE, 'new/index.html': '<h1 id="n">New</h1>' }), list), []);
});

test('a lost page, link target, file or redirect fails', (t) => {
  const list = collect(lay(t, SITE), { keep });
  const lost = (change) => checkAddresses(lay(t, { ...SITE, ...change }), list).map((p) => p.split(': ')[0]);
  assert.deepEqual(lost({ 'notes/index.html': null }), ['/notes/']);
  assert.deepEqual(lost({ 'spec/index.html': '<h2 id="state">States</h2><h2 id="a&amp;b">A</h2>' }), ['/spec/#states']);
  assert.deepEqual(lost({ 'schema/0.1/avatar.json': null }), ['/schema/0.1/avatar.json']);
  assert.deepEqual(lost({ 'vercel.json': '{}' }), ['/old/']);
});

test('a page may move behind a redirect if its link targets move with it', (t) => {
  const list = collect(lay(t, SITE), { keep });
  const moved = (html) => ({ ...SITE, 'notes/index.html': null, 'aside/index.html': html, 'vercel.json': JSON.stringify({ redirects: [{ source: '/old/', destination: '/spec/' }, { source: '/notes/', destination: '/aside/' }] }) });
  assert.deepEqual(checkAddresses(lay(t, moved('<p id="aside">Aside</p>')), list), []);
  assert.equal(checkAddresses(lay(t, moved('<p>Aside</p>')), list).length, 1);
});

test('merging adds and never drops', () => {
  const a = { pages: { '/': ['x'] }, files: ['/a'], redirects: { '/o/': '/' } };
  const b = { pages: { '/': ['y'], '/b/': [] }, files: ['/b'], redirects: {} };
  const both = merge(a, b);
  assert.deepEqual(both, { pages: { '/': ['x', 'y'], '/b/': [] }, files: ['/a', '/b'], redirects: { '/o/': '/' } });
  assert.equal(count(both) - count(a), 3);
});

test('compares two builds file by file', (t) => {
  const b = lay(t, { ...SITE, 'app.js': '2', 'notes/index.html': null, 'more.txt': 'x' });
  assert.deepEqual(compareBuilds(lay(t, SITE), b), { removed: ['/notes/index.html'], added: ['/more.txt'], changed: ['/app.js'], same: 5 });
  assert.throws(() => compareBuilds(b, lay(t, Object.fromEntries(Object.keys(SITE).map((p) => [p, null])))), /is empty/);
});

test('checks a running site, and reports a request that fails', async () => {
  const list = { pages: { '/': ['home', 'gone'], '/down/': [] }, files: ['/a.json', '/b.json'], redirects: { '/old/': '/', '/bad/': '/' } };
  const fetch = async (url) => {
    const p = new URL(url).pathname;
    if (p === '/') return new Response('<h1 id="home">Home</h1>');
    if (p === '/a.json') return new Response('{}');
    if (p === '/old/') return new Response(null, { status: 308, headers: { location: '/' } });
    if (p === '/down/') throw new Error('refused');
    return new Response('', { status: 404 });
  };
  assert.deepEqual(await checkLive('https://x.test', list, { fetch }), ['/#gone: not on the page', '/b.json: 404', '/bad/: does not redirect to /', 'request failed: refused']);
});
