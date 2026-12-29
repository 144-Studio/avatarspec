// Runs axe-core on every page of a built site, in light and dark, under the headers its vercel.json gives each address.
//   npm run check:a11y                after the site is built and joined (site/README.md)
//   node site/a11y.mjs site/joined    checks another build, such as the preview from site/join.mjs
// It also points at every avatar in the home page's crowd on two narrow screens: no name may make the page scroll sideways.
// It drives the Chrome already on the machine and downloads nothing. Set CHROME to use another Chromium.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { pageAddress, pagesIn } from './paths.mjs';
import { sourcePattern } from './policy.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.apng': 'image/apng', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const NAMED_WITHIN = 15_000; // ms
const EDGE = 4; // px between a name and the edge of the screen
const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

/** Serve `dist` on this machine only, with the headers of every rule in its vercel.json that matches the address. */
export async function serve(dist) {
  const root = resolve(dist);
  const rules = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')).headers.map((r) => ({ pattern: sourcePattern(r.source), headers: r.headers }));
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    const address = pageAddress(pathname);
    if (address !== pathname) { res.writeHead(308, { Location: address }).end(); return; } // as the host does
    let file = join(root, normalize(decodeURIComponent(pathname)));
    if (file.startsWith(root) && existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    const found = file.startsWith(root) && existsSync(file) && statSync(file).isFile();
    if (!found) file = join(root, '404.html');
    res.writeHead(found ? 200 : 404, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', ...Object.fromEntries(rules.filter((r) => r.pattern.test(pathname)).flatMap((r) => r.headers.map((h) => [h.key, h.value]))) });
    res.end(readFileSync(file));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

/** One scan of a page whose avatars all have names. An avatar has none until its package is read, which a slow machine can
 *  still be doing when the network is idle, and a page can add avatars late. So when one is added during a scan, the
 *  result is thrown away and the page is scanned again. */
export async function scan(page, axe, within = NAMED_WITHIN) {
  await page.evaluate(axe);
  await page.evaluate(() => {
    globalThis.avatarsAdded = 0;
    new MutationObserver((changes) => {
      for (const { addedNodes } of changes) for (const n of addedNodes) if (n.nodeType === 1 && (n.localName === 'as-avatar' || n.querySelector('as-avatar'))) globalThis.avatarsAdded++;
    }).observe(document, { childList: true, subtree: true });
  });
  for (const until = Date.now() + within; ;) {
    const { unnamed, added } = await page.evaluate(() => ({ unnamed: document.querySelectorAll('as-avatar:not([aria-label])').length, added: globalThis.avatarsAdded }));
    const late = Date.now() > until;
    if (unnamed && !late) { await page.waitForTimeout(50); continue; }
    const { violations } = await page.evaluate((runOnly) => globalThis.axe.run(document, { runOnly, resultTypes: ['violations'] }), RULES);
    if (late || (await page.evaluate(() => globalThis.avatarsAdded)) === added) return { violations, unnamed };
  }
}

/** Every problem axe-core finds, and how many page runs it took. `known` maps a rule to the pages already known to
 *  break it ('*' for all): those are not reported, and an entry that no longer happens is, so the list only shrinks. */
export async function checkA11y(dist, { known = {}, parallel = 4, launch = {} } = {}) {
  const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  // A browser that is missing or will not start fails the check. Playwright leaves Chrome's sandbox off unless asked.
  const browser = await chromium.launch({ ...launch, chromiumSandbox: true });
  const site = await serve(dist);
  const problems = [];
  const seen = new Set();
  const pages = pagesIn(dist).map(([path]) => path);
  const jobs = [...pages, '/no-such-page/'].flatMap((path) => ['light', 'dark'].map((scheme) => ({ path, scheme })));
  const runs = jobs.length;
  try {
    await Promise.all(Array.from({ length: parallel }, async () => {
      while (jobs.length) {
        const { path, scheme } = jobs.shift();
        // Reduced motion, so a fade half way through is not measured as low contrast.
        const context = await browser.newContext({ colorScheme: scheme, reducedMotion: 'reduce' });
        const page = await context.newPage();
        // A script or style the policy stops would leave a page half working, which axe-core cannot tell.
        const blocked = [];
        page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) blocked.push(m.text()); });
        await page.goto(site.origin + path, { waitUntil: 'networkidle' });
        const { violations, unnamed } = await scan(page, axe);
        if (unnamed) problems.push(`${path} (${scheme}): ${unnamed} avatar(s) still have no name after ${NAMED_WITHIN / 1000} seconds`);
        for (const v of violations) {
          const entry = [path, '*'].find((p) => known[v.id]?.includes(p));
          if (entry) { seen.add(`${v.id} ${entry}`); continue; }
          problems.push(`${path} (${scheme}): ${v.id}: ${v.help} [${v.nodes.slice(0, 3).map((n) => n.target.flat().join(' ')).join(' | ')}${v.nodes.length > 3 ? ` and ${v.nodes.length - 3} more` : ''}]`);
        }
        if (blocked.length) problems.push(`${path} (${scheme}): the policy blocked ${blocked.length} thing(s), first: ${blocked[0].slice(0, 200)}`);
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

/** The names in the home page's crowd that do not fit on a narrow screen (WCAG 1.4.10 asks for no sideways scroll at 320). */
export async function checkNames(dist, { widths = [320, 359], launch = {} } = {}) {
  const browser = await chromium.launch({ ...launch, chromiumSandbox: true });
  const site = await serve(dist);
  const problems = [];
  try {
    await Promise.all(widths.map(async (width) => {
      const page = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: 'reduce' });
      await page.goto(`${site.origin}/`, { waitUntil: 'networkidle' });
      const tiles = await page.locator('#crowd a').all();
      if (!tiles.length) problems.push(`/ (${width} wide): the crowd has no avatars to check`);
      for (const tile of tiles) {
        await tile.hover();
        const { name, shown, room } = await tile.evaluate((a) => {
          const tag = a.querySelector('.tag'), { left, right } = tag.getBoundingClientRect();
          return { name: a.getAttribute('aria-label').split(',')[0], shown: tag.textContent, room: Math.min(left, document.documentElement.clientWidth - right) };
        });
        if (shown !== name) problems.push(`/ (${width} wide): pointing at ${name} shows "${shown}"`);
        if (room < EDGE) problems.push(`/ (${width} wide): the name ${name} is ${room.toFixed(1)} px from the edge of the screen, and needs ${EDGE}`);
      }
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (over > 0) problems.push(`/ (${width} wide): the page scrolls sideways by ${over} px once every name has been shown`);
    }));
  } finally {
    await browser.close();
    site.close();
  }
  return problems.sort();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { A11Y_KNOWN } = await import('./config.mjs');
  const dist = process.argv[2] ? resolve(process.argv[2]) : join(dirname(fileURLToPath(import.meta.url)), 'dist');
  if (!existsSync(dist)) {
    console.error(`a11y: no build at ${dist}; run npm run build:site first`);
    process.exit(1);
  }
  const launch = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
  const [{ problems, runs }, names] = await Promise.all([checkA11y(dist, { known: A11Y_KNOWN, launch }), checkNames(dist, { launch })]);
  problems.push(...names);
  for (const p of problems) console.error(`  ${p}`);
  console.log(problems.length ? `a11y: ${problems.length} new problem(s) in ${runs} runs` : `a11y: no new problems in ${runs} runs`);
  process.exitCode = problems.length ? 1 : 0;
}
