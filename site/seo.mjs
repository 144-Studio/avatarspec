// Checks what search engines and link previews read: titles, descriptions, canonical and social tags, the sitemap.
// Nothing here is particular to this site: the address comes from the caller.

import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pageAddress, walk } from './paths.mjs';

const decode = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const attrs = (tag) => Object.fromEntries([...tag.matchAll(/\s([a-z:-]+)="([^"]*)"/gi)].map((m) => [m[1].toLowerCase(), decode(m[2])]));

/** The tags of one page's head that search engines and link previews use. */
export function readTags(html) {
  const head = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(html)?.[1] ?? '';
  const metas = [...head.matchAll(/<meta\b[^>]*>/gi)].map((m) => attrs(m[0]));
  const links = [...head.matchAll(/<link\b[^>]*>/gi)].map((m) => attrs(m[0]));
  const meta = (name) => metas.filter((m) => m.name === name || m.property === name).map((m) => m.content?.trim() ?? '');
  return {
    lang: attrs(/<html\b[^>]*>/i.exec(html)?.[0] ?? '').lang,
    titles: [...head.matchAll(/<title>([\s\S]*?)<\/title>/gi)].map((m) => decode(m[1]).trim()),
    canonical: links.filter((l) => l.rel === 'canonical').map((l) => l.href),
    h1: (html.match(/<h1[\s>]/gi) ?? []).length,
    meta,
  };
}

export function checkSeo(dist, origin) {
  const problems = [];
  const titles = new Map();
  const pages = walk(dist).filter((f) => f.endsWith('index.html')).map((f) => [pageAddress(`/${relative(dist, f).split('\\').join('/').slice(0, -'index.html'.length)}`), f]);
  for (const [path, file] of pages) {
    const { lang, titles: title, canonical, h1, meta } = readTags(readFileSync(file, 'utf8'));
    const say = (text) => problems.push(`${path}: ${text}`);
    const url = origin + path;
    if (!lang) say('no lang on <html>');
    if (title.length !== 1 || !title[0]) say('needs exactly one <title>');
    else if (titles.has(title[0])) say(`same <title> as ${titles.get(title[0])}`);
    else titles.set(title[0], path);
    if (h1 !== 1) say(`${h1} <h1> headings, not one`);
    if (canonical.length !== 1 || canonical[0] !== url) say(`canonical link is not ${url}`);
    for (const name of ['description', 'og:title', 'og:description', 'og:type', 'og:site_name', 'twitter:card']) {
      if (meta(name).length !== 1 || !meta(name)[0]) say(`needs exactly one ${name}`);
    }
    if (meta('og:url')[0] !== url) say(`og:url is not ${url}`);
    const image = meta('og:image')[0];
    if (!image?.startsWith(`${origin}/`) || !existsSync(join(dist, image.slice(origin.length)))) say('og:image is not a file this site serves');
    if (/noindex/i.test(meta('robots').join())) say('asks search engines not to list it');
  }
  const read = (name) => (existsSync(join(dist, name)) ? readFileSync(join(dist, name), 'utf8') : '');
  const listed = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => decode(m[1]));
  const wanted = pages.map(([path]) => origin + path);
  for (const u of wanted) if (!listed.includes(u)) problems.push(`sitemap.xml: ${u} is missing`);
  for (const u of listed) if (!wanted.includes(u)) problems.push(`sitemap.xml: ${u} is not a page`);
  if (!read('robots.txt').includes(`Sitemap: ${origin}/sitemap.xml`)) problems.push('robots.txt: does not name the sitemap');
  return problems;
}
