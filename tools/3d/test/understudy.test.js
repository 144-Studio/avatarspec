// What its package page says about Understudy must be true of the file it offers.  node --test tools/3d/test/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXPRESSION } from '../../../demo/wall/motion.js';
import { Performance } from '../../../voice/performance.js';

const root = join(import.meta.dirname, '../../..'), dir = join(root, 'demo/3d'), pack = join(root, 'packages/understudy');
const manifest = JSON.parse(readFileSync(join(pack, 'avatar.json'), 'utf8')), file = readFileSync(join(pack, manifest.body.model.file));
const gltf = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12))), vrm = gltf.extensions.VRMC_vrm;

test('it is a VRM 1.0 file, released under CC0', () => {
  assert.equal(vrm.specVersion, '1.0');
  assert.equal(vrm.meta.otherLicenseUrl, 'https://creativecommons.org/publicdomain/zero/1.0/');
  assert.equal(vrm.meta.creditNotation, 'unnecessary');
  assert.equal(manifest.license.art, 'CC0-1.0');
  assert.match(manifest.summary, /fifteen mouth shapes and five emotions/);
});

test('all 15 mouth shapes are there, and each is its own', () => {
  const names = ['viseme_sil', ...Object.values(EXPRESSION)], binds = names.map((n) => vrm.expressions.custom[n]?.morphTargetBinds ?? []);
  assert.equal(new Set(names).size, 15);
  assert.ok(binds.every((b) => b.length));
  assert.equal(new Set(binds.map((b) => JSON.stringify(b))).size, 15);
});

test('it has five emotions, and the page offers each', () => {
  const words = JSON.parse(readFileSync(join(root, 'site/gallery/words.json'), 'utf8'));
  assert.deepEqual(Object.keys(words.emotions).slice(1).sort(), ['angry', 'happy', 'relaxed', 'sad', 'surprised']);
  assert.ok(Object.keys(words.emotions).slice(1).every((e) => vrm.expressions.preset[e]?.morphTargetBinds.length));
});

test('the home page uses the same file', () => assert.ok(file.equals(readFileSync(join(root, 'demo/wall/understudy-stack.vrm')))));

test('the recording uses every mouth shape before it says so', () => {
  const [u] = Performance.parse(readFileSync(join(dir, 'understudy/hello.ndjson'), 'utf8')).utterances.values();
  const claim = u.words.find((w) => w.word === 'them.'), used = new Set(['sil', ...u.cues.filter((c) => c.t < claim.t + claim.d).map((c) => c.viseme)]);
  assert.equal(used.size, 15);
});
