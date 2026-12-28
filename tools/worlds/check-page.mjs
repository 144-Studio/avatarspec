// The page checks that need a browser. Needs serve.mjs running and a playwright-core with Chromium.
//   node tools/worlds/check-page.mjs --pw <path to playwright-core> [--url http://127.0.0.1:8144/demo/worlds/]
// Measures the drawn feet (after skinning, not the plan), the keyboard, captions, sound and reduced motion.

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// The site's header comes before the scene, so tabbing may pass its links first. It must still arrive.
const tabTo = async (page, there) => {
  for (let i = 0; i < 60; i += 1) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(there)) return;
  }
  throw new Error('60 presses of Tab never got there');
};
// How well the first line of the conversation stands out from whatever is really painted behind it.
const contrast = () => {
  const p = document.querySelector('.words p');
  const pen = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  const over = (colours) => { pen.clearRect(0, 0, 1, 1); for (const c of colours) { pen.fillStyle = c; pen.fillRect(0, 0, 1, 1); } return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const light = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const behind = ['#fff'];
  const up = [];
  for (let e = p; e; e = e.parentElement) up.unshift(getComputedStyle(e).backgroundColor);
  behind.push(...up);
  const [a, b] = [light(over(behind)), light(over([...behind, getComputedStyle(p).color]))].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
};

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const { chromium } = await import(pathToFileURL(join(arg('pw'), 'index.mjs')).href);
const url = arg('url', 'http://127.0.0.1:8144/demo/worlds/');
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
let failed = 0;
const only = new RegExp(arg('only', '')); // --only words: just the checks whose name has it
const check = async (name, run) => {
  if (!only.test(name)) return;
  try { const note = await run(); console.log(`ok   ${name}${note ? `: ${note}` : ''}`); } catch (e) { failed += 1; console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`); }
};
/** Makes the nth pipeline that `method` builds one that cannot be built, the way a browser's own fault does. */
const breakPipeline = (page, method, nth) => page.addInitScript(([method, nth]) => {
  const make = GPUDevice.prototype[method];
  let n = 0;
  GPUDevice.prototype[method] = function (d) {
    n += 1;
    return make.call(this, n === nth ? { ...d, label: d.label, layout: d.layout, primitive: d.primitive, vertex: { ...d.vertex, module: d.vertex.module, entryPoint: 'missing' } } : d);
  };
}, [method, nth]);
async function open(options = {}, query = '') {
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 }, ...options });
  page.problems = [];
  // Counts what the graphics card is asked to build: the same shading step built many times is a slow first visit.
  await page.addInitScript(() => {
    window.__built = {};
    if (!window.GPUDevice) return;
    for (const name of ['createRenderPipeline', 'createRenderPipelineAsync']) {
      const make = GPUDevice.prototype[name];
      GPUDevice.prototype[name] = function (d) { window.__built[d.label] = (window.__built[d.label] || 0) + 1; return make.call(this, d); };
    }
  });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) page.problems.push(m.text()); });
  page.on('pageerror', (e) => page.problems.push(e.message));
  await page.goto(`${url}?play&ratio=1&${query}`);
  await page.waitForFunction(() => window.__world?.marks.first, null, { timeout: 30000 });
  return page;
}
try {
  for (const show of ['walk', 'lever']) await check(`${show}: drawn feet do not slide while planted (at most 2 cm)`, async () => {
    const page = await open({}, `show=${show}`);
    const r = await page.evaluate(() => {
      const w = window.__world;
      w.view.renderer.setAnimationLoop(null);
      w.player.seek(0);
      let worst = 0; let who = ''; let steps = 0; let low = 0; let high = 0;
      const held = {};
      for (let i = 0; i < (w.player.show.duration - 0.1) * 60; i += 1) {
        w.player.advance(1 / 60);
        for (const [id, b] of w.bodies) {
          b.group.updateMatrixWorld(true);
          for (const side of ['left', 'right']) {
            const key = id + side;
            const f = b.gait.feet[side];
            const out = w.player.show.last('scene.form', id, w.player.time);
            if (b.picture && b.id === 'scout' && w.player.show.header.id === 'lever' && !(out && w.player.time > (out.at + out.data.ms) / 1000)) continue; // still a picture
            if (!f.planted) { held[key] = null; continue; }
            const p = b.footAt(side);
            if (!held[key]) { held[key] = { x: p.x, z: p.z, y: p.y }; steps += 1; }
            const d = Math.hypot(p.x - held[key].x, p.z - held[key].z);
            if (d > worst) { worst = d; who = `${id} ${side} at ${(i / 60).toFixed(1)} s`; }
            low = Math.min(low, p.y - held[key].y); high = Math.max(high, p.y - held[key].y);
          }
        }
      }
      return { worst, who, steps, low, high };
    });
    await page.close();
    const note = `worst ${(r.worst * 100).toFixed(2)} cm (${r.who}), ${r.steps} footfalls, height ${(r.low * 100).toFixed(1)} to ${(r.high * 100).toFixed(1)} cm`;
    assert.ok(r.worst <= 0.02, note);
    return note;
  });
  const page = await open();
  await check('start-up builds each shading step once, and playing builds nothing new', async () => {
    const built = await page.evaluate(() => window.__built);
    const total = Object.values(built).reduce((a, b) => a + b, 0);
    const corners = Object.entries(built).filter(([k]) => k.includes('GTAO')).reduce((a, [, n]) => a + n, 0);
    assert.ok(total > 0, 'WebGPU did not run, so this measured nothing');
    assert.equal(corners, 1, `corner shading was built ${corners} times`);
    assert.ok(total <= 46, `${total} built`);
    // The climb brings out a body nobody has seen yet. Its shading has to be there already, or the picture stops.
    await page.evaluate(() => window.__world.player.seek(20.5));
    await page.waitForTimeout(5000);
    const after = await page.evaluate(() => Object.values(window.__built).reduce((a, b) => a + b, 0));
    assert.equal(after, total, `${after - total} more built during the climb`);
    return `${total} built, none during the climb`;
  });
  await check('nobody freezes the picture when they start to talk', async () => {
    await page.waitForTimeout(4000);
    const worst = await page.evaluate(() => { const w = window.__world; const f = w.frames.slice(20); return Math.max(...f); });
    assert.ok(worst < 60, `one frame took ${worst.toFixed(0)} ms`);
    return `longest frame ${worst.toFixed(0)} ms`;
  });
  await check('nothing in the console', async () => { assert.deepEqual(page.problems, []); });
  await page.close();

  const live = await open();
  await check('the keyboard reaches every control, focus shows, and nothing traps it', async () => {
    const seen = [];
    for (let i = 0; i < 4; i += 1) {
      if (i) await live.keyboard.press('Tab');
      else await tabTo(live, () => document.activeElement.id === 'pause');
      seen.push(await live.evaluate(() => { const e = document.activeElement; return [e.id || e.tagName, getComputedStyle(e).outlineStyle]; }));
    }
    assert.deepEqual(seen.slice(0, 3), [['pause', 'solid'], ['sound', 'solid'], ['captions', 'solid']]);
    assert.ok(!['pause', 'sound', 'captions'].includes(seen[3][0]), `still inside at ${seen[3][0]}`);
  });
  await check('pause stops everything and play goes on', async () => {
    await live.focus('#pause');
    await live.keyboard.press('Enter');
    const a = await live.evaluate(() => window.__world.player.time);
    await live.waitForTimeout(300);
    const b = await live.evaluate(() => window.__world.player.time);
    assert.equal(a, b);
    await live.keyboard.press('Enter');
    await live.waitForTimeout(300);
    assert.ok(await live.evaluate(() => window.__world.player.time) > b);
  });
  await check('no sound before a press, silent within 150 ms after', async () => {
    assert.equal(await live.evaluate(() => window.__world.sound.context), null);
    await live.click('#sound');
    await live.waitForTimeout(700);
    const quiet = await live.evaluate(async () => {
      const { context, output } = window.__world.sound;
      const meter = context.createAnalyser();
      meter.fftSize = 256;
      output.connect(meter);
      const data = new Float32Array(256);
      const loud = () => { meter.getFloatTimeDomainData(data); return Math.max(...data.map(Math.abs)); };
      await new Promise((r) => setTimeout(r, 200));
      const before = loud();
      const t = performance.now();
      document.getElementById('sound').click();
      let after = null;
      while (performance.now() - t < 400) { if (loud() < 1e-4) { after = performance.now() - t; break; } await new Promise((r) => setTimeout(r, 4)); }
      return { before, after };
    });
    assert.ok(quiet.before > 1e-4, 'it never made a sound');
    assert.ok(quiet.after !== null && quiet.after < 150, `silent after ${quiet.after}`);
    return `silent after ${Math.round(quiet.after)} ms`;
  });
  await check('captions are on, and can be turned off', async () => {
    await live.waitForFunction(() => document.getElementById('caption').textContent.length > 10, null, { timeout: 15000 });
    assert.ok(await live.isVisible('#caption'));
    await live.click('#captions');
    assert.ok(!await live.isVisible('#caption'));
  });
  await check('reduced motion applies at once: nobody walks and the camera holds', async () => {
    let note = '';
    for (const show of ['walk', 'lever']) {
    const live = await open({ reducedMotion: 'no-preference' }, `show=${show}`);
    await live.emulateMedia({ reducedMotion: 'reduce' });
    await live.waitForTimeout(150);
    const r = await live.evaluate(() => {
      const w = window.__world;
      w.view.renderer.setAnimationLoop(null);
      w.player.seek(0);
      let moved = 0; let cuts = 0; let faded = 0; let both = 0;
      const at = {};
      let eye = null;
      for (let i = 0; i < (w.player.show.duration - 0.1) * 30; i += 1) {
        w.player.advance(1 / 30);
        if (w.player.time > w.player.show.duration - 0.05) break;
        w.aim(w.player.time);
        const e = w.view.camera.position.toArray().join();
        if (eye && e !== eye) cuts += 1;
        eye = e;
        for (const [id, b] of w.bodies) {
          if (!b.group.visible) { faded += 1; at[id] = null; continue; }
          // What can be seen of them: the body, or while they are a picture, the picture. One may only turn into the other unseen.
          const flat = b.group.children.find((o) => o.name === 'picture' && o.visible);
          const solid = b.vrm.scene.visible;
          if (flat && solid) both += 1;
          const e = (solid ? b.vrm.scene.parent : flat).matrixWorld.elements;
          if (at[id]) moved = Math.max(moved, Math.hypot(e[12] - at[id][0], e[14] - at[id][1]));
          at[id] = [e[12], e[14]];
        }
      }
      return { moved, cuts, faded, both };
    });
    assert.ok(r.moved < 0.01, `somebody moved ${r.moved.toFixed(2)} m in view`);
    assert.ok(r.cuts <= 17, `${r.cuts} camera changes`);
    assert.ok(r.faded > 0, 'nobody faded');
    assert.equal(r.both, 0, 'somebody is a picture and a body at once');
    note += `${show}: largest visible move ${(r.moved * 100).toFixed(1)} cm, ${r.cuts} cuts. `;
    await live.close();
    }
    return note;
  });
  await live.close();

  const row = await open({}, 't=30.1');
  await check('the row of pictures works from the keyboard: arrive, Escape, and somebody new stands up', async () => {
    await row.waitForFunction(() => window.__world.player.ended, null, { timeout: 15000 });
    await row.focus('#gallery button:nth-child(3)');
    await row.keyboard.press('Escape');
    assert.ok(!await row.isVisible('#gallery'), 'Escape does not close it');
    assert.equal(await row.evaluate(() => document.activeElement.id), 'pause', 'the keyboard is lost after Escape');
    await row.evaluate(() => window.__world.player.seek(30.1));
    await row.waitForSelector('#gallery button:nth-child(6)');
    assert.equal(await row.locator('#gallery button').count(), 6);
    for (const b of await row.locator('#gallery button').all()) { const q = await b.boundingBox(); assert.ok(q.width >= 44 && q.height >= 44 && (await b.getAttribute('aria-label')).length > 8); }
    await row.focus('#gallery button:nth-child(3)');
    await row.keyboard.press('Enter');
    await row.waitForFunction(() => window.__world.player.time < 20, null, { timeout: 5000 });
    await row.waitForFunction(() => !document.getElementById('gallery').checkVisibility(), null, { timeout: 5000 });
    assert.equal(await row.evaluate(() => document.activeElement.id), 'pause', 'the keyboard is lost when the row goes');
    await row.waitForFunction(() => window.__world.player.time > 24.6, null, { timeout: 9000 });
    assert.ok(await row.evaluate(() => window.__world.bodies.get('scout').group.visible));
    assert.deepEqual(row.problems, []);
  });
  await row.close();

  for (const [name, viewport] of [['desktop', { width: 1280, height: 720 }], ['phone', { width: 390, height: 844 }], ['small phone', { width: 375, height: 667 }]]) {
    const page = await open({ viewport }, 't=29');
    await check(`${name}: once it plays, the row and a press need nothing from the network, and no words lie on it`, async () => {
      await page.waitForLoadState('networkidle');
      const asked = [];
      await page.route(/^http/, (r) => { asked.push(r.request().url()); return r.abort(); });
      await page.waitForSelector('#gallery:not([hidden])', { timeout: 15000 });
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => { const box = (e) => e.getBoundingClientRect(); const words = document.getElementById('caption'); return { pictures: [...document.querySelectorAll('#gallery img')].map((i) => i.complete && i.naturalWidth > 0), said: words.textContent, gap: Math.min(...[...document.querySelectorAll('#gallery button')].map((b) => box(b).top)) - box(words).bottom }; });
      assert.deepEqual(r.pictures, Array(6).fill(true), 'a tile is empty');
      assert.match(r.said, /next/i);
      assert.ok(r.gap >= 8, `the words are ${r.gap.toFixed(0)} px from the tiles`);
      await page.click('#gallery button:nth-child(4)');
      await page.waitForFunction(() => window.__world.player.time < 25, null, { timeout: 5000 });
      assert.deepEqual(asked, []);
      assert.deepEqual(page.problems, []);
      return `${r.gap.toFixed(0)} px between words and tiles`;
    });
    await page.close();
  }
  await check('a face that does not load gets no tile, and the rest still work', async () => {
    for (const [what, left] of [['cats', 5], ['*', 0]]) {
      const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
      await page.route(`**/faces/${what}.json`, (r) => (what === '*' && /line-face/.test(r.request().url()) ? r.continue() : r.abort()));
      await page.goto(`${url}?play&ratio=1&t=30.1&face=line-face`);
      await page.waitForFunction(() => window.__world?.player.time > 32, null, { timeout: 30000 });
      assert.equal(await page.locator('#gallery button').count(), left);
      assert.equal(await page.isVisible('#gallery'), left > 0);
      assert.equal(await page.evaluate(() => document.getElementById('world').classList.contains('choosing')), left > 0);
      await page.close();
    }
  });

  await check('a face or a voice that is stuck or wrong holds nobody up: no tile for the one, only words for the other', async () => {
    const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
    await page.route('**/faces/cats.json', () => {}); // never answered
    let n = 0;
    await page.route('**/*.flac', (r) => { n += 1; if (n === 1) return r.fulfill({ status: 404, contentType: 'text/html', body: '<p>no such page' }); return n === 2 ? undefined : r.continue(); });
    await page.goto(`${url}?ratio=1&t=30.1`);
    await page.click('#play');
    await page.waitForFunction(() => window.__world?.marks.first, null, { timeout: 20000 });
    await page.waitForSelector('#gallery:not([hidden])', { timeout: 15000 });
    assert.equal(await page.locator('#gallery button').count(), 5);
    await page.evaluate(() => window.__world.player.seek(0));
    await page.waitForFunction(() => window.__world.sound.talking > 0, null, { timeout: 15000 });
    await page.close();
  });
  await check('sound waits while the page is hidden', async () => {
    const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
    await page.addInitScript(() => { let hidden = false; Object.defineProperty(document, 'hidden', { get: () => hidden }); window.__hide = (v) => { hidden = v; document.dispatchEvent(new Event('visibilitychange')); }; });
    await page.goto(`${url}?ratio=1`);
    await page.click('#play');
    await page.evaluate(() => window.__hide(true));
    await page.waitForFunction(() => window.__world?.marks.first, null, { timeout: 20000 });
    await page.waitForTimeout(500);
    assert.deepEqual(await page.evaluate(() => [window.__world.sound.on, document.getElementById('sound').textContent]), [false, 'Mute']);
    await page.evaluate(() => window.__hide(false));
    await page.waitForFunction(() => window.__world.sound.on && window.__world.sound.context.state === 'running', null, { timeout: 5000 });
    await page.close();
  });
  await check('picking again and again keeps no old faces', async () => {
    const page = await open({}, 't=30.1');
    const counts = [];
    for (const n of [2, 5, 2, 5, 2, 5]) { // two faces in turn: one may need more than another, but never more than the last time
      await page.evaluate(() => window.__world.player.seek(30.1));
      await page.waitForSelector('#gallery:not([hidden])', { timeout: 15000 });
      await page.click(`#gallery button:nth-child(${n})`);
      await page.waitForFunction(() => window.__world.player.time < 25, null, { timeout: 5000 });
      await page.waitForTimeout(300);
      counts.push(await page.evaluate(() => window.__world.view.renderer.info.memory.textures));
    }
    assert.ok(counts.slice(2).every((n, i) => n <= counts[i]), `textures after each pick: ${counts}`);
    await page.close();
    return `textures after each pick: ${counts}`;
  });

  for (const [name, viewport] of [['desktop', { width: 1280, height: 720 }], ['phone', { width: 390, height: 844 }]]) {
    const page = await open({ viewport });
    await check(`${name}: words never cover the face of whoever talks`, async () => {
      const r = await page.evaluate(() => {
        const w = window.__world;
        w.view.renderer.setAnimationLoop(null);
        let least = Infinity; let seen = 0; let when = 0;
        for (const u of w.player.show.voice.utterances.values()) for (const part of [0.1, 0.5, 0.9]) {
          const t = (u.start + (u.end.at - u.start) * part) / 1000;
          w.player.seek(t - 0.5);
          for (let i = 0; i < 30; i += 1) w.player.advance(1 / 60);
          w.captions.at(t); w.aim(t);
          const body = w.bodies.get(u.agent);
          const head = ['patch', 'picture'].map((n) => body.group.getObjectByName(n)).find((m) => m?.visible)?.matrix.elements ?? null; // on the head, or still in the frame
          const chin = head ? new w.THREE.Vector3(head[12], head[13] - 0.25, head[14]) : body.eyes().clone().add({ x: 0, y: -0.28, z: 0 });
          const seat = w.view.renderer.domElement.getBoundingClientRect();
          const y = seat.top + (0.5 - chin.project(w.view.camera).y / 2) * seat.height;
          const gap = document.getElementById('caption').getBoundingClientRect().top - y;
          if (gap < least) { least = gap; when = t; }
          seen += 1;
        }
        return { least, seen, when };
      });
      assert.ok(r.seen > 20 && r.least > 0, `${r.least.toFixed(0)} px at ${r.when.toFixed(1)} s`);
      return `at least ${r.least.toFixed(0)} px between chin and words`;
    });
    await page.close();
  }

  await check('no live scene: a picture, the whole conversation and a way to try anyway', async () => {
    const notes = [];
    // It cannot start: the drawing code never arrives.
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route('**/three.webgpu.js', (r) => r.abort());
    await page.goto(`${url}?play`);
    await page.waitForSelector('.told p:nth-of-type(11)');
    const read = () => page.evaluate(() => ({ why: document.querySelector('.told [role=status]').textContent, said: [...document.querySelectorAll('.words p')].map((p) => p.textContent), wide: document.documentElement.scrollWidth <= innerWidth, picture: document.querySelector('.instead img')?.naturalWidth || 0, controls: document.querySelectorAll('.controls, canvas').length }));
    const a = await read();
    assert.match(a.why, /cannot start/);
    assert.ok(a.wide && a.picture >= 1000 && a.controls === 0, JSON.stringify(a));
    const clear = await page.evaluate(contrast);
    assert.ok(clear >= 7, `the words cannot be read: ${clear.toFixed(1)} to 1`);
    assert.equal(a.said.length, 11);
    await page.unroute('**/three.webgpu.js');
    await tabTo(page, () => document.activeElement.textContent === 'Try again');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__world?.marks.first, null, { timeout: 60000 });
    assert.match(page.url(), /[?&]try/);
    await page.close();
    // It starts and crawls, four pictures a second: it gives up by itself, but not on somebody who asked for it.
    for (const asked of [false, true]) {
      const slow = await browser.newPage({ viewport: { width: 640, height: 400 } });
      const wrong = [];
      slow.on('pageerror', (e) => wrong.push(e.message));
      await slow.addInitScript(() => { const real = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (fn) => { setTimeout(() => real(fn), 230); return 0; }; });
      await slow.goto(`${url}?${asked ? 'try' : 'play'}`);
      await slow.waitForFunction(() => window.__world?.marks.first, null, { timeout: 60000 });
      const t = Date.now();
      const left = await slow.waitForSelector('.told .words p', { timeout: asked ? 6000 : 15000 }).then(() => true, () => false);
      assert.equal(left, !asked, asked ? 'it gave up on somebody who asked for the live scene' : 'it never gave up');
      if (left) { assert.match(await slow.textContent('.told [role=status]'), /too slowly/); assert.equal(await slow.textContent('.told button, .told a'), 'Try the live scene'); notes.push(`gives up after ${((Date.now() - t) / 1000).toFixed(1)} s at 4 pictures a second`); }
      await slow.setViewportSize({ width: 700, height: 420 });
      await slow.waitForTimeout(100);
      assert.deepEqual(wrong, []);
      await slow.close();
    }
    return notes.join();
  });

  await check('a shader WebGPU cannot build: it starts again in WebGL, once, with everything working', async () => {
    for (const [method, nth] of [['createRenderPipelineAsync', 3], ['createRenderPipeline', 1]]) { // few are left that are built the second way
      const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
      const wrong = [];
      page.on('pageerror', (e) => wrong.push(e.message));
      await breakPipeline(page, method, nth);
      await page.goto(`${url}?ratio=1&t=30.1`);
      await page.click('#play');
      await page.waitForFunction(() => window.__world?.marks.first, null, { timeout: 60000 });
      assert.equal(await page.evaluate(() => window.__world.backend), 'WebGL 2', method);
      await page.waitForSelector('#gallery:not([hidden])', { timeout: 15000 });
      assert.equal(await page.locator('#gallery button').count(), 6);
      assert.equal(await page.evaluate(() => [document.querySelectorAll('#world canvas').length, window.__world.sound.context.state].join()), '1,running');
      await page.click('#pause');
      const a = await page.evaluate(() => [document.getElementById('pause').textContent, window.__world.player.time]);
      await page.waitForTimeout(200);
      assert.deepEqual([a[0], await page.evaluate(() => window.__world.player.time)], ['Play', a[1]], 'one press of Pause did not pause it');
      assert.deepEqual(wrong, []);
      await page.close();
    }
  });

  const phone = await open({ viewport: { width: 390, height: 760 } });
  await check('phone size: controls are at least 44 px and stay inside', async () => {
    for (const id of ['pause', 'sound', 'captions']) {
      const b = await phone.locator(`#${id}`).boundingBox();
      assert.ok(b.height >= 44 && b.width >= 44 && b.x >= 0 && b.x + b.width <= 390, `${id} ${JSON.stringify(b)}`);
    }
  });
} finally { await browser.close(); }
process.exit(failed ? 1 : 0);
