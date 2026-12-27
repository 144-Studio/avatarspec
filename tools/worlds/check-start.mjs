// Checks how both pages begin: a picture and one button, nothing heavy before it is pressed, the size it names, a picture
// that stays until the scene is drawn, and a keyboard that is not lost. Needs a server and a playwright-core.
//   node tools/worlds/check-start.mjs --pw <path to playwright-core> [--url http://127.0.0.1:8144/demo/worlds/] [--engine webkit|firefox]

import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const engines = await import(pathToFileURL(join(arg('pw'), 'index.mjs')).href);
const name = arg('engine', 'chromium');
const root = arg('url', 'http://127.0.0.1:8144/demo/worlds/');
const browser = await engines[name].launch(name === 'chromium' ? { channel: 'chromium', args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } : {});
const LIGHT = 1e6; // bytes a page may load before anybody asks for the scene, the site's own files included
let failed = 0;
try {
  for (const page of ['', 'corner/']) for (const [size, viewport] of [['desktop', { width: 1280, height: 720 }], ['phone', { width: 390, height: 844 }]]) {
    const p = await browser.newPage({ viewport });
    const problems = [];
    const loaded = [];
    p.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
    p.on('pageerror', (e) => problems.push(e.message));
    // What crosses the network: not pictures unpacked from a model, and text as a host compresses it.
    p.on('response', (r) => { if (/^http/.test(r.url())) loaded.push(r.body().then((b) => [r.url(), /\.(js|json|ndjson|css|html|svg)$|\/$/.test(new URL(r.url()).pathname) ? gzipSync(b).length : b.length], () => [r.url(), 0])); });
    const label = `${page || 'courtyard'} ${size}`;
    try {
      await p.goto(root + page, { waitUntil: 'networkidle' });
      const before = await Promise.all(loaded);
      const sum = (list) => list.reduce((n, [, b]) => n + b, 0);
      assert.ok(sum(before) < LIGHT, `${Math.round(sum(before) / 1000)} kB before Play`);
      assert.deepEqual(before.filter(([u]) => /three|\.gz|\.flac|stages\//.test(u)), [], 'part of the scene came before Play');
      const seen = await p.evaluate(() => { const box = (e) => { const r = e.getBoundingClientRect(); return [r.width, r.height, r.bottom]; }; const img = document.querySelector('.poster img'); return { start: box(document.getElementById('start')), picture: [img.naturalWidth, ...box(img)], screen: innerHeight, text: document.getElementById('start').textContent }; });
      assert.ok(seen.picture[0] > 0 && seen.picture[2] > 300, 'no picture');
      assert.ok(seen.start[1] >= 44 && seen.start[2] <= seen.screen, 'the button is not on the first screen');
      await p.focus('#start');
      await p.keyboard.press('Enter');
      await p.waitForFunction(() => /Loading/.test(document.getElementById('loading').textContent), null, { timeout: 2000 });
      assert.ok(await p.isVisible('.poster img'), 'the picture went before the scene came');
      const t = Date.now();
      await p.waitForFunction(() => window.__world?.marks.first, null, { timeout: 60000 });
      const wait = (Date.now() - t) / 1000;
      await p.waitForFunction(() => !document.getElementById('loading').textContent, null, { timeout: 2000 });
      assert.equal(await p.evaluate(() => document.activeElement.id), 'pause', 'the keyboard is lost');
      await p.waitForLoadState('networkidle');
      const heavy = (sum(await Promise.all(loaded)) - sum(before)) / 1e6;
      const said = Number(seen.text.match(/about (\d+) MB/)[1]);
      assert.ok(Math.abs(heavy - said) <= Math.max(0.6, said * 0.08), `it says ${said} MB and loads ${heavy.toFixed(1)} MB`);
      assert.deepEqual(problems, []);
      console.log(`ok   ${label}: ${Math.round(sum(before) / 1000)} kB before Play, ${heavy.toFixed(1)} MB after, drawn in ${wait.toFixed(1)} s`);
    } catch (e) { failed += 1; console.log(`FAIL ${label}: ${e.message.split('\n')[0]}`); }
    await p.close();
  }
} finally { await browser.close(); }
process.exitCode = failed ? 1 : 0;
