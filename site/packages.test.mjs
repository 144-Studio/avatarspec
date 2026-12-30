// Tests for the list of files the site publishes from packages/ and LICENSES/. Run: node --test site/packages.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { isHeld, planFrozen, planLicences, planPackages } from './packages.mjs';

const PKG = 'packages/a-states';
const CLEAN = [
  `${PKG}/avatar.json`, `${PKG}/samples/x/idle.svg`, `${PKG}/l1/idle.webp`, `${PKG}/l1/idle.apng`, `${PKG}/body/a.vrm`, `${PKG}/body/a.vrma`, `${PKG}/README.md`,
  'packages/PACKAGES.md', 'packages/README.md', 'packages/LICENCES.md', 'packages/LICENSES/CC0-1.0.txt',
  'packages/group/one/avatar.json', 'packages/group/one/l0/a.png', 'LICENSES/CC0-1.0.txt',
];

/** Lay out `files` (and `links`, path -> target) in a scratch folder and plan it: the sorted files, and the paths refused. */
function plan(t, { files = [], links = {}, hold = [], base = CLEAN }) {
  const root = mkdtempSync(join(tmpdir(), 'site-packages-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const place = (p) => { mkdirSync(dirname(join(root, p)), { recursive: true }); return join(root, p); };
  for (const f of [...base, ...files]) writeFileSync(place(f), 'x');
  for (const [p, target] of Object.entries(links)) symlinkSync(target, place(p));
  const held = (p) => isHeld(p, hold);
  const plans = [planPackages(root, held), planLicences(root, 'LICENSES', held)];
  return { files: plans.flatMap((x) => x.files).sort(), refused: plans.flatMap((x) => x.problems).map((x) => x.split(':')[0]).sort() };
}

const without = (...drop) => CLEAN.filter((f) => !drop.some((d) => f === d || f.startsWith(`${d}/`))).sort();

test('frozen samples keep their address, and no other file may take it', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'site-frozen-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (p, text) => { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), text); };
  assert.deepEqual(planFrozen(root), { files: [], problems: [] });
  const old = `${PKG}/samples/x/idle.svg`;
  put(`site/frozen/${old}`, 'old');
  assert.deepEqual(planFrozen(root), { files: [old], problems: [] }, 'gone from its package');
  put(old, 'old');
  assert.deepEqual(planFrozen(root).problems, [], 'the same file is still in its package');
  put(old, 'new');
  assert.match(planFrozen(root).problems.join(), /differs from the file published at this address before/);
  put(old, 'old');
  put(`site/frozen/${PKG}/avatar.json`, '{}');
  assert.match(planFrozen(root).problems.join(), /not a sample/);
});

test('a clean tree is published whole', (t) => {
  assert.deepEqual(plan(t, {}), { files: without(), refused: [] });
});

for (const name of ['x.html', 'x.js', 'x.zip', 'x.map', 'x.txt', 'x.glb', 'noext', 'x.SVG', 'x.svg.html', 'deep/er/x.htm']) {
  test(`${name} in a package is refused`, (t) => {
    assert.deepEqual(plan(t, { files: [`${PKG}/${name}`] }), { files: without(), refused: [`${PKG}/${name}`] });
  });
}

test('a file type not listed is refused in a grouped package and in both LICENSES/ folders', (t) => {
  const files = ['packages/group/one/x.html', 'packages/LICENSES/a.html', 'packages/LICENSES/b.js', 'LICENSES/a.html'];
  assert.deepEqual(plan(t, { files }), { files: without(), refused: [...files].sort() });
});

test('symbolic links are refused: a file, a folder, a package folder, a document', (t) => {
  const links = { [`${PKG}/l.png`]: 'avatar.json', [`${PKG}/l`]: '../..', 'packages/z': 'a-states', 'packages/PACKAGES.md': 'README.md' };
  const base = CLEAN.filter((f) => f !== 'packages/PACKAGES.md');
  assert.deepEqual(plan(t, { links, base }), { files: without('packages/PACKAGES.md'), refused: Object.keys(links).sort() });
});

test('dotfiles, node_modules and tools/ are never published', (t) => {
  const files = [`${PKG}/.env`, `${PKG}/.git/config`, `${PKG}/node_modules/m/i.js`, 'packages/.git', 'packages/.github/w.yml', 'packages/tools/avatar.json', 'packages/tools/x/avatar.json', 'packages/tools/x.mjs'];
  assert.deepEqual(plan(t, { files }), { files: without(), refused: [] });
});

test('files outside a package folder are not published', (t) => {
  const files = ['packages/stray.html', 'packages/LICENSE', 'packages/notes/a.md', 'packages/group/x.html', 'packages/group/README.md', 'packages/group/notes/n.md'];
  assert.deepEqual(plan(t, { files }), { files: without(), refused: [] });
});

test('a held package is not published, whatever is in it', (t) => {
  const files = ['packages/held/avatar.json', 'packages/held/x.html'];
  assert.deepEqual(plan(t, { files, hold: ['packages/held/', 'packages/group/one/'] }), { files: without('packages/group/one'), refused: [] });
});

test('no packages, or a linked packages/ folder, is refused', (t) => {
  for (const links of [{}, { packages: '.' }]) assert.deepEqual(plan(t, { base: ['x'], links }), { files: [], refused: ['packages/ is empty'] });
});
