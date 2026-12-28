// Opens the world in Chromium, takes stills at given times and measures frames. For local reviews only.
//
//   node tools/worlds/shoot.mjs --pw <path to playwright-core> --out <folder> [--url <url>] [--at 2,14,31]
//        [--measure 20] [--size 1440x810] [--dpr 2] [--name block] [--query webgl]

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const { chromium } = await import(pathToFileURL(join(arg('pw'), 'index.mjs')).href);
const out = arg('out', '.temp/shots');
mkdirSync(out, { recursive: true });
const [width, height] = arg('size', '1440x810').split('x').map(Number);
const name = arg('name', 'shot');
const url = `${arg('url', 'http://127.0.0.1:8144/demo/worlds/')}?play&${arg('query', '')}`;

const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(arg('dpr', '2')) });
  const messages = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) messages.push(`${m.type()}: ${m.text().slice(0, 600)}`); });
  page.on('response', (r) => { if (r.status() >= 400) messages.push(`${r.status()} ${r.url()}`); });
  page.on('pageerror', (e) => messages.push(`pageerror: ${e.message}`));
  const mbit = Number(arg('mbit', '0')); // a throttled connection, 20 ms away
  if (mbit) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 20, downloadThroughput: (mbit * 1e6) / 8, uploadThroughput: 1e6 });
  }
  await page.goto(url);
  const ready = await page.waitForFunction(() => window.__world?.marks.first, null, { timeout: 60000 }).then(() => true, () => false);
  const report = { url, size: `${width}x${height}@${arg('dpr', '2')}`, ready };
  if (ready) {
    const seconds = Number(arg('measure', '0'));
    if (seconds) {
      await page.waitForTimeout(500);
      await page.evaluate(() => { window.__world.frames.length = 0; window.__world.cpu.length = 0; });
      await page.waitForTimeout(seconds * 1000);
      const trace = await page.evaluate(() => ({ frames: window.__world.frames.slice(), cpu: window.__world.cpu.slice() }));
      writeFileSync(join(out, `${name}-frames.json`), JSON.stringify({ frames: trace.frames.map((v) => Number(v.toFixed(2))), cpu: trace.cpu.map((v) => Number(v.toFixed(2))) }));
      const pick = (list, q) => [...list].sort((a, b) => a - b)[Math.min(Math.floor(list.length * q), list.length - 1)];
      const mean = trace.frames.reduce((a, b) => a + b, 0) / trace.frames.length;
      Object.assign(report, {
        fps: Number((1000 / mean).toFixed(1)), frameP50: pick(trace.frames, 0.5), frameP95: pick(trace.frames, 0.95), frameP99: pick(trace.frames, 0.99), frameMax: Math.max(...trace.frames),
        hitches: trace.frames.map((v, i) => [i, Math.round(v)]).filter(([, v]) => v > 34), late: trace.frames.filter((v) => v > 20).length, frames: trace.frames.length, cpuP50: pick(trace.cpu, 0.5), cpuP95: pick(trace.cpu, 0.95),
      });
      report.gpu = await page.evaluate(async () => {
        const { THREE, view } = window.__world;
        const timer = new THREE.GPUTimer(view.renderer);
        view.renderer.setAnimationLoop(null);
        const list = [];
        for (let i = 0; i < 40; i += 1) {
          await new Promise((r) => requestAnimationFrame(r));
          timer.begin(); view.draw();
          const r = await timer.end();
          if (r) list.push(r.delta);
        }
        list.sort((a, b) => a - b);
        return list.length ? { ms: Number(list[Math.floor(list.length / 2)].toFixed(2)) } : null;
      });
    }
    Object.assign(report, await page.evaluate(() => {
      const { backend, marks, view } = window.__world;
      const { render } = view.renderer.info;
      const files = performance.getEntriesByType('resource');
      return { backend, marks, scale: view.scale, calls: render.drawCalls, triangles: render.triangles, files: files.length, bytes: files.reduce((a, f) => a + f.decodedBodySize, 0), sent: files.reduce((a, f) => a + f.encodedBodySize, 0) };
    }));
    for (const t of arg('at', '').split(',').filter(Boolean)) {
      await page.evaluate((time) => {
        const w = window.__world;
        w.view.renderer.setAnimationLoop(null);
        w.player.seek(Math.max(time - 1.5, 0));
        for (let i = 0; i < 90; i += 1) w.player.advance(1 / 60);
        w.things?.(0); w.captions?.at(w.player.time); w.aim?.(w.player.time);
        return new Promise((done) => { requestAnimationFrame(() => { w.view.draw(); requestAnimationFrame(done); }); });
      }, Number(t));
      await page.waitForTimeout(150);
      await page.screenshot({ path: join(out, `${name}-${t}.png`) });
    }
  } else { await page.screenshot({ path: join(out, `${name}-failed.png`) }); }
  report.messages = messages.slice(0, 12);
  writeFileSync(join(out, `${name}.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally { await browser.close(); }
