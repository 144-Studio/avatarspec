// The pages this project builds: every page a section's sidebar links to. Most come from one Markdown file each.
import { join } from 'node:path';
import { cache } from 'react';
import type { ReactNode } from 'react';
import type { Node, Root } from 'fumadocs-core/page-tree';
import { DOC_CONTENT, DOCS_HUB, FOLDED_ITEMS, KEPT_IDS, LISTING_NOTES, LISTING_TITLES, NAV, PAGES, RAW_MD, SECTIONS, STACKED_TABLES } from '../../config.mjs';
import { createLinks, readDocument } from '../../links.mjs';
import { createShell } from '../../shell.mjs';
import { components } from '@/components/markdown';
import { BrandFiles, BrandMarks, DocsHub, FileTable, Licence, Source } from '@/components/own-pages';
import { renderMarkdown } from './markdown';

const ROOT = join(process.cwd(), '../..');
export const links = createLinks(ROOT);
export const shell = createShell(ROOT);

type Page = {
  path: string; file?: string; title?: string; subtitle?: string; listing?: string; nav?: string; guide?: boolean; next?: string[];
  /** Set on a page this project writes itself: what goes around its Markdown, if it has any, and what search finds. */
  own?: { heading?: ReactNode; before: ReactNode; after?: ReactNode; search?: string[] };
};
const guides: Page[] = [['getting-started.md', '/docs/hosts/'], ...DOC_CONTENT].map(([name, path, title]) => ({ file: `site/content/${name}`, path, title, nav: 'docs', guide: true }));
const notes: Record<string, string> = LISTING_NOTES;
const titles: Record<string, string> = LISTING_TITLES;
const kept: Record<string, Record<string, string>> = KEPT_IDS;
const folded: Record<string, string[][]> = FOLDED_ITEMS;
/** The listing of a schema folder, at its own address. */
const schemaPage = (dir: string): Page => {
  const files = links.listFolder(dir);
  return { path: `/${dir}`, title: titles[dir] ?? `${dir}/`, nav: 'spec', own: {
    heading: titles[dir] ?? <code>{dir}/</code>,
    before: <>{notes[dir] ? <p>{notes[dir]}</p> : null}<FileTable files={files} /><Source href={links.sourceHref(dir)} name={`${dir}/`} /></>,
    search: [`Schemas: ${files.map((f) => f.name).join(', ')}`],
  } };
};
const own: Page[] = [
  { path: '/docs/', title: 'Docs', nav: 'docs', own: { before: <DocsHub has={shell.has} />, search: DOCS_HUB.map((c) => `${c.title}. ${c.text}`) } },
  schemaPage('schema/0.1'), schemaPage('schema/voice/0.1'),
  { path: '/brand/', title: 'Brand', file: 'site/brand/BRAND.md', own: { before: <BrandMarks />, after: <BrandFiles /> } },
  { path: '/license/', title: 'License', own: { before: <Licence text={readDocument(ROOT, 'LICENSE')} />, search: ['Apache License 2.0 for the specification text, schemas, code and tests. CC0 1.0 for the sample art and fixtures, except the people on the street corner: MIT, Microsoft.'] } },
];
export const pages: Page[] = [...PAGES, ...guides, ...own].filter((p) => shell.has(p.path));
export const paths = pages.map((p) => p.path);
/** The pages that open without a full page load. Next.js looks for an address with a dot in it in the wrong place. */
export const inAppPaths = paths.filter((p) => p.endsWith('/'));

export const loadPage = cache(async (path: string) => {
  const page = pages.find((p) => p.path === path);
  if (!page) return null;
  const { file } = page;
  const content = file ? await renderMarkdown(readDocument(ROOT, file), {
    link: (href) => links.siteHref(href, file),
    sections: file === 'SPEC.md',
    kept: kept[file],
    folded: folded[file],
    components,
  }) : { title: null, heading: null, body: null, toc: [], structuredData: { headings: [], contents: [] } };
  if (page.own) {
    const { heading, before, after, search = [] } = page.own;
    return {
      ...page, ...content, heading, title: page.title ?? path, source: null, files: null, stacked: false,
      body: <>{before}{content.body}{after}</>,
      structuredData: { ...content.structuredData, contents: [...search.map((text) => ({ heading: undefined, content: text })), ...content.structuredData.contents] },
    };
  }
  return {
    ...page,
    ...content,
    stacked: STACKED_TABLES.includes(path),
    // A guide is named by its own heading; the other pages are named in the configuration.
    title: (page.guide && content.title) || page.title || content.title || path,
    source: page.guide || !file ? null : { name: file, href: links.sourceHref(file), raw: RAW_MD.includes(file) ? `/${file}` : null },
    files: page.listing ? links.listFolder(page.listing) : null,
  };
});

/** The header link each page belongs under, by its address with a slash at the end. */
export const navOf = Object.fromEntries(pages.map((p) => [p.path.replace(/\/?$/, '/'), NAV.find((n) => n.key === p.nav)?.href ?? null]));

/** The sidebar: the same sections and labels as the rest of the site. */
export function pageTree(): Root {
  const item = (url: string, name: string): Node[] => (shell.has(url) ? [{ type: 'page', name, url, external: false }] : []);
  type Section = { label: string; items: string[][]; group?: { label: string; paths: string[] } };
  const sections = Object.values<Section>(SECTIONS).map(({ label, items, group }): Node => {
    const alone = items.filter(([url]) => !group?.paths.includes(url)).flatMap(([url, name]) => item(url, name));
    // The group's own name says "(draft)", so its pages need not.
    const together = items.filter(([url]) => group?.paths.includes(url)).flatMap(([url, name]) => item(url, name.replace(' (draft)', '')));
    return { type: 'folder', name: label, defaultOpen: true, children: [...alone, ...(group && together.length ? [{ type: 'folder', name: group.label, children: together } satisfies Node] : [])] };
  });
  return { name: 'Avatar Spec', children: sections };
}
