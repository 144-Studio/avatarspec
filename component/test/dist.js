// The single-file build (dist/as-avatar.js, published to npm) must match the source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as source from '../as-avatar.js';
import * as dist from '../dist/as-avatar.js';

test('dist: the committed build is up to date with the component and the resolver', () => {
  const script = fileURLToPath(new URL('../../tools/build-component.mjs', import.meta.url));
  execFileSync(process.execPath, [script, '--check'], { stdio: 'pipe' });
});

test('dist: changed code needs a new version, and one number reaches every file', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'as-avatar-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const file of ['component/as-avatar.js', 'component/package.json', 'component/versions.json', 'component/dist/as-avatar.js', 'resolver/resolver.mjs', 'tools/build-component.mjs']) {
    cpSync(fileURLToPath(new URL(`../../${file}`, import.meta.url)), join(root, file));
  }
  const at = (file) => join(root, file), read = (file) => readFileSync(at(file), 'utf8');
  const run = (...args) => spawnSync(process.execPath, [at('tools/build-component.mjs'), ...args], { encoding: 'utf8' });
  const change = (file, edit) => writeFileSync(at(file), edit(read(file)));
  assert.equal(run('--check').status, 0);

  const before = read('component/dist/as-avatar.js');
  for (const file of ['component/as-avatar.js', 'resolver/resolver.mjs']) {
    const original = read(file);
    change(file, (s) => `${s}// changed\n`);
    for (const args of [['--check'], []]) {
      const { status, stderr } = run(...args);
      assert.equal(status, 1, file);
      assert.match(stderr, /version is still/, file);
    }
    assert.equal(read('component/dist/as-avatar.js'), before, 'a refused build writes nothing');
    writeFileSync(at(file), original);
  }

  change('component/as-avatar.js', (s) => s.replace(`VERSION = '${source.VERSION}'`, "VERSION = '99.0.0'"));
  assert.equal(run('--check').status, 1);
  assert.equal(run().status, 0);
  assert.equal(run('--check').status, 0);
  assert.match(read('component/dist/as-avatar.js').split('\n')[0], / 99\.0\.0\./);
  assert.equal(JSON.parse(read('component/package.json')).version, '99.0.0');
  assert.deepEqual(Object.keys(JSON.parse(read('component/versions.json'))).slice(-2), [source.VERSION, '99.0.0']);
});

test('dist: same exports as the source, and the same pure results', () => {
  assert.deepEqual(Object.keys(dist).sort(), Object.keys(source).sort());
  assert.equal(dist.VERSION, source.VERSION);
  assert.deepEqual(dist.HOST_MOVES, source.HOST_MOVES);
  const expr = { state: 'needs-you', attention: 'approval', mood: null, event: null };
  assert.deepEqual(dist.badgeFor(expr, 'needs-you'), source.badgeFor(expr, 'needs-you'));
  assert.equal(dist.fnv1a('scout'), source.fnv1a('scout'));
});
