// The pictures shown where the live scenes cannot run: one frame of each, 1600 by 900 and upright. Needs serve.mjs running,
// cwebp, and a playwright-core with Chromium. The corner's go into demo/worlds/people/, because they show them: they
// travel with their licence.
//   node tools/worlds/stills.mjs --pw <path to playwright-core> [--only lever|corner]

import { execFileSync } from 'node:child_process';
import { rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : null; };
const { chromium } = await import(pathToFileURL(join(arg('pw'), 'index.mjs')).href);
const out = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'demo', 'worlds');
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  // back: how many times further away the camera stands than in the scene, so that a less narrow picture still has the feet in it
  for (const [name, page, at, file, size = [1600, 900], back = 1] of [['lever', '', 26, 'still.webp'], ['lever', '', 26, 'still-tall.webp', [1000, 1500]], ['corner', 'corner/', 27.46, 'people/still.webp'], ['corner', 'corner/', 27.46, 'people/still-tall.webp', [1000, 1500], 1.14]]) {
    if (arg('only') && arg('only') !== name) continue;
    const p = await browser.newPage({ viewport: { width: size[0], height: size[1] } });
    await p.goto(`http://127.0.0.1:8144/demo/worlds/${page}?ratio=2&quality=high&try`);
    await p.waitForFunction(() => window.__world?.marks.first, null, { timeout: 60000 });
    await p.evaluate(async ([t, far]) => {
      const w = window.__world;
      w.view.renderer.setAnimationLoop(null);
      (w.seek || w.player.seek)(t - 1.5);
      for (let i = 0; i < 90; i += 1) { (w.advance || w.player.advance)(1 / 60); w.things(1 / 60); w.aim(w.player.time); w.choosing(); }
      if (far !== 1) { for (const { camera } of w.view.layers) { camera.translateZ((far - 1) * camera.position.distanceTo(w.bodies.get('nova').eyes())); camera.updateMatrixWorld(); } w.choosing(); }
      w.stage.update(w.player.time);
      for (const e of document.querySelectorAll('.controls, .caption')) e.style.visibility = 'hidden';
      await new Promise((d) => requestAnimationFrame(d));
      w.view.draw();
      await new Promise((d) => requestAnimationFrame(d));
    }, [at, back]);
    await p.waitForTimeout(200);
    const png = join(out, `${file}.png`);
    await p.screenshot({ path: png });
    execFileSync('cwebp', ['-quiet', '-q', '80', png, '-o', join(out, file)], { env: { ...process.env, PATH: `/opt/homebrew/bin:${process.env.PATH}` } });
    rmSync(png);
    console.log(`${file}  ${Math.round(statSync(join(out, file)).size / 1024)} kB`);
    await p.close();
  }
} finally { await browser.close(); }
