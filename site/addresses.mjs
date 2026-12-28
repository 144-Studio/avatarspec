// The addresses the site has published, and the check that none of them stops working.
//
//   node site/addresses.mjs update             add what site/dist serves to the list; nothing is ever dropped
//   node site/addresses.mjs live <origin>      check the list against a running site
//   node site/addresses.mjs compare <a> <b>    list every file that differs between two builds, browser scripts first
//
// The list (site/addresses.json) holds pages with their link targets, files, and redirects. To retire an address on
// purpose, delete its line by hand. Nothing here is particular to this site: the paths come from the caller.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decode, pageAddress, walk } from './paths.mjs';

const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const idsIn = (html) => new Set([...html.matchAll(/<[a-z][^>]*?\sid="([^"]+)"/gi)].map((m) => decode(m[1])));
const headingIds = (html) => [...html.matchAll(/<h[1-6]\b[^>]*?\sid="([^"]+)"/gi)].map((m) => decode(m[1]));

/** What a build serves: `pages` maps each page to the link targets readers may have saved (every heading with an id,
 *  and any id a link on the site points at), `files` lists the other files `keep` accepts, `redirects` maps old to new.
 *  `passing` says which link targets are only there for now, and so are left out. */
export function collect(dist, { keep = () => true, passing = () => false } = {}) {
  const pages = new Map();
  const files = [];
  const html = new Map();
  for (const f of walk(dist)) {
    const p = `/${relative(dist, f).split('\\').join('/')}`;
    if (p.endsWith('/index.html')) html.set(pageAddress(p.slice(0, -'index.html'.length)), readFileSync(f, 'utf8'));
    else if (keep(p)) files.push(p);
  }
  for (const [p, text] of html) pages.set(p, new Set(headingIds(text)));
  for (const [p, text] of html) {
    for (const [, raw] of text.matchAll(/<a\b[^>]*?\shref="([^"]*#[^"]+)"/gi)) {
      const href = decode(raw);
      if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(href)) continue;
      const [path, frag] = href.split('#');
      const target = path ? pageAddress(posix.resolve(p, path) + (path.endsWith('/') && path !== '/' ? '/' : '')) : p;
      const id = decodeURIComponent(frag);
      if (html.has(target) && idsIn(html.get(target)).has(id)) pages.get(target).add(id);
    }
  }
  const config = join(dist, 'vercel.json');
  const redirects = existsSync(config) ? (JSON.parse(readFileSync(config, 'utf8')).redirects ?? []) : [];
  return {
    pages: Object.fromEntries([...pages].sort(([a], [b]) => byName(a, b)).map(([p, ids]) => [p, [...ids].filter((id) => !passing(p, id)).sort(byName)])),
    files: files.sort(byName),
    redirects: Object.fromEntries(redirects.map((r) => [r.source, r.destination]).sort(([a], [b]) => byName(a, b))),
  };
}

/** Every listed address the build no longer serves. A page may become a redirect; its link targets move with it. */
export function checkAddresses(dist, list) {
  const problems = [];
  const now = collect(dist);
  const pageFile = (p) => join(dist, p, 'index.html');
  for (const [p, ids] of Object.entries(list.pages)) {
    const at = now.redirects[p] ?? p;
    if (!existsSync(pageFile(at))) { problems.push(`${p}: published before, and no longer served`); continue; }
    const have = idsIn(readFileSync(pageFile(at), 'utf8'));
    for (const id of ids) if (!have.has(id)) problems.push(`${p}#${id}: published before, and no longer on the page`);
  }
  for (const p of list.files) {
    if (!now.redirects[p] && !existsSync(join(dist, p))) problems.push(`${p}: published before, and no longer served`);
  }
  for (const from of Object.keys(list.redirects)) {
    if (!now.redirects[from] && !existsSync(pageFile(from))) problems.push(`${from}: redirected before, and no longer does`);
  }
  return problems;
}

/** The list with everything `found` adds. Nothing already listed is dropped. */
export function merge(list, found) {
  const pages = { ...list.pages };
  for (const [p, ids] of Object.entries(found.pages)) pages[p] = [...new Set([...(pages[p] ?? []), ...ids])].sort(byName);
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => byName(a, b)));
  return {
    pages: sorted(pages),
    files: [...new Set([...list.files, ...found.files])].sort(byName),
    redirects: sorted({ ...list.redirects, ...found.redirects }),
  };
}

