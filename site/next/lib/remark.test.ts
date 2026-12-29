import assert from 'node:assert/strict';
import { test } from 'node:test';
import { foldItems, htmlAsText, linkSections, rewriteLinks, takeTitle, type Node } from './remark.ts';

const text = (value: string): Node => ({ type: 'text', value });
const heading = (depth: number, value: string, id?: string): Node => ({ type: 'heading', depth, children: [text(value)], data: { hProperties: { id } } });
const paragraph = (...children: Node[]): Node => ({ type: 'paragraph', children });
const root = (...children: Node[]): Node => ({ type: 'root', children });

test('raw HTML is shown as text', () => {
  const tree = root({ type: 'html', value: '<b onclick="x()">hi</b>' }, paragraph({ type: 'html', value: '<i>' }));
  htmlAsText()(tree);
  assert.deepEqual(tree, root(paragraph(text('<b onclick="x()">hi</b>')), paragraph(text('<i>'))));
});

test('a raw script stops the build', () => {
  for (const value of ['<script>alert(1)</script>', '<SCRIPT src="/x.js">', '<div><script type="module">', '</script>']) {
    assert.throws(() => htmlAsText()(root({ type: 'html', value })), /raw <script>/);
    assert.throws(() => htmlAsText()(root(paragraph({ type: 'html', value }))), /raw <script>/);
  }
});

test('links, definitions and images are rewritten', () => {
  const tree = root(paragraph({ type: 'link', url: 'a', children: [text('a')] }, { type: 'image', url: 'b' }), { type: 'definition', url: 'c' });
  rewriteLinks((href) => `/${href}/`)(tree);
  assert.deepEqual([tree.children?.[0].children?.[0].url, tree.children?.[0].children?.[1].url, tree.children?.[1].url], ['/a/', '/b/', '/c/']);
});

test('only a leading level one heading becomes the title', () => {
  const find = (tree: Node) => {
    const found = { title: null as string | null, source: '' };
    takeTitle(found)(tree, { value: '' });
    return [found.title, tree.children?.length];
  };
  assert.deepEqual(find(root(heading(1, 'Title'), paragraph(text('x')))), ['Title', 1]);
  assert.deepEqual(find(root(heading(2, 'Part'), heading(1, 'Late'))), [null, 2]);
});

test('section references are linked, but not in code, links or headings', () => {
  const link: Node = { type: 'link', url: '/x/', children: [text('§3')] };
  const code: Node = { type: 'inlineCode', value: '§3' };
  const tree = root(heading(2, '3. Order, see §3', '3-order'), paragraph(text('see §3 and §9'), structuredClone(link), structuredClone(code)));
  linkSections()(tree);
  assert.deepEqual(tree.children?.[1], paragraph(text('see '), { type: 'link', url: '#3-order', children: [text('§3')] }, text(' and §9'), link, code));
  assert.deepEqual(tree.children?.[0].children, [text('3. Order, see §3')]);
});

test('a list item is closed under its summary, and a missing one stops the build', () => {
  const item = (value: string): Node => ({ type: 'listItem', children: [paragraph(text(value))] });
  const tree = root({ type: 'list', children: [item('First thing.'), item('Second thing.')] });
  foldItems([['Second', 'What the second covers']])(tree);
  const [first, second] = tree.children?.[0].children ?? [];
  assert.deepEqual(first, item('First thing.'));
  assert.equal(second.type, 'listItem');
  assert.equal(second.children?.[0].type, 'details');
  assert.deepEqual(second.children?.[0].children?.map((n) => n.type), ['summary', 'paragraph']);
  assert.throws(() => foldItems([['Third', 'x']])(tree), /no list item starts with "Third"/);
});

test('a section of another document is not linked to this page', () => {
  const named = paragraph({ type: 'link', url: '/voice/', children: [text('VOICE.md')] }, text(' §3 and §3, then ours: §3'));
  const tree = root(heading(2, '3. Order', '3-order'), paragraph(text('VOICE.md §3')), named);
  linkSections()(tree);
  assert.deepEqual(tree.children?.[1], paragraph(text('VOICE.md §3')));
  assert.deepEqual(tree.children?.[2].children?.slice(1), [text(' §3 and §3, then ours: '), { type: 'link', url: '#3-order', children: [text('§3')] }]);
});
