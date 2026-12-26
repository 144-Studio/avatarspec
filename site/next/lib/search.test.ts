// From a document to the search results a reader sees: the real Markdown pipeline, index and results list.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSearchAPI } from 'fumadocs-core/search/server';
import { renderMarkdown } from './markdown.ts';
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
