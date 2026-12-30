// The guides an agent or a person reads first: what they show has to be right.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { GUIDES, SITE } from './config.mjs';
import { createLinks } from './links.mjs';

const ROOT = dirname(import.meta.dirname);
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const guides = GUIDES.filter((g) => existsSync(join(ROOT, g.file)));
const linksIn = (text) => [...text.replace(/^```[\s\S]*?^```$/gm, '').matchAll(/\]\(([^()\s]+)\)/g)].map((m) => m[1]);
const make = read('site/content/authors.md');

test('the avatar.json in "Make an avatar" fits the schema', () => {
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  addFormats(ajv);
  const validate = ajv.compile(json('schema/0.1/avatar.json'));
  const example = [...make.matchAll(/^```json\n([\s\S]*?)^```$/gm)].map((m) => m[1]).find((s) => s.includes('"avatarSpec"'));
  assert.ok(validate(JSON.parse(example)), JSON.stringify(validate.errors));
});

test('"Make an avatar" explains each core state once, and its sample hash is real', () => {
  const rows = [...make.split('## Draw the eight states')[1].split('\n## ')[0].matchAll(/^\| `([a-z-]+)` \|/gm)].map((m) => m[1]);
  assert.deepEqual(rows, json('schema/0.1/avatar.json').$defs.coreState.enum);
  const [, file, hash] = /"integrity": \{ "([^"]+)": "([^"]+)" \}/.exec(make);
  assert.equal(hash, json('packages/minimal-l0/avatar.json').integrity[file]);
});

test('links in the guides work on GitHub: none is a path on the site', () => {
  for (const { file } of guides) for (const href of linksIn(read(file))) assert.ok(!href.startsWith('/'), `${file}: ${href}`);
});

test('the plain Markdown of a guide has full addresses for links, and its code is untouched', () => {
  const { plainMarkdown } = createLinks(ROOT);
  for (const { file } of guides) for (const href of linksIn(plainMarkdown(read(file), file))) assert.match(href, /^(#|https:\/\/)/, `${file}: ${href}`);
  assert.equal(plainMarkdown('[a](../../SPEC.md#x)\n\n```md\n[a](../../SPEC.md#x)\n```\n', 'site/content/authors.md'), `[a](${SITE.origin}/spec/#x)\n\n\`\`\`md\n[a](../../SPEC.md#x)\n\`\`\`\n`);
});

test('"Make an avatar" gives the address of the checker of this version', () => {
  const [version] = /(?<=^export const VERSION = ')[\d.]+/m.exec(read('cli/src/main.mjs'));
  assert.deepEqual([...new Set(make.match(/avatar-\d[\w.]*\.mjs/g))], [`avatar-${version}.mjs`]);
});

test('the README and AGENTS.md lead to the guide', () => {
  for (const file of ['README.md', 'AGENTS.md']) assert.ok(linksIn(read(file)).includes('site/content/authors.md'), file);
});
