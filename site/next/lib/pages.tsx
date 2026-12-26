// The pages this project builds: every Markdown page in site/config.mjs, and the guides in site/content/.
import { join } from 'node:path';
import { cache } from 'react';
import type { Node, Root } from 'fumadocs-core/page-tree';
import { DOC_CONTENT, NAV, PAGES, RAW_MD, SECTIONS } from '../../config.mjs';
import { createLinks, readDocument } from '../../links.mjs';
import { createShell } from '../../shell.mjs';
import { components } from '@/components/markdown';
import { renderMarkdown } from './markdown';

const ROOT = join(process.cwd(), '../..');
export const links = createLinks(ROOT);
export const shell = createShell(ROOT);

type Page = { file: string; path: string; title?: string; subtitle?: string; listing?: string; nav?: string; guide?: boolean };
const guides: Page[] = [['getting-started.md', '/docs/hosts/'], ...DOC_CONTENT].map(([name, path, title]) => ({ file: `site/content/${name}`, path, title, nav: 'docs', guide: true }));
export const pages: Page[] = [...PAGES, ...guides].filter((p) => shell.has(p.path));
export const paths = pages.map((p) => p.path);

export const loadPage = cache(async (path: string) => {
  const page = pages.find((p) => p.path === path);
  if (!page) return null;
  const content = await renderMarkdown(readDocument(ROOT, page.file), {
    link: (href) => links.siteHref(href, page.file),
    sections: page.file === 'SPEC.md',
    components,
  });
  return {
    ...page,
    ...content,
    // A guide is named by its own heading; the other pages are named in the configuration.
    title: (page.guide && content.title) || page.title || content.title || path,
    source: page.guide ? null : { file: page.file, href: links.sourceHref(page.file), raw: RAW_MD.includes(page.file) ? `/${page.file}` : null },
    files: page.listing ? links.listFolder(page.listing) : null,
  };
});

/** The header link each page belongs under. */
export const navOf = Object.fromEntries(pages.map((p) => [p.path, NAV.find((n) => n.key === p.nav)?.href ?? null]));

/** The sidebar: the same sections and labels as the rest of the site, and the packages page, which has no section. */
export function pageTree(): Root {
  const item = (url: string, name: string): Node[] => (shell.has(url) ? [{ type: 'page', name, url, external: false }] : []);
  const sections = Object.values(SECTIONS).map((s): Node => ({ type: 'folder', name: s.label, defaultOpen: true, children: s.items.flatMap(([url, label]) => item(url, label)) }));
  return { name: 'Avatar Spec', children: [...sections, ...item('/packages/', 'Packages')] };
}
