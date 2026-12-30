// Tests for heading addresses and section links. Run: node --test site/headings.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { foldSections, headingIds, linkSections, plainText, sectionNumber, splitSections, stackTables } from './headings.mjs';

test('a heading keeps the address it was published with', () => {
  const id = headingIds();
  assert.equal(id('3.2 Precedence'), '3-2-precedence');
  assert.equal(id('0.1.0 (2026-12-24)'), '0-1-0-2026-12-24');
  assert.equal(id('8.6 The <as-avatar> element (informative)'), '8-6-the-as-avatar-element-informative');
  assert.equal(id('Moods & events: "one-shot"'), 'moods-events-one-shot');
  assert.equal(id('§'), 'section');
});

test('a heading whose words changed keeps its old address', () => {
  const id = headingIds({ license: 'licence' });
  assert.deepEqual([id('License'), id('Licence'), id('Constructor')], ['licence', 'licence-1', 'constructor']);
});

test('closes the named sections, and no others', () => {
  const html = '<p>Top</p><h2 id="a">A<a class="anchor" href="#a">#</a></h2><p>1</p><h3 id="a1">A1</h3><h2 id="b">B</h2><p>2</p>';
  assert.equal(foldSections(html, ['a']), '<p>Top</p><details class="fold"><summary><h2 id="a">A</h2></summary><p>1</p><h3 id="a1">A1</h3></details>\n<h2 id="b">B</h2><p>2</p>');
  assert.equal(foldSections(html, []), html);
  assert.throws(() => foldSections(html, ['b', 'c']), /no section to close: c/);
});

test('repeated headings on a page get their own addresses, and each page starts afresh', () => {
  const id = headingIds();
  assert.deepEqual([id('Files'), id('Files'), id('Files')], ['files', 'files-1', 'files-1-1']);
  assert.equal(headingIds()('Files'), 'files');
});

test('plain text drops tags and decodes what they held', () => {
  assert.equal(plainText('The <code>&lt;as-avatar&gt;</code> &amp; more'), 'The <as-avatar> & more');
  assert.equal(plainText('&amp;lt;'), '&lt;');
});

test('reads the number a heading starts with', () => {
  assert.deepEqual(['3.2 Precedence', '4. Record', 'Appendix A. Terms', 'Overview'].map(sectionNumber), ['3.2', '4', 'A', null]);
});

test('links section references to headings that exist, outside code, links and headings', () => {
  const numbered = new Map([['3.2', '3-2-precedence']]);
  assert.deepEqual(splitSections('See §3.2, not §9.', numbered), ['See ', { text: '§3.2', id: '3-2-precedence' }, ', not §9.']);
  assert.equal(linkSections('<p>§3.2 <code>§3.2</code> <a href="/x">§3.2</a></p><h2>§3.2</h2>', numbered),
    '<p><a href="#3-2-precedence">§3.2</a> <code>§3.2</code> <a href="/x">§3.2</a></p><h2>§3.2</h2>');
});

test('a stacked table names each value and keeps its roles', () => {
  const html = '<div class="table-wrap" tabindex="0"><table>\n<thead>\n<tr>\n<th>Demo</th>\n<th>What <em>it</em> shows</th>\n</tr>\n</thead>\n<tbody><tr>\n<td>a</td>\n<td>b</td>\n</tr>\n<tr>\n<td>c</td>\n<td>d</td>\n</tr>\n</tbody></table></div>';
  const out = stackTables(html);
  assert.match(out, /^<div class="table-wrap is-stacked" tabindex="0"><table role="table">/);
  assert.deepEqual([...out.matchAll(/<td role="cell" data-column="([^"]*)">(\w)/g)].map((m) => [m[1], m[2]]), [['Demo', 'a'], ['What it shows', 'b'], ['Demo', 'c'], ['What it shows', 'd']]);
  assert.equal(out.match(/role="row"/g).length, 3);
  assert.equal(out.match(/role="columnheader"/g).length, 2);
  assert.equal(stackTables('<table><tr><td>x</td></tr></table>'), '<table><tr><td>x</td></tr></table>', 'only tables in a wrap');
});

test('a section of another document is not linked to this page', () => {
  const numbered = new Map([['3', 'three'], ['4', 'four'], ['5', 'five']]), linked = (html) => Array.from(linkSections(html, numbered).matchAll(/href="#(\w+)"/g), (m) => m[1]);
  for (const html of ['VOICE.md §3', '(STREAM.md §3, §4–§5)', 'SPEC.md §3, §4 and §5', 'SPEC.md\n§3', '<code>SPEC.md</code> §3', '<a href="/spec/">SPEC.md</a> §3–§5', 'SPEC.md §9, §3']) assert.deepEqual(linked(`<p>${html}</p>`), [], html);
  assert.deepEqual(linked('<p>SPEC.md §3 defines it. See §4.</p>'), ['four']);
  assert.deepEqual(linked('<p>(SPEC.md §3), §4</p>'), ['four']);
  assert.deepEqual(linked('<p>§3, §4 and <strong>§5</strong></p>'), ['three', 'four', 'five']);
  assert.deepEqual(linked('<p>Read SPEC.md</p> <p>§3</p>'), ['three']);
});
