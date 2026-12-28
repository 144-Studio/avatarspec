// From a document to the search results a reader sees: the real Markdown pipeline, index and results list.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSearchAPI } from 'fumadocs-core/search/server';
import { renderMarkdown } from './markdown.ts';
import { excerpt, LONGEST } from './excerpt.ts';
import { recordsOf, resultsHtml, searchProblems, type SearchRecord } from './search-check.ts';

const FRAME = '<iframe srcdoc="&lt;b&gt;hi&lt;/b&gt;"></iframe>';
const META = '<meta http-equiv="refresh" content="0;url=https://example.com/">';
const DOCUMENT = `# The <as-title> component

Plain **bold** \`<as-code>\` text with [a link](https://example.com/).

${FRAME}

Inline ${META} here.

## A <as-heading> heading

| Name <as-th> | Meaning |
|---|---|
| a <as-td> | \`needs-you\` |

> Quoted <as-quote>.

- Item <as-item>

{{live}}
`;

async function index() {
  const page = await renderMarkdown(DOCUMENT, { link: (href) => href, components: {} });
  const api = createSearchAPI('advanced', { language: 'english', indexes: [{ id: '/x/', url: '/x/', title: page.title ?? '', structuredData: page.structuredData }] });
  return { api, records: recordsOf(await (await api.staticGET()).json()) };
}

test('HTML in a document is only ever text in the search results', async () => {
  const { api, records } = await index();
  const text = records.map((r) => r.content);
  for (const part of ['The <as-title> component', 'Plain bold <as-code> text with a link.', FRAME, `Inline ${META} here.`, 'A <as-heading> heading', 'Name <as-th> · Meaning', 'a <as-td> · needs-you', 'Quoted <as-quote>.', 'Item <as-item>']) {
    assert.ok(text.includes(part), `${part} is in the index as written`);
  }
  assert.ok(!text.some((t) => t.includes('{{')), 'a placeholder is not in the index');
  assert.deepEqual(searchProblems(records), []);
  const html = resultsHtml(records);
  assert.doesNotMatch(html, /<(iframe|meta|as-|parsed-markdown)/);
  assert.match(html, /&lt;iframe srcdoc=/);
  // What a search returns, not only what the index holds.
  const found = await api.search('iframe');
  assert.ok(found.length);
  assert.doesNotMatch(resultsHtml(found as unknown as SearchRecord[]), /<(iframe|meta|as-|parsed-markdown)/);
});

test('a record that belongs to a table is reported, because its header is drawn as Markdown', () => {
  assert.equal(searchProblems([{ id: '1', type: 'text', url: '/x/', content: '| a |\n| - |', table: 't' }]).length, 1);
});

test('a long result is cut to the part around its first match', () => {
  const words = (n: number, word: string) => Array(n).fill(word).join(' ');
  const long = `${words(300, 'before')} the licence says ${words(300, 'after')}`;
  const cut = excerpt(long, 'licence');
  assert.match(cut, /^…before .*the licence says after .*after…$/);
  assert.ok(cut.length <= LONGEST + 2, `${cut.length} characters`);
  assert.equal(excerpt('A short one, licence and all.', 'licence'), 'A short one, licence and all.');
  assert.match(excerpt(long, 'LICENCE missing'), /licence/, 'any of the words, in any case');
  assert.match(excerpt(long, 'before'), /^before .*…$/, 'nothing is left out at the start');
  assert.match(excerpt(`${words(300, 'before')} licence`, 'licence'), /^….*licence$/, 'nor at the end');
  assert.match(excerpt(long, 'licences'), /^before .*…$/, 'found by its stem only: from the start');
  assert.match(excerpt(long, 'c++ (a|b) ['), /^before/, 'signs are only ever text');
  assert.ok(excerpt('x'.repeat(5000), 'x').length <= LONGEST + 2, 'one word with no spaces');
  const faces = excerpt('😀'.repeat(3000), 'q');
  assert.ok(faces.isWellFormed(), 'never half an emoji');
  assert.ok(excerpt(`a${'😀'.repeat(150)}z${'😀'.repeat(150)}`, 'z').isWellFormed());
});
