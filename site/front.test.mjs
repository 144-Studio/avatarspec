import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CROWD, artist, crowdAtRest, homePage } from './front/front.mjs';
import { readCatalog } from './gallery/catalog.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const words = JSON.parse(readFileSync(join(ROOT, 'site/gallery/words.json'), 'utf8')), packages = readCatalog(ROOT, words);
const { html, files } = homePage(ROOT, packages, words, (f) => existsSync(join(ROOT, f)));

test('every picture the page starts with is drawn or is in a package, and stands still', () => {
  const pictures = [...html.matchAll(/<img src="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(pictures.length, 10);
  for (const src of pictures) {
    assert.ok(files[src] ?? existsSync(join(ROOT, src)), src);
    if (files[src]) assert.doesNotMatch(files[src], /@keyframes|<animate|<script/, src);
  }
});

test('the first name has a picture for every state, and it moves when it speaks', () => {
  const cast = JSON.parse(files['/assets/front/cast.json']);
  assert.equal(Object.keys(cast).length, 5);
  for (const [slug, states] of Object.entries(cast)) {
    assert.deepEqual(Object.keys(states), ['idle', 'thinking', 'working', 'speaking', 'needs-you', 'glad'], slug);
    assert.equal(states.speaking.includes('@keyframes'), slug !== 'open-peeps-states', slug); // its art has no moving mouth
  }
});

test('the crowd has 24 different packages, each with a link and a face to show', () => {
  assert.equal(new Set(CROWD.map(([slug]) => slug)).size, 24);
  for (const [slug] of CROWD) assert.ok(html.includes(`href="/packages/${slug}/"`), slug);
  const crowd = JSON.parse(files['/assets/front/crowd.json']);
  assert.equal(crowd.length, 24);
  for (const [i, faces] of crowd.entries()) for (const s of ['thinking', 'working', 'speaking', 'needs-you', 'glad']) assert.ok(faces[s], `${CROWD[i][0]} has no ${s} face`);
  assert.equal(crowdAtRest(packages, artist(ROOT)).filter(Boolean).length, 24);
});

test('old link targets of the page are still there', () => {
  for (const id of ['intro-title', 'wall-title', 'gallery-title', 'levels-title', 'paths-title']) assert.ok(html.includes(` id="${id}"`), id);
});

test('a package that is gone stops the build by name', () => {
  assert.throws(() => homePage(ROOT, packages.filter((p) => p.slug !== 'polybot-l3'), words, () => true), /polybot-l3, which is not in the packages' catalog/);
});
