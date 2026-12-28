'use client';
import { createElement, type ComponentProps } from 'react';
import { SearchDialogListItem } from 'fumadocs-ui/components/dialog/search';
import { excerpt } from '../lib/excerpt.ts';

type Props = ComponentProps<typeof SearchDialogListItem> & { query?: string };

/** One search result. Its words are shown as they are, never read as Markdown or HTML, and a long text is cut to the part around the match. */
export function SearchResult({ query = '', ...props }: Props) {
  const { item } = props;
  const asText = (content: string) => (item.type === 'text' ? excerpt(content, query) : content);
  // A new key when the words change: the list underlines matches in the text it first drew.
  const shown = 'content' in item && typeof item.content === 'string' ? asText(item.content) : '';
  return createElement(SearchDialogListItem, { ...props, key: shown, renderMarkdown: asText });
}
