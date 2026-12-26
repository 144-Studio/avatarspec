// Runs axe-core on every page of a built site, in light and dark, under the site's own response headers.
//   npm run build:site && npm run check:a11y
// It drives the Chrome already on the machine and downloads nothing. Set CHROME to use another Chromium.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { walk } from './paths.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.apng': 'image/apng', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

/** Serve `dist` on this machine only, with `headers` on every response. */
export async function serve(dist, headers = {}) {
  const root = resolve(dist);
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    let file = join(root, path.endsWith('/') ? `${path}index.html` : path);
    const found = file.startsWith(root) && existsSync(file) && statSync(file).isFile();
    if (!found) file = join(root, '404.html');
    res.writeHead(found ? 200 : 404, { ...headers, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

/** Every problem axe-core finds, and how many page runs it took. `known` maps a rule to the pages already known to
 *  break it ('*' for all): those are not reported, and an entry that no longer happens is, so the list only shrinks. */
export async function checkA11y(dist, { headers, known = {}, parallel = 4, launch = {} } = {}) {
  const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  // A browser that is missing or will not start fails the check. Playwright leaves Chrome's sandbox off unless asked.
  const browser = await chromium.launch({ ...launch, chromiumSandbox: true });
  const site = await serve(dist, headers);
  const problems = [];
  const seen = new Set();
  const pages = walk(dist).filter((f) => f.endsWith('index.html')).map((f) => `/${relative(dist, f).split('\\').join('/').slice(0, -'index.html'.length)}`);
  const jobs = [...pages, '/no-such-page/'].flatMap((path) => ['light', 'dark'].map((scheme) => ({ path, scheme })));
  const runs = jobs.length;
  try {
    await Promise.all(Array.from({ length: parallel }, async () => {
      while (jobs.length) {
        const { path, scheme } = jobs.shift();
        // Reduced motion, so a fade half way through is not measured as low contrast.
        const context = await browser.newContext({ colorScheme: scheme, reducedMotion: 'reduce' });
        const page = await context.newPage();
        // Idle, not just loaded: an avatar has no name until its package arrives.
        await page.goto(site.origin + path, { waitUntil: 'networkidle' });
        await page.evaluate(axe);
        const { violations } = await page.evaluate((runOnly) => globalThis.axe.run(document, { runOnly, resultTypes: ['violations'] }), RULES);
        for (const v of violations) {
          const entry = [path, '*'].find((p) => known[v.id]?.includes(p));
          if (entry) { seen.add(`${v.id} ${entry}`); continue; }
          problems.push(`${path} (${scheme}): ${v.id}: ${v.help} [${v.nodes.slice(0, 3).map((n) => n.target.flat().join(' ')).join(' | ')}${v.nodes.length > 3 ? ` and ${v.nodes.length - 3} more` : ''}]`);
        }
        await context.close();
      }
    }));
  } finally {
    await browser.close();
    site.close();
  }
  for (const [rule, paths] of Object.entries(known)) {
    for (const p of paths) if (!seen.has(`${rule} ${p}`)) problems.push(`${p}: ${rule} no longer happens; take it off the known list`);
  }
  return { problems: problems.sort(), runs };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { HEADERS, A11Y_KNOWN } = await import('./config.mjs');
  const dist = join(dirname(fileURLToPath(import.meta.url)), 'dist');
  if (!existsSync(dist)) {
    console.error('a11y: no build at site/dist; run npm run build:site first');
    process.exit(1);
  }
  const launch = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
  const { problems, runs } = await checkA11y(dist, { headers: HEADERS, known: A11Y_KNOWN, launch });
  for (const p of problems) console.error(`  ${p}`);
  console.log(problems.length ? `a11y: ${problems.length} new problem(s) in ${runs} runs` : `a11y: no new problems in ${runs} runs`);
  process.exitCode = problems.length ? 1 : 0;
}
