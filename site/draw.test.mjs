// The drawing code the site hosts: the library file is exactly what the pinned package builds, and it draws the packages' own files.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Style } from '@dicebear/core';
import { samplesFolder } from '../component/as-avatar.js';
import { build, bundle, FILE } from '../tools/draw/build.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), DRAW = join(ROOT, 'site', 'assets', 'draw');
const PACKAGES = process.env.PACKAGES ?? join(ROOT, 'packages');
const generated = existsSync(PACKAGES) ? readdirSync(PACKAGES).filter((d) => d.endsWith('-states')) : [];
const here = { skip: generated.length ? false : 'packages/ is not checked out' };

globalThis.matchMedia = () => ({ matches: true }); // reduced motion: draws stills, like the packages' sample files
let broken = null;
globalThis.fetch = async (url) => {
  const f = join(PACKAGES, url.replace(/^\/packages\//, ''));
  return broken?.(url) || !existsSync(f) ? { ok: false, status: 404 } : { ok: true, json: async () => JSON.parse(readFileSync(f, 'utf8')) };
};
const { drawer, initialOf, seedOf } = await import('./assets/draw/draw.js');

test('the hosted library is what the pinned package builds, with its licence', () => {
  for (const [name, text] of Object.entries(build())) assert.equal(readFileSync(join(DRAW, name), 'utf8') === text, true, `${name} is out of date; run node tools/draw/build.mjs`);
  assert.ok(readFileSync(join(DRAW, 'draw.js'), 'utf8').includes(`./${FILE}`));
});

test('the build refuses an import or export it does not know', () => {
  const lite = "export { Style } from './Style.js';\nexport { Avatar } from './Avatar.js';";
  const from = (avatar) => (p) => ({ 'lib/lite.js': lite, 'lib/Style.js': 'export class Style {}', 'lib/Avatar.js': avatar })[p];
  assert.ok(bundle(from("import { Style } from './Style.js';\nexport class Avatar {}")));
  for (const bad of ["import x from './Style.js';", "import { Style } from 'elsewhere';", "import { Nope } from './Style.js';", "import { Avatar } from './Avatar.js';", 'export default 1;', "const m = import('./Style.js');"]) {
    assert.throws(() => bundle(from(`${bad}\nexport class Avatar {}`)), /draw\/build/, bad);
  }
});

test("every package's drawing passes the library's own validation", here, () => {
  const manifests = readdirSync(PACKAGES).filter((d) => existsSync(join(PACKAGES, d, 'avatar.json'))).map((id) => [id, JSON.parse(readFileSync(join(PACKAGES, id, 'avatar.json'), 'utf8'))]);
  const drawn = manifests.filter(([, m]) => m.renderer?.type === 'dicebear-definition/3');
  const ids = drawn.map(([id]) => id);
  for (const id of generated) assert.ok(ids.includes(id), `${id} is not checked`);
  for (const [id, { renderer }] of drawn) assert.doesNotThrow(() => new Style(JSON.parse(readFileSync(join(PACKAGES, id, renderer.definition), 'utf8'))), id);
  assert.throws(() => new Style({})); // the full library is the one that validates
});

test('every generative package draws its own sample files, byte for byte', here, async () => {
  for (const id of generated) {
    const d = drawer(id), samples = join(PACKAGES, id, samplesFolder(JSON.parse(readFileSync(join(PACKAGES, id, 'avatar.json'), 'utf8')))), { avatars } = JSON.parse(readFileSync(join(samples, 'index.json'), 'utf8'));
    for (const { name, hash } of avatars) {
      assert.equal(await seedOf(name), hash);
      for (const state of ['idle', 'speaking', 'needs-you', 'glad']) {
        assert.equal(await d.draw(name, state) === readFileSync(join(samples, hash, `${state}.svg`), 'utf8'), true, `${id} ${name} ${state}`);
      }
    }
  }
});

test('the initial follows the rule in the specification', () => {
  const { initials } = JSON.parse(readFileSync(join(ROOT, 'conformance', 'initials.json'), 'utf8'));
  assert.ok(initials.length > 20);
  for (const { name, initial } of initials) assert.equal(initialOf(name), initial, JSON.stringify(name));
  for (const none of [undefined, null]) assert.equal(initialOf(none), '-');
});

test("a package with its own initial draws the name's, and changes nothing else", here, async () => {
  const id = 'initial-face-states', d = drawer(id), { renderer } = JSON.parse(readFileSync(join(PACKAGES, id, 'avatar.json'), 'utf8'));
  const lib = await import(`./assets/draw/${FILE}`), style = new lib.Style(JSON.parse(readFileSync(join(PACKAGES, id, renderer.definition), 'utf8')));
  const text = /(<text[^>]*>)([^<]*)(<\/text>)/;
  for (const name of ['scout', 'ada', '李雷', '🚀', '<b>&', '"\'>', '\u202E\uFDFA', ' x']) {
    const svg = await d.draw(name), plain = new lib.Avatar(style, { ...renderer.options, seed: await seedOf(name) }).toString();
    assert.equal(svg.match(text)[2], initialOf(name), name);
    assert.equal(svg.replace(text, '$1$3'), plain.replace(text, '$1$3'), name);
  }
});

test('a kept file holds neither the name nor a mark made from it', here, async () => {
  for (const id of generated) {
    const d = drawer(id), svg = await d.draw('Quillfeather', 'thinking', { still: false }), file = await (await d.file('Quillfeather', 'thinking')).text();
    const marks = new Set(Array.from(svg.matchAll(/id="[^"]*?([0-9a-f]{8})"/g), (m) => m[1]));
    assert.ok(marks.size, id);
    for (const m of [...marks, 'Quillfeather', await seedOf('Quillfeather')]) assert.equal(file.includes(m), false, `${id} ${m}`);
    const ids = new Set(Array.from(file.matchAll(/\bid="([^"]+)"/g), (m) => m[1]));
    for (const [, ref] of file.matchAll(/(?:url\(#|href="#)([^)"]+)/g)) assert.ok(ids.has(ref), `${id}: #${ref} points at nothing`);
  }
});

test('what cannot be drawn is refused, and a failed download is tried again', here, async () => {
  for (const id of ['../x', 'Bears', 'a/b', '']) assert.throws(() => drawer(id));
  const d = drawer('bears-states');
  broken = (url) => url.endsWith('.definition.json');
  await assert.rejects(d.draw('Ada'), /404/);
  broken = null;
  assert.match(await d.draw('Ada'), /^<svg /);
  for (const name of ['', '   ', undefined]) await assert.rejects(d.draw(name), /no name/);
  for (const state of ['nope', 'constructor', '__proto__']) await assert.rejects(d.draw('Ada', state), /no such state/);
  assert.notEqual(await d.draw('Ada', 'idle', { parts: { mouth: 'open' } }), await d.draw('Ada'));
  for (const parts of [{ mouth: 'nope' }, { body: 'x' }]) await assert.rejects(d.draw('Ada', 'idle', { parts }), /no such part/);
  await assert.rejects(drawer('toon-adventurer').draw('Ada'), /cannot|this can draw/);
});
