// The one file people download is built from the sources here, and gives the same answers.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { toolVersions } from '../../site/packages.mjs';
import { changedVersions } from '../published.mjs';
import { run } from '../src/main.mjs';

const ROOT = join(import.meta.dirname, '../..');

test('cli/avatar.mjs is up to date', () => { execFileSync(process.execPath, [join(ROOT, 'cli/build.mjs'), '--check'], { stdio: 'pipe' }); });

test('it works on its own, anywhere, and answers like the sources', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avatar-cli-'));
  try {
    cpSync(join(ROOT, 'cli/avatar.mjs'), join(dir, 'avatar.mjs'));
    for (const args of [['check', join(ROOT, 'packages/minimal-l0'), '--json'], ['check', join(ROOT, 'packages/toon-adventurer')], ['check', dir], ['help'], ['chek']]) {
      const r = spawnSync(process.execPath, [join(dir, 'avatar.mjs'), ...args], { encoding: 'utf8', cwd: dir }), wanted = run(args);
      assert.deepEqual([r.status, r.stdout, r.stderr], [wanted.code, wanted.out, wanted.err], args.join(' '));
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const source = (name) => readFileSync(join(ROOT, 'cli/src', `${name}.mjs`), 'utf8');
const imported = (text) => Object.fromEntries([...text.matchAll(/^import \{ (.*) \} from '(.*)';$/gm)].map((m) => [m[2], m[1]]));
test('the whole tool uses only these parts of Node, and none that reach a network', () => {
  const text = readFileSync(join(ROOT, 'cli/avatar.mjs'), 'utf8');
  assert.deepEqual(imported(text), {
    'node:child_process': 'spawnSync',
    'node:crypto': 'createHash, randomBytes, randomUUID',
    'node:fs': 'accessSync, closeSync, constants, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeSync',
    'node:os': 'tmpdir',
    'node:path': 'basename, delimiter, dirname, extname, isAbsolute, join, relative, resolve, sep',
  });
  assert.doesNotMatch(text, /\bfetch\(|\beval\(|new Function|\brequire\(|\bimport\s*\(|process\.binding|getBuiltinModule|WebSocket/);
  assert.deepEqual([...text.matchAll(/openSync\([^)]*\)/g)].map((m) => m[0]), ["openSync(p, 'r')", "openSync(draft, 'wx', 0o644)"]);
  assert.deepEqual([...text.matchAll(/process\.env[.\w]*/g)].map((m) => m[0]), ['process.env.PATH']);
});
test('check can write nothing and start nothing: it uses only parts that read', () => {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, names, from] of readFileSync(join(ROOT, file), 'utf8').matchAll(/^import \{ ([^}]*) \} from '(.*)';$/gm)) {
      if (from === 'node:fs') for (const n of names.split(', ')) assert.ok(['closeSync', 'lstatSync', 'openSync', 'readFileSync', 'readSync', 'readdirSync', 'realpathSync'].includes(n), `${file}: ${n}`);
      else if (from.startsWith('node:')) assert.ok(['node:crypto', 'node:path'].includes(from), `${file}: ${from}`);
      else visit(join(file, '..', from));
    }
  };
  visit('cli/src/check.mjs');
  assert.ok(seen.size >= 4 && !seen.has('cli/src/disk.mjs') && !seen.has('cli/src/converter.mjs'));
});
test('only disk.mjs writes, and only converter.mjs starts a program', () => {
  for (const name of ['check', 'main', 'make', 'picture', 'preview', 'shape', 'text', 'cli', 'converter']) assert.doesNotMatch(source(name), /writeSync|writeFile|renameSync|mkdirSync|mkdtempSync|rmSync/, name);
  for (const name of ['check', 'main', 'make', 'picture', 'preview', 'shape', 'text', 'cli', 'disk']) assert.doesNotMatch(source(name), /child_process/, name);
});
test('every version stays at its own address, and a changed or missing file stops the site build', () => {
  const versions = JSON.parse(readFileSync(join(ROOT, 'cli/versions.json'), 'utf8'));
  assert.deepEqual(toolVersions(ROOT).map((v) => v.to), Object.keys(versions).map((v) => `cli/avatar-${v}.mjs`));
  const dir = mkdtempSync(join(tmpdir(), 'avatar-versions-'));
  try {
    const now = readFileSync(join(ROOT, 'cli/avatar.mjs')), old = join(dir, 'site/frozen/cli/avatar-0.0.1.mjs');
    const sha256 = (b) => createHash('sha256').update(b).digest('hex');
    for (const p of ['cli', 'site/frozen/cli']) mkdirSync(join(dir, p), { recursive: true });
    writeFileSync(join(dir, 'cli/avatar.mjs'), now);
    writeFileSync(join(dir, 'cli/versions.json'), JSON.stringify({ '0.0.1': sha256('old'), [run(['--version']).out.trim()]: sha256(now) }));
    writeFileSync(old, 'old');
    assert.equal(toolVersions(dir).length, 2);
    writeFileSync(old, 'changed');
    assert.throws(() => toolVersions(dir), /not the file recorded for version 0\.0\.1/);
    rmSync(old);
    assert.throws(() => toolVersions(dir), /avatar-0\.0\.1\.mjs is missing/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('a published version may not change or go, and a new one may come', () => {
  const was = { '0.1.0': 'a', '0.2.0': 'b' };
  assert.deepEqual(changedVersions(was, { ...was, '0.3.0': 'c' }), []);
  assert.deepEqual(changedVersions(was, { '0.1.0': 'x' }), ['0.1.0', '0.2.0']);
});
