import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { entryProblems, stageCss } from './gallery/catalog.mjs';
import { REQUEST_LIMIT, galleryHtml, mostPictures } from './gallery/gallery.mjs';

const words = JSON.parse(readFileSync(new URL('./gallery/words.json', import.meta.url), 'utf8'));
const entry = (more = {}) => ({
  slug: 'moods', name: 'Moods', format: '2d', capabilities: ['talks'],
  preview: { base: 'moods/', still: { idle: 'idle.png', glad: 'glad.png' }, loop: { glad: 'glad.webp' } }, ...more,
});
const problems = (more) => entryProblems(entry(more), words, () => true);

test('a complete entry passes', () => assert.deepEqual(problems(), []));

test('a label nobody wrote words for stops the build', () => {
  assert.match(problems({ format: '4d' })[0], /no words for the format "4d"/);
  assert.match(problems({ capabilities: ['talks', 'flies'] })[0], /no words for the capability "flies"/);
  assert.match(problems({ states: ['idle', 'x"><b>'] })[0], /no words for the state/);
  assert.match(problems({ moods: ['cross'] })[0], /no words for the state "cross"/);
  assert.match(problems({ format: 'constructor' })[0], /no words for the format/);
});

test('a slug, picture or colour that could leave its place is refused', () => {
  for (const slug of ['../x', 'a/b/c', 'A', '', 'x"y', undefined]) assert.equal(problems({ slug }).length, 1, String(slug));
  for (const file of ['../../x.png', 'x.html', 'x.js', 'https://example.com/x.png', 'x".png', 7]) {
    assert.match(problems({ preview: { base: 'moods/', still: { idle: file } } })[0], /not a picture's address/, String(file));
  }
  for (const base of ['moods/samples/0.3.0/aa/', 'moods/samples/aa/']) assert.deepEqual(problems({ preview: { base, still: { idle: 'idle.png' } } }), [], base);
  for (const base of ['moods/../', 'moods/./', 'moods/0.3/', 'moods/.3.0/', 'moods/0.3.0.html/', 'moods//']) assert.match(problems({ preview: { base, still: { idle: 'idle.png' } } })[0], /not a picture's address/, base);
  assert.match(problems({ preview: { base: 'other/', still: { idle: 'idle.png' } } })[0], /not in its own folder/);
  for (const stage of ['red', '#fff', '#ffffff; } body { display: none', 5]) assert.match(problems({ stage })[0], /not a colour/, String(stage));
});

test('a listed picture that is not there is reported', () => {
  assert.match(entryProblems(entry(), words, (f) => !f.endsWith('glad.webp'))[0], /glad\.webp is listed but does not exist/);
});

test('names are at most 64 characters, and only ever text', () => {
  assert.equal(problems({ name: 'x'.repeat(64) }).length, 0);
  assert.equal(problems({ name: 'x'.repeat(65) }).length, 1);
  const html = galleryHtml([entry({ name: '<img src=x onerror=alert(1)> "&' })], words, []);
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt; &quot;&amp;'));
});

test('filters are the labels the packages have, with how many have each', () => {
  const html = galleryHtml([entry(), entry({ slug: 'bot', format: '3d', capabilities: ['talks', 'walks'] })], words, []);
  assert.deepEqual([...html.matchAll(/value="([^"]+)"/g)].map((m) => m[1]), ['all', '2d', '3d', 'talks', 'walks']);
  assert.deepEqual([...html.matchAll(/class="n">(\d+)</g)].map((m) => m[1]), ['2', '1', '1', '2', '1']);
});

test('a stage colour wins over the ground, and a package with neither gets no rule', () => {
  assert.equal(stageCss([entry({ stage: '#112233', ground: '#445566' }), entry({ slug: 'b' })]), '[data-pack] { --stage: initial; }\n[data-pack="moods"] { --stage: #112233; }\n');
});

test('today\'s packages stay under the request limit', () => {
  const { packages } = JSON.parse(readFileSync(new URL('../packages/avatar-catalog.json', import.meta.url), 'utf8'));
  assert.equal(mostPictures([entry()]), 2);
  assert.ok(mostPictures(packages) <= REQUEST_LIMIT, String(mostPictures(packages)));
});
