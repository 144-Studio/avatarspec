// What the 3D page says about Understudy must be true of the file it offers.  node --test tools/3d/test/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXPRESSION } from '../../../demo/wall/motion.js';
import { Performance } from '../../../voice/performance.js';

const dir = join(import.meta.dirname, '../../../demo/3d'), page = readFileSync(join(dir, 'index.html'), 'utf8');
const file = readFileSync(join(dir, /href="([^"]+\.vrm)" download/.exec(page)[1]));
const gltf = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12))), vrm = gltf.extensions.VRMC_vrm;

test('it is a VRM 1.0 file, released under CC0', () => {
  assert.equal(vrm.specVersion, '1.0');
  assert.equal(vrm.meta.otherLicenseUrl, 'https://creativecommons.org/publicdomain/zero/1.0/');
  assert.equal(vrm.meta.creditNotation, 'unnecessary');
  assert.match(page, /CC0 character with all 15 mouth shapes/);
});

test('all 15 mouth shapes are there, and each is its own', () => {
  const names = ['viseme_sil', ...Object.values(EXPRESSION)], binds = names.map((n) => vrm.expressions.custom[n]?.morphTargetBinds ?? []);
  assert.equal(new Set(names).size, 15);
  assert.ok(binds.every((b) => b.length));
  assert.equal(new Set(binds.map((b) => JSON.stringify(b))).size, 15);
});

test('the size on the page is the size of the file', () => {
  assert.equal(/([\d.]+ MB), VRM 1\.0/.exec(page)[1], `${(file.length / 1e6).toFixed(1)} MB`);
});

test('the recording uses every mouth shape before it says so', () => {
  const [u] = Performance.parse(readFileSync(join(dir, 'understudy/hello.ndjson'), 'utf8')).utterances.values();
  const claim = u.words.find((w) => w.word === 'them.'), used = new Set(['sil', ...u.cues.filter((c) => c.t < claim.t + claim.d).map((c) => c.viseme)]);
  assert.equal(used.size, 15);
});
