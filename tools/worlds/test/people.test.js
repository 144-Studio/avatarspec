// The four realistic people are Microsoft's, under MIT: a package of their own, with the notice beside the files.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { PEOPLE, listed, problems } from '../list-people.mjs';

const skip = existsSync(join(PEOPLE, 'clips-male.glb.gz')) ? false : 'the models are not in this checkout';

test('the licence beside the people is Microsoft\'s own, word for word', () => {
  const notice = readFileSync(join(PEOPLE, 'LICENSE.md'));
  assert.equal(createHash('sha256').update(notice).digest('hex'), '17474e386e0b9e1a700cc3d06b2b0882a2c376d9c6b49c7f8274409b8f8d2352');
  assert.equal(JSON.parse(readFileSync(join(PEOPLE, 'package.json'), 'utf8')).license, 'MIT');
});

test('all four people and both sets of movements are listed', () => {
  for (const path of ['robin/robin', 'walter/walter', 'sam/sam', 'dana/dana', 'clips-female', 'clips-male']) assert.ok(listed()[`${path}.glb.gz`], path);
});

test('the package holds what its list says and nothing else', { skip }, () => assert.deepEqual(problems(), []));

test('every model still carries the copyright line', { skip }, () => {
  for (const path of Object.keys(listed()).filter((p) => p.endsWith('.glb.gz'))) {
    const glb = gunzipSync(readFileSync(join(PEOPLE, path)));
    assert.match(JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12))).asset.copyright, /^Copyright \(c\) 2020 Microsoft\./, path);
  }
});
