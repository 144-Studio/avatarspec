import { createSearchAPI } from 'fumadocs-core/search/server';
import { loadPage, paths } from '@/lib/pages';

export const revalidate = false;
export const { staticGET: GET } = createSearchAPI('advanced', {
  language: 'english',
  sort: { enabled: false }, // results come by relevance, so the tables for sorting would only make the file larger
  indexes: () => Promise.all(paths.map(async (path) => {
    const page = await loadPage(path);
    if (!page) throw new Error(`no page at ${path}`);
    return { id: path, url: path, title: page.title, structuredData: page.structuredData };
  })),
});