export const count = (list) => Object.keys(list.pages).length + Object.values(list.pages).flat().length + list.files.length + Object.keys(list.redirects).length;

/** Files that are only in one build, or differ between the two. */
export function compareBuilds(a, b) {
  const sums = (dir) => new Map(walk(dir).map((f) => [`/${relative(dir, f).split('\\').join('/')}`, createHash('sha256').update(readFileSync(f)).digest('hex')]));
  const [x, y] = [sums(a), sums(b)];
  if (!x.size || !y.size) throw new Error(`${x.size ? b : a} is empty`);
  return {
    removed: [...x.keys()].filter((p) => !y.has(p)).sort(byName),
    added: [...y.keys()].filter((p) => !x.has(p)).sort(byName),
    changed: [...x.keys()].filter((p) => y.has(p) && x.get(p) !== y.get(p)).sort(byName),
    same: [...x.keys()].filter((p) => x.get(p) === y.get(p)).length,
  };
}

/** Every listed address a running site does not answer. */
export async function checkLive(origin, list, { fetch: get = fetch, parallel = 8 } = {}) {
  const problems = [];
  const at = (p) => new URL(p, origin).href;
  const jobs = [
    ...Object.entries(list.pages).map(([p, ids]) => async () => {
      const res = await get(at(p));
      if (!res.ok) return problems.push(`${p}: ${res.status}`);
      const have = idsIn(await res.text());
      for (const id of ids) if (!have.has(id)) problems.push(`${p}#${id}: not on the page`);
    }),
    ...list.files.map((p) => async () => {
      const res = await get(at(p), { method: 'HEAD' });
      if (!res.ok) problems.push(`${p}: ${res.status}`);
    }),
    ...Object.entries(list.redirects).map(([from, to]) => async () => {
      const res = await get(at(from), { redirect: 'manual' });
      const target = res.headers.get('location');
      if (res.status < 300 || res.status > 399 || !target || new URL(target, at(from)).pathname !== to) problems.push(`${from}: does not redirect to ${to}`);
    }),
  ];
  const guarded = jobs.map((job) => () => job().catch((e) => problems.push(`request failed: ${e.message}`)));
  await Promise.all(Array.from({ length: parallel }, async () => { while (guarded.length) await guarded.shift()(); }));
  return problems.sort(byName);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = dirname(fileURLToPath(import.meta.url));
  const LIST = join(here, 'addresses.json');
  const [command, ...args] = process.argv.slice(2);
  const read = () => (existsSync(LIST) ? JSON.parse(readFileSync(LIST, 'utf8')) : { pages: {}, files: [], redirects: {} });
  const report = (problems, ok) => {
    for (const p of problems) console.error(`  ${p}`);
    console.log(problems.length ? `addresses: ${problems.length} problem(s)` : `addresses: ${ok}`);
    process.exitCode = problems.length ? 1 : 0;
  };
  if (command === 'update') {
    const { ADDRESS_FILES, PASSING_IDS } = await import('./config.mjs');
    const before = read();
    const after = merge(before, collect(join(here, 'dist'), { keep: ADDRESS_FILES, passing: PASSING_IDS }));
    writeFileSync(LIST, `${JSON.stringify(after, null, 1)}\n`);
    console.log(`addresses: ${count(after)} listed, ${count(after) - count(before)} new`);
  } else if (command === 'live' && args[0]) {
    report(await checkLive(args[0], read()), `all ${count(read())} answer at ${args[0]}`);
  } else if (command === 'compare' && args[1]) {
    const { removed, added, changed, same } = compareBuilds(args[0], args[1]);
    const differ = Object.entries({ removed, added, changed }).flatMap(([word, paths]) => paths.map((p) => ({ line: `  ${word} ${p}`, script: /\.m?js$/.test(p) })));
    for (const { line } of [...differ.filter((d) => d.script), ...differ.filter((d) => !d.script)]) console.log(line);
    console.log(`compare: ${same} the same, ${changed.length} changed, ${added.length} added, ${removed.length} removed`);
    process.exitCode = removed.length || added.length || changed.length ? 1 : 0;
  } else {
    console.error('usage: node site/addresses.mjs update | live <origin> | compare <build> <build>');
    process.exitCode = 2;
  }
}
