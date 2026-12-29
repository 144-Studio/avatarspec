// Turns one of the repository's Markdown files into a page. The files are plain Markdown, never MDX: nothing in one
// can run, in the build or in a reader's browser.
import type { ComponentProps, ReactNode } from 'react';
import { createMarkdownRenderer } from 'fumadocs-core/content/md';
import { remarkGfm } from 'fumadocs-core/mdx-plugins/remark-gfm';
import { remarkHeading } from 'fumadocs-core/mdx-plugins/remark-heading';
import type { TOCItemType } from 'fumadocs-core/toc';
import { headingIds } from '../../headings.mjs';
import { foldItems, htmlAsText, linkSections, rewriteLinks, searchText, takeTitle, type SearchText } from './remark.ts';

type File = { value: unknown; data: { toc?: TOCItemType[] } };

export type Rendered = { title: string | null; heading: ReactNode; body: ReactNode; toc: TOCItemType[]; structuredData: SearchText };
type Options = {
  /** Rewrites a link's address. */
  link: (href: string) => string;
  /** Link bare "§3.2" references to the section with that number. */
  sections?: boolean;
  /** Addresses to keep for headings whose words changed (KEPT_IDS in site/config.mjs). */
  kept?: Record<string, string>;
  /** List items to close, each with the line that stands for it (FOLDED_ITEMS in site/config.mjs). */
  folded?: string[][];
  components: ComponentProps<ReturnType<typeof createMarkdownRenderer>['MarkdownServer']>['components'];
};

export async function renderMarkdown(source: string, { link, sections = false, kept, folded = [], components }: Options): Promise<Rendered> {
  const idFor = headingIds(kept);
  const found = { title: null as string | null, source: '' };
  const structuredData: SearchText = { headings: [], contents: [] };
  let data: File['data'] = {};
  const { MarkdownServer } = createMarkdownRenderer({
    remarkPlugins: [
      remarkGfm,
      htmlAsText,
      [rewriteLinks, link],
      [takeTitle, found],
      [remarkHeading, { slug: (_root: unknown, _heading: unknown, text: string) => idFor(text), customId: false }],
      [searchText, structuredData],
      ...(sections ? [linkSections] : []),
      [foldItems, folded],
      () => (_tree: unknown, file: File) => { data = file.data; },
    ],
  });
  const body = await MarkdownServer({ children: source, components });
  // The title can hold code ("The `<as-avatar>` component"), so it is rendered too, without its paragraph.
  const inline = createMarkdownRenderer({ remarkPlugins: [remarkGfm, htmlAsText] });
  const heading = found.title ? await inline.MarkdownServer({ children: found.source, components: { p: ({ children }) => children } }) : null;
  return { title: found.title, heading, body, toc: data.toc ?? [], structuredData };
}
