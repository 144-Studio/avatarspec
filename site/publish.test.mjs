// The check on the finished site: node --test site/publish.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listOf, publishProblems, recordOf, rootConfig, shortList } from './publish.mjs';

const built = { $schema: 's', cleanUrls: false, trailingSlash: true, redirects: [{ source: '/a/', destination: '/b/', permanent: true }], headers: [{ source: '/(.*)', headers: [{ key: 'X', value: '1' }] }] };
const list = 'aa  index.html\nbb  x/y.js\n', good = { root: rootConfig(built), built, list, recorded: recordOf(list) };

test('the recorded site passes', () => {
  assert.deepEqual(publishProblems(good), []);
  assert.equal(recordOf(list).slice(64), '  2 files\n');
});

test('a changed, missing or extra file fails', () => {
  for (const other of ['aa  index.html\ncc  x/y.js\n', 'aa  index.html\n', `${list}dd  z\n`]) assert.equal(publishProblems({ ...good, list: other }).length, 1);
});

test('any other key fails, except the two the host adds while it builds', () => {
  for (const k of ['rewrites', 'functions', 'crons', 'ignoreCommand', 'name', 'version']) {
    const root = { ...good.root, [k]: 'x' };
    assert.equal(publishProblems({ ...good, root }).length, 1, k);
    assert.equal(publishProblems({ ...good, root, onHost: true }).length, ['name', 'version'].includes(k) ? 0 : 1, k);
  }
});

test('each key is compared', () => {
  const changed = { cleanUrls: true, trailingSlash: false, redirects: [], headers: [], framework: 'nextjs', installCommand: 'npm install', buildCommand: 'true', outputDirectory: '.', git: {} };
  for (const [k, v] of Object.entries(changed)) assert.deepEqual(publishProblems({ ...good, root: { ...good.root, [k]: v } }), [`vercel.json: "${k}" is not what the build made`]);
  const { git, ...without } = good.root;
  assert.equal(publishProblems({ ...good, root: without }).length, 1);
});

test('a failed check lists the files, with one line for each package', () => {
  assert.deepEqual(shortList('aa  index.html\nbb  packages/index.html\ncc  packages/x/1\ndd  packages/x/2/3\n').split('\n').map((l) => l.replace(/^[0-9a-f]{64}/, 'hash')), ['aa  index.html', 'bb  packages/index.html', 'hash  2 files in packages/x/']);
});

test('only main is built from Git, in branches with a slash too', () => {
  const { git } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.deepEqual(git, { deploymentEnabled: { '**': false, main: true } });
});

test('the list has every file once, in byte order', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avatarspec-publish-'));
  try {
    mkdirSync(join(dir, 'a'));
    for (const f of ['b', 'a/z', 'a.txt', 'Z']) writeFileSync(join(dir, f), f);
    assert.deepEqual(listOf(dir).trim().split('\n').map((l) => l.slice(66)), ['Z', 'a.txt', 'a/z', 'b']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
