import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { createLinks, readDocument } from './links.mjs';

const ROOT = dirname(import.meta.dirname);

test('a document may link to the web, to an email address and within the site', () => {
  const { siteHref } = createLinks(ROOT);
  for (const href of ['https://example.com/', 'http://example.com/', 'HTTPS://example.com/', 'mailto:a@example.com', '#part', '/spec/']) {
    assert.equal(siteHref(href, 'SPEC.md'), href);
  }
  assert.equal(siteHref('STREAM.md#x', 'SPEC.md'), '/stream/#x');
});

test('any other kind of address stops the build', () => {
  const { siteHref } = createLinks(ROOT);
  for (const href of ['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,x', 'vbscript:x', 'blob:x', 'file:///etc/hosts', '//example.com/', '/\\example.com/', '\\\\example.com/', 'java\tscript:x', '\u0001javascript:x', ' javascript:x']) {
    assert.throws(() => siteHref(href, 'SPEC.md'), /SPEC\.md: .* is not an address/, JSON.stringify(href));
  }
});

test('a page is read only from a regular file in the repository', () => {
  const dir = mkdtempSync(join(tmpdir(), 'links-'));
  try {
    mkdirSync(join(dir, 'repo/docs'), { recursive: true });
    mkdirSync(join(dir, 'outside'));
    writeFileSync(join(dir, 'outside/secret.md'), 'secret');
    writeFileSync(join(dir, 'repo/docs/page.md'), '# Page');
    symlinkSync(join(dir, 'outside/secret.md'), join(dir, 'repo/docs/link.md'));
    symlinkSync(join(dir, 'outside'), join(dir, 'repo/linked'));
    symlinkSync('page.md', join(dir, 'repo/docs/inside.md'));
    const root = join(dir, 'repo');
    assert.equal(readDocument(root, 'docs/page.md'), '# Page');
    for (const p of ['docs/link.md', 'linked/secret.md', 'docs/inside.md', '../outside/secret.md', 'docs']) assert.throws(() => readDocument(root, p), /not a regular file/, p);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
