// Paths the site's build and checks share.

import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// A page's address: its folder. Vercel reads a last segment with a dot in it as a file name and serves /schema/0.1,
// not /schema/0.1/, so a folder named that way has no slash.
export const pageAddress = (folder) => (/\.\w+\/$/.test(folder) ? folder.slice(0, -1) : folder);

/** Text as it goes into a page, in content or a double-quoted attribute. */
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Attribute or text content as the page means it, for the four characters esc() replaces. */
export const decode = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

/** Every page of a built site: [address, file]. */
export const pagesIn = (dist) => walk(dist).filter((f) => f.endsWith('index.html'))
  .map((f) => [pageAddress(`/${relative(dist, f).split('\\').join('/').slice(0, -'index.html'.length)}`), f]);
