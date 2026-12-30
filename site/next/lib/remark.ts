// The site's own rules for Markdown, as remark plugins: titles, links, raw HTML and section references.
import { sectionNumber, splitSections } from '../../headings.mjs';

export type Node = { type: string; value?: string; url?: string; depth?: number; children?: Node[]; data?: { hName?: string; hProperties?: Record<string, unknown> }; position?: { start: { offset?: number }; end: { offset?: number } } };

const visit = (node: Node, change: (child: Node, parent: Node) => Node[] | void) => {
  if (!node.children) return;
  node.children = node.children.flatMap((child) => {
    const next = change(child, node);
    if (next) return next;
    visit(child, change);
    return [child];
  });
};
const textOf = (node: Node): string => node.value ?? (node.type === 'break' ? ' ' : node.children?.map(textOf).join('')) ?? '';

/** Raw HTML is shown as text, as it always has been here. A script has no business in a document, so it stops the build. */
export function htmlAsText() {
  return (tree: Node) => visit(tree, (node, parent) => {
    if (node.type !== 'html') return;
    if (/<\/?script/i.test(node.value ?? '')) throw new Error(`raw <script> in Markdown: ${node.value?.slice(0, 80)}`);
    const text = { type: 'text', value: node.value };
    return [parent.type === 'root' ? { type: 'paragraph', children: [text] } : text];
  });
}

/** Rewrites every address in the text. */
export function rewriteLinks(link: (href: string) => string) {
  return (tree: Node) => visit(tree, (node) => {
    if ((node.type === 'link' || node.type === 'definition' || node.type === 'image') && node.url) node.url = link(node.url);
  });
}

/** The first heading is the page's title when it is a level one: the page sets it, so it leaves the text. */
export function takeTitle(found: { title: string | null; source: string }) {
  return (tree: Node, file: { value: unknown }) => {
    const first = tree.children?.findIndex((n) => n.type === 'heading') ?? -1;
    const heading = tree.children?.[first];
    if (heading?.depth !== 1) return;
    tree.children?.splice(first, 1);
    found.title = textOf(heading);
    found.source = String(file.value).slice(heading.children?.[0].position?.start.offset, heading.children?.at(-1)?.position?.end.offset);
  };
}

/** Links bare "§3.2" references to the section with that number. Runs after the headings have their addresses. */
export function linkSections() {
  return (tree: Node) => {
    const numbered = new Map<string, string>();
    visit(tree, (node) => {
      const number = node.type === 'heading' && sectionNumber(textOf(node));
      if (number) numbered.set(number, String(node.data?.hProperties?.id));
    });
    visit(tree, (node, parent) => {
      if (node.type === 'heading' || node.type === 'link' || node.type === 'linkReference') return [node];
      if (node.type !== 'text') return;
      const before = parent.children?.slice(0, parent.children.indexOf(node)).map(textOf).join('');
      return splitSections(node.value ?? '', numbered, before).map((part): Node => (typeof part === 'string'
        ? { type: 'text', value: part }
        : { type: 'link', url: `#${part.id}`, children: [{ type: 'text', value: part.text }] }));
    });
  };
}

/** Closes the list items that start with these words: native <details>, with a line that says what is inside. */
export function foldItems(folded: string[][]) {
  return (tree: Node) => {
    const left = new Map(folded.map(([start, summary]) => [start, summary]));
    visit(tree, (node) => {
      const start = node.type === 'listItem' && [...left.keys()].find((s) => textOf(node).startsWith(s));
      if (!start) return;
      const summary: Node = { type: 'summary', data: { hName: 'summary' }, children: [{ type: 'text', value: left.get(start) }] };
      node.children = [{ type: 'details', data: { hName: 'details', hProperties: { className: ['fold'] } }, children: [summary, ...node.children ?? []] }];
      left.delete(start);
      return [node];
    });
    if (left.size) throw new Error(`no list item starts with ${[...left.keys()].map((s) => JSON.stringify(s)).join(', ')}`);
  };
}

export type SearchText = { headings: { id: string; content: string }[]; contents: { heading: string | undefined; content: string }[] };

/**
 * Collects a page's words for search, as plain text: each heading, paragraph, quotation and table row, under the
 * heading it follows. Runs after the headings have their addresses, and after raw HTML has become text.
 */
export function searchText(found: SearchText) {
  return (tree: Node) => {
    let heading: string | undefined;
    const add = (text: string) => {
      const content = text.replace(/\s+/g, ' ').trim();
      if (content && !/^\{\{\w+\}\}$/.test(content)) found.contents.push({ heading, content });
    };
    const collect = (node: Node) => {
      if (node.type === 'heading') {
        heading = String(node.data?.hProperties?.id);
        found.headings.push({ id: heading, content: textOf(node).replace(/\s+/g, ' ').trim() });
      } else if (node.type === 'paragraph') add(textOf(node));
      else if (node.type === 'tableRow') add((node.children ?? []).map((cell) => textOf(cell).trim()).filter(Boolean).join(' · '));
      else node.children?.forEach(collect);
    };
    collect(tree);
  };
}
