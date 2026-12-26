// The pages this project builds: every Markdown page in site/config.mjs, and the guides in site/content/.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { cache } from 'react';
import type { Node, Root } from 'fumadocs-core/page-tree';
import { DOC_CONTENT, PAGES, RAW_MD, SECTIONS } from '../../config.mjs';
import { createLinks, readDocument } from '../../links.mjs';
import { components } from '@/components/markdown';
import { renderMarkdown } from './markdown';

const ROOT = join(process.cwd(), '../..');
export const links = createLinks(ROOT);

type Page = { file: string; path: string; title?: string; subtitle?: string; listing?: string; guide?: boolean };
const guides: Page[] = [['getting-started.md', '/docs/hosts/'], ...DOC_CONTENT].map(([name, path, title]) => ({ file: `site/content/${name}`, path, title, guide: true }));
export const pages: Page[] = [...PAGES, ...guides].filter((p) => existsSync(join(ROOT, p.file)));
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

/** The sidebar: the same sections and labels as the rest of the site, and the packages page, which has no section. */
export function pageTree(): Root {
  // Pages the site's other builder makes. They are always built, so a link to one is safe.
  const others = ['/schema/0.1', '/docs/', '/brand/', '/license/'];
  const item = (url: string, name: string): Node[] => (paths.includes(url) || others.includes(url) ? [{ type: 'page', name, url, external: false }] : []);
  const sections = Object.values(SECTIONS).map((s): Node => ({ type: 'folder', name: s.label, defaultOpen: true, children: s.items.flatMap(([url, label]) => item(url, label)) }));
  return { name: 'Avatar Spec', children: [...sections, ...item('/packages/', 'Packages')] };
}
