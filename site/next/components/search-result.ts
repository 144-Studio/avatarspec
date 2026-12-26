'use client';
import { createElement, type ComponentProps } from 'react';
import { SearchDialogListItem } from 'fumadocs-ui/components/dialog/search';

const asText = (content: string) => content;

/** One search result. Its words are shown as they are, never read as Markdown or HTML. */
export function SearchResult(props: ComponentProps<typeof SearchDialogListItem>) {
  return createElement(SearchDialogListItem, { ...props, renderMarkdown: asText });
}
