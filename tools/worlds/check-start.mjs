// Checks how both pages begin: a picture and two buttons, nothing heavy before one is pressed, the size they name, a picture
// that stays until the scene is drawn, a keyboard that is not lost, sound that is heard with the one and not with the other,
// and on a phone the row of tabs open on the current one. Needs a server and a playwright-core.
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
  for (const page of ['', 'corner/']) for (const [size, viewport, press] of [['desktop', { width: 1280, height: 720 }, 'play'], ['phone', { width: 390, height: 844 }, 'play'], ['phone, no sound', { width: 390, height: 844 }, 'quiet']]) {
    const p = await browser.newPage({ viewport });
    // Stands in for a phone's audio session, which these engines do not have here.
    await p.addInitScript(() => { const kinds = ['auto']; window.__kinds = kinds; Object.defineProperty(navigator, 'audioSession', { value: { get type() { return kinds.at(-1); }, set type(v) { kinds.push(v); } } }); });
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
      const seen = await p.evaluate(() => { const box = (e) => { const r = e.getBoundingClientRect(); return [r.width, r.height, r.bottom]; }; const img = document.querySelector('.poster img'); return { start: [...document.querySelectorAll('#start button')].map(box), sideways: document.documentElement.scrollWidth > innerWidth, tab: (() => { const row = document.querySelector('.tabs'); if (!row) return null; const a = row.getBoundingClientRect(); const b = row.querySelector('[aria-current]').getBoundingClientRect(); return b.left >= a.left && b.right <= a.right; })(), scrolled: scrollY, picture: [img.naturalWidth, ...box(img)], screen: innerHeight, text: document.getElementById('start').textContent }; });
      assert.ok(seen.picture[0] > 0 && seen.picture[2] > 300, 'no picture');
      assert.ok(seen.start.length === 2 && seen.start.every(([, h, bottom]) => h >= 44 && bottom <= seen.screen), 'the buttons are not on the first screen');
      assert.ok(seen.start[0][0] > seen.start[1][0] * 0.9 && seen.start[0][1] > seen.start[1][1], 'sound is not the main button');
      assert.ok(seen.tab !== false && seen.scrolled === 0 && !seen.sideways, 'the current tab is out of sight, or the page moved');
      // Everything the page says while it loads: [the sentence, the number beside it, where the words begin].
      await p.evaluate(() => {
        const [status, amount] = ['loading', 'amount'].map((id) => document.getElementById(id));
        window.__said = [];
        new MutationObserver(() => window.__said.push([status.textContent, amount.textContent, status.getBoundingClientRect().left])).observe(status.parentElement, { childList: true, characterData: true, subtree: true });
      });
      await p.focus(`#${press}`);
      await p.keyboard.press('Enter');
      await p.waitForFunction(() => window.__said.length, null, { timeout: 2000 });
      assert.ok(await p.isVisible('.poster img'), 'the picture went before the scene came');
      const t = Date.now();
      await p.waitForFunction(() => window.__world?.marks.first, null, { timeout: 60000 });
      const wait = (Date.now() - t) / 1000;
      await p.waitForFunction(() => !document.getElementById('loading').textContent, null, { timeout: 2000 });
      assert.equal(await p.evaluate(() => document.activeElement.id), 'pause', 'the keyboard is lost');
      const told = await p.evaluate(() => window.__said);
      assert.deepEqual([...new Set(told.map(([sentence]) => sentence))], ['Loading the scene…', 'Getting the scene ready…', ''], 'the wrong words while it loads');
      const counts = told.filter(([, n]) => n).map(([sentence, n]) => { assert.equal(sentence, 'Loading the scene…'); return n.match(/^ (\d+) of (\d+) MB$/).slice(1).map(Number); });
      const edges = told.filter(([, n]) => n).map(([, , left]) => left);
      assert.ok(Math.max(...edges) - Math.min(...edges) < 1, 'the words move while the number climbs');
      const named = Number(seen.text.match(/about (\d+) MB/)[1]);
      assert.ok(counts.length && counts.every(([n, of], i) => of === named && n <= of && n >= (counts[i - 1]?.[0] ?? 0)), `it counts ${JSON.stringify(counts)}`);
      const loud = () => p.evaluate(async () => {
        const { context, output } = window.__world.sound;
        if (!context) return null;
        const meter = context.createAnalyser();
        output.connect(meter);
        const data = new Float32Array(meter.fftSize);
        let most = 0;
        for (const end = performance.now() + 2500; performance.now() < end;) { meter.getFloatTimeDomainData(data); for (const v of data) most = Math.max(most, Math.abs(v)); await new Promise((r) => setTimeout(r, 20)); }
        return most;
      });
      const heard = await loud();
      const [word, kind] = await p.evaluate(() => [document.getElementById('sound').textContent, window.__kinds.at(-1)]);
      if (press === 'play') {
        assert.ok(heard > 0.02, `nothing to hear: ${heard}`);
        assert.deepEqual([word, kind], ['Mute', 'playback']);
        await p.click('#sound');
        await p.waitForFunction(() => window.__kinds.at(-1) === 'auto' && document.getElementById('sound').textContent === 'Unmute', null, { timeout: 2000 });
        await p.click('#sound');
        await p.waitForFunction(() => window.__kinds.at(-1) === 'playback' && window.__world.sound.context.state === 'running', null, { timeout: 4000 });
        await p.click('#pause');
        await p.waitForFunction(() => window.__kinds.at(-1) === 'auto', null, { timeout: 2000 });
      } else assert.deepEqual([heard, word, kind], [null, 'Unmute', 'auto']);
      await p.waitForLoadState('networkidle');
      const heavy = (sum(await Promise.all(loaded)) - sum(before)) / 1e6;
      assert.ok(Math.abs(heavy - named) <= Math.max(0.6, named * 0.08), `it says ${named} MB and loads ${heavy.toFixed(1)} MB`);
      assert.deepEqual(problems, []);
      console.log(`ok   ${label}: ${Math.round(sum(before) / 1000)} kB before Play, ${heavy.toFixed(1)} MB after, drawn in ${wait.toFixed(1)} s, ${press === 'play' ? `heard at ${heard.toFixed(2)}` : 'silent'}`);
    } catch (e) { failed += 1; console.log(`FAIL ${label}: ${e.message.split('\n')[0]}`); }
    await p.close();
  }
  // Files the browser still has: nothing is loading, so it does not say so.
  for (const page of ['', 'corner/']) {
    const p = await browser.newPage();
    await p.addInitScript(() => {
      Object.defineProperty(PerformanceResourceTiming.prototype, 'transferSize', { get: () => 0 });
      window.__said = [];
      addEventListener('DOMContentLoaded', () => { const status = document.getElementById('loading'); new MutationObserver(() => window.__said.push(status.parentElement.textContent)).observe(status.parentElement, { childList: true, subtree: true }); });
    });
    try {
      await p.goto(root + page, { waitUntil: 'networkidle' });
      await p.click('#quiet');
      await p.waitForFunction(() => window.__world?.marks.first && !document.getElementById('loading').textContent, null, { timeout: 60000 });
      assert.deepEqual([...new Set(await p.evaluate(() => window.__said))], ['Getting the scene ready…', '']);
      console.log(`ok   ${page || 'courtyard'} with every file saved: it only says it is getting ready`);
    } catch (e) { failed += 1; console.log(`FAIL ${page || 'courtyard'} with every file saved: ${e.message.split('\n')[0]}`); }
    await p.close();
  }
} finally { await browser.close(); }
process.exitCode = failed ? 1 : 0;
