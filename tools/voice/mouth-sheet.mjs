// Every avatar's mouths side by side, for judging by eye: green shapes are the style's own drawings, the others are ours.
//   node tools/voice/mouth-sheet.mjs --playwright <playwright-core folder> --out <dir>

import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const { chromium } = createRequire(import.meta.url)(resolve(args.playwright)), out = resolve(args.out), dir = join(dirname(fileURLToPath(import.meta.url)), '../../demo/voice/faces');
mkdirSync(out, { recursive: true });
const faces = readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json').map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
const uri = (svg) => `data:image/svg+xml;base64,${Buffer.from(svg.replaceAll(' data-lid', '')).toString('base64')}`;
const row = (f) => `<h2>${f.name}</h2><div>${[['silent', f.rest, true], ...Object.entries(f.mouths).map(([k, m]) => [k, f.pre + [m].flat().at(-1) + f.post, f.own.includes(k)])]
  .map(([k, svg, own]) => `<figure><img src="${uri(svg)}"><figcaption class="${own ? 'own' : ''}">${k}</figcaption></figure>`).join('')}</div>`;
const css = 'body{margin:12px;font:13px system-ui;display:grid;grid-template-columns:1fr 1fr;gap:4px 24px}h2{margin:6px 0 2px;font-size:14px}div{display:flex;gap:4px}figure{margin:0}img{width:112px;height:112px;background:#f4f1ea;display:block}figcaption{text-align:center}.own{background:#bfe8c4}';
const browser = await chromium.launch(), size = 10;
await Promise.all(Array.from({ length: Math.ceil(faces.length / size) }, async (_, i) => {
  const page = await browser.newPage({ viewport: { width: 1920, height: 400 } });
  await page.setContent(`<style>${css}</style>${faces.slice(i * size, (i + 1) * size).map((f) => `<section>${row(f)}</section>`).join('')}`);
  await page.waitForFunction(() => [...document.images].every((x) => x.complete));
  await page.screenshot({ path: join(out, `mouths-${i + 1}.png`), fullPage: true });
}));
await browser.close();
