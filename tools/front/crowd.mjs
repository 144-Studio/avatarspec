// Takes the one picture the home page's crowd starts with, site/assets/front/crowd.webp, from the built page itself. Run it
// after a change to CROWD in site/front/front.mjs, or to one of those packages' art. Not part of CI: it needs Playwright's Chromium.
//
//   npm run build:site && node tools/front/crowd.mjs [--playwright <a package.json beside playwright-core>]

import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCatalog } from '../../site/gallery/catalog.mjs';
import { artist, crowdAtRest } from '../../site/front/front.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'), DIST = join(ROOT, 'site', 'dist');
const at = process.argv.indexOf('--playwright');
const { chromium } = createRequire(at < 0 ? join(ROOT, 'package.json') : resolve(process.argv[at + 1]))('playwright-core');
const words = JSON.parse(readFileSync(join(ROOT, 'site/gallery/words.json'), 'utf8'));
const art = crowdAtRest(readCatalog(ROOT, words), artist(ROOT)).map((a) => (a.startsWith('/') ? a : `data:image/svg+xml,${encodeURIComponent(a)}`));

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };
const server = createServer((q, r) => {
  const path = normalize(new URL(q.url, 'http://x').pathname), file = join(DIST, path.endsWith('/') ? `${path}index.html` : path);
  try { const body = readFileSync(file); r.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body); } catch { r.writeHead(404).end(); }
});
await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 480 }, deviceScaleFactor: 2, reducedMotion: 'reduce', javaScriptEnabled: true, bypassCSP: true });
  const page = await context.newPage();
  await page.route('**/*.js', (route) => route.abort()); // the tiles as they are written, with nobody moving
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.addStyleTag({ content: 'body > :not(#sheet) { display: none } #sheet { position: fixed; inset: 0; display: grid; grid-template-columns: repeat(8, 160px); gap: 0; margin: 0 } #sheet .pic { border-radius: 0; background-image: none } #sheet .tag { display: none }' });
  await page.evaluate(async (all) => {
    const crowd = document.getElementById('crowd'), sheet = document.createElement('div');
    sheet.id = 'sheet';
    sheet.className = 'crowd';
    for (const [i, pic] of [...crowd.querySelectorAll('.pic')].entries()) { const img = new Image(); img.src = all[i]; await img.decode(); pic.replaceChildren(img); sheet.append(pic); }
    document.body.append(sheet);
  }, art);
  const shot = (await page.screenshot()).toString('base64');
  const webp = await page.evaluate(async (png) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const c = document.createElement('canvas');
    [c.width, c.height] = [img.width, img.height];
    c.getContext('2d').drawImage(img, 0, 0);
    return c.toDataURL('image/webp', 0.86).split(',')[1];
  }, shot);
  const file = join(ROOT, 'site/assets/front/crowd.webp');
  writeFileSync(file, Buffer.from(webp, 'base64'));
  console.log(`crowd: ${art.length} faces, ${Math.round(readFileSync(file).length / 1024)} KB`);
} finally { await browser.close(); server.close(); }
