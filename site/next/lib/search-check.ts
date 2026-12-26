// Checks the search index against the component that shows it: a record may only ever add text to a result.
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FrameworkProvider } from 'fumadocs-core/framework';
import { SearchDialog, SearchDialogList } from 'fumadocs-ui/components/dialog/search';
import { SearchResult } from '../components/search-result.ts';

export type SearchRecord = { id: string; type: string; url: string; content: string; breadcrumbs?: string[]; table?: string };
type Items = ComponentProps<typeof SearchDialogList>['items'];

/** The records of an exported index (search.json). */
export function recordsOf(index: { docs: { docs: Record<string, SearchRecord> } }): SearchRecord[] {
  return Object.values(index.docs.docs);
}

/** The results list's HTML for some records, from the same components the page uses. */
export function resultsHtml(records: SearchRecord[]): string {
  // The search client also parses each record as Markdown. If the list ever showed that instead, the mark would appear.
  const hastContent = { type: 'root', children: [{ type: 'element', tagName: 'parsed-markdown', properties: {}, children: [] }] };
  const items = records.map((r) => ({ ...r, hastContent })) as unknown as Items;
  const list = createElement(SearchDialogList, { items, Item: (props) => createElement(SearchResult, props) });
  const dialog = createElement(SearchDialog, { open: true, onOpenChange() {}, search: 'x', onSearchChange() {}, children: list });
  const router = { push() {}, refresh() {} };
  return renderToStaticMarkup(createElement(FrameworkProvider, { usePathname: () => '/', useParams: () => ({}), useRouter: () => router, children: dialog }));
}

const tags = (html: string) => (html.match(/<[^>]*>/g) ?? []).join('');

/** Every record that would put anything but text into the results. */
export function searchProblems(records: SearchRecord[]): string[] {
  return records.flatMap((record) => {
    const name = `${record.url} ${JSON.stringify(record.content.slice(0, 60))}`;
    // Fumadocs draws a table's header itself, as Markdown, so no record may belong to a table.
    if (record.table !== undefined) return [`${name}: belongs to a table`];
    if (record.breadcrumbs?.length) return [`${name}: has breadcrumbs, which this check does not cover`];
    const plain = tags(resultsHtml([{ ...record, content: 'x' }]));
    return tags(resultsHtml([record])) === plain && !plain.includes('parsed-markdown') ? [] : [`${name}: adds an element`];
  });
}
