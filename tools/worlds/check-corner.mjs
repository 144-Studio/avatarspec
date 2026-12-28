// The street corner's checks that need a browser. Needs serve.mjs running, the people (pack-people.mjs), and a
// playwright-core with Chromium.
//   node tools/worlds/check-corner.mjs --pw <path to playwright-core> [--url http://127.0.0.1:8144/demo/worlds/corner/]
// Measures the drawn feet and faces, both casts keeping the same time, the line, sound and reduced motion.

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const { chromium } = await import(pathToFileURL(join(arg('pw'), 'index.mjs')).href);
const url = arg('url', 'http://127.0.0.1:8144/demo/worlds/corner/');
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
let failed = 0;
const only = new RegExp(arg('only', '')); // --only words: just the checks whose name has it
const check = async (name, run) => {
  if (!only.test(name)) return;
  try { const note = await run(); console.log(`ok   ${name}${note ? `: ${note}` : ''}`); } catch (e) { failed += 1; console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`); }
};
async function open(options = {}, query = '') {
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 }, ...options });
  page.problems = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) page.problems.push(m.text()); });
  page.on('pageerror', (e) => page.problems.push(e.message));
  await page.goto(`${url}?play&ratio=1&${query}`);
  await page.waitForFunction(() => window.__world?.marks.first, null, { timeout: 60000 });
  return page;
}

/** Makes the nth pipeline that `method` builds one that cannot be built, the way a browser's own fault does. */
const breakPipeline = (page, method, nth) => page.addInitScript(([method, nth]) => {
  const make = GPUDevice.prototype[method];
  let n = 0;
  GPUDevice.prototype[method] = function (d) {
    n += 1;
    return make.call(this, n === nth ? { ...d, label: d.label, layout: d.layout, primitive: d.primitive, vertex: { ...d.vertex, module: d.vertex.module, entryPoint: 'missing' } } : d);
  };
}, [method, nth]);

/** Steps the whole scene and reads the drawn bones: feet, and the face of whoever talks. */
const walkThrough = (page) => page.evaluate(() => {
  const w = window.__world;
  const { THREE } = w;
  w.view.renderer.setAnimationLoop(null);
  w.seek(0);
  const V = () => new THREE.Vector3();
  const held = {};
  const r = { slip: 0, slipWho: '', steps: 0, turned: 0, turnedWho: '', pixels: Infinity, out: 0, jump: 0, jumpWho: '', faces: 0 };
  const was = {};
  const eyes = new Map([...w.bodies].map(([id, b]) => { const found = {}; b.group.traverse((o) => { if (o.name === 'Bip01_LEye') found.l = o; if (o.name === 'Bip01_REye') found.r = o; }); return [id, found]; }));
  for (let i = 0; i < (w.player.show.duration - 0.1) * 60; i += 1) {
    const before = w.view.camera.position.clone();
    w.advance(1 / 60);
    const t = w.player.time;
    w.aim(t);
    const cut = before.distanceTo(w.view.camera.position) > 0.25; // a head may take its new place with the camera
    for (const [id, b] of w.bodies) {
      const eye = b.eyes();
      if (was[id] && !cut) { const v = eye.distanceTo(was[id]) * 60; if (v > r.jump) { r.jump = v; r.jumpWho = `${id} at ${t.toFixed(1)} s`; } }
      was[id] = eye.clone();
      for (const side of ['left', 'right']) {
        const key = id + side;
        if (!b.grounded(side)) { held[key] = null; continue; }
        const p = b.footAt(side);
        if (!held[key]) { held[key] = p.clone(); r.steps += 1; }
        const d = Math.hypot(p.x - held[key].x, p.z - held[key].z);
        if (d > r.slip) { r.slip = d; r.slipWho = `${id} ${side} at ${t.toFixed(1)} s`; }
      }
    }
    if (i % 6) continue;
    for (const u of w.player.show.voice.utterances.values()) {
      if (t * 1000 < u.start || t * 1000 > u.end.at) continue;
      const b = w.bodies.get(u.agent);
      const eye = b.eyes();
      const pair = eyes.get(u.agent);
      const face = pair.l.getWorldPosition(V()).sub(pair.r.getWorldPosition(V())).cross(V().set(0, 1, 0));
      const cam = w.view.camera;
      const to = cam.position.clone().sub(eye);
      const deg = Math.abs((((Math.atan2(face.x, face.z) - Math.atan2(to.x, to.z)) * 180) / Math.PI + 540) % 360 - 180);
      if (deg > r.turned) { r.turned = deg; r.turnedWho = `${u.agent} at ${t.toFixed(1)} s`; }
      r.pixels = Math.min(r.pixels, (0.24 / (2 * Math.tan((cam.fov * Math.PI) / 360) * to.length())) * document.querySelector("#world canvas").clientHeight);
      const n = eye.clone().project(cam);
      if (Math.abs(n.x) > 0.9 || Math.abs(n.y) > 0.9) r.out += 1;
      r.faces += 1;
    }
  }
  return r;
});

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

const inOrder = [
  async () => {
    await check('no shader keeps the others waiting: all are built at the same time', async () => {
      const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
      // One at a time is how a plain drawing builds what it has not seen: a long wait, but only on somebody's first visit, so nothing else here would notice.
      await page.addInitScript(() => {
        const [together, alone] = [new Set(), []];
        window.__built = { together, alone };
        const { createRenderPipeline: now, createRenderPipelineAsync: later } = GPUDevice.prototype;
        GPUDevice.prototype.createRenderPipelineAsync = function (d) { together.add(d.label); return later.call(this, d); };
        GPUDevice.prototype.createRenderPipeline = function (d) { if (!together.has(d.label)) alone.push(d.label); return now.call(this, d); };
      });
      await page.goto(`${url}?play&ratio=1`);
      await page.waitForFunction(() => window.__world?.marks.first, null, { timeout: 60000 });
      const { together, alone } = await page.evaluate(() => ({ together: window.__built.together.size, alone: window.__built.alone.filter((l) => !l.startsWith('mipmap-')) })); // those are three's own, and tiny
      assert.deepEqual(alone, []);
      assert.ok(together > 40, `only ${together}: this measured nothing`);
      await page.close();
      return `${together} kinds`;
    });
  },
  async () => {
    await check('a shader WebGPU cannot build: it starts again in WebGL, and the line still works', async () => {
      const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
      const wrong = [];
      page.on('pageerror', (e) => wrong.push(e.message));
      await breakPipeline(page, 'createRenderPipelineAsync', 9);
      await page.goto(`${url}?play&ratio=1`);
      await page.waitForFunction(() => window.__world?.marks.first, null, { timeout: 60000 });
      assert.deepEqual(await page.evaluate(() => [window.__world.backend, window.__world.quality]), ['WebGL 2', 'low']);
      await page.focus('#line');
      await page.keyboard.press('ArrowLeft');
      assert.equal(await page.evaluate(() => window.__world.view.split), 0.95);
      assert.deepEqual(wrong, []);
      await page.close();
    });
  },
  async () => {
  await check('no live scene: a picture, the whole conversation and a way to try anyway', async () => {
    const notes = [];
    // It cannot start: the drawing code never arrives.
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route('**/three.webgpu.js', (r) => r.abort());
    await page.goto(`${url}?play`);
    await page.waitForSelector('.told p:nth-of-type(12)');
    const read = () => page.evaluate(() => ({ why: document.querySelector('.told [role=status]').textContent, said: [...document.querySelectorAll('.words p')].map((p) => p.textContent), wide: document.documentElement.scrollWidth <= innerWidth, picture: document.querySelector('.instead img')?.naturalWidth || 0, whole: (({ naturalWidth: a, naturalHeight: b, clientWidth: c, clientHeight: d }) => Math.abs(a / b - c / d) < 0.02 && b > a)(document.querySelector('.instead img')), controls: document.querySelectorAll('.controls, canvas').length }));
    const a = await read();
    assert.match(a.why, /cannot start/);
    assert.ok(a.wide && a.picture >= 1000 && a.whole && a.controls === 0, JSON.stringify(a));
    const clear = await page.evaluate(contrast);
    assert.ok(clear >= 7, `the words cannot be read: ${clear.toFixed(1)} to 1`);
    assert.equal(a.said.length, 12);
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
  },
  async () => {
    const page = await open({ viewport: { width: 1280, height: 720 } });
    const r = await walkThrough(page);
    await check('drawn feet do not slide while planted (at most 2 cm), and no head jumps', () => {
      const note = `worst ${(r.slip * 100).toFixed(2)} cm (${r.slipWho || 'nobody'}), ${r.steps} footfalls, fastest head ${r.jump.toFixed(2)} m/s (${r.jumpWho})`;
      assert.ok(r.steps > 12 && r.slip <= 0.02 && r.jump < 2.2, note);
      return note;
    });
    await check('desktop: the drawn face of whoever talks is turned to us and in the picture', () => {
      const note = `at most ${Math.round(r.turned)} degrees away (${r.turnedWho}), head at least ${Math.round(r.pixels)} px high`;
      assert.ok(r.faces > 100 && r.turned <= 45 && r.out === 0 && r.pixels > 60, note);
      return note;
    });
    await check('nothing in the console', () => { assert.deepEqual(page.problems, []); });
    await page.close();
  },
  async () => {
    const page = await open({ viewport: { width: 390, height: 844 } });
    const r = await walkThrough(page);
    await check('phone: the same', () => {
      const note = `at most ${Math.round(r.turned)} degrees away (${r.turnedWho}), head at least ${Math.round(r.pixels)} px high`;
      assert.ok(r.faces > 100 && r.turned <= 45 && r.out === 0 && r.pixels > 48, note);
      return note;
    });
    await page.close();
  },
  async () => {
    const page = await open();
    await check('the line: it rests on whoever talks, crosses inside their sentence and comes back, and both casts keep the same time', async () => {
      const r = await page.evaluate(() => {
        const w = window.__world;
        w.view.renderer.setAnimationLoop(null);
        w.seek(22);
        const at = [];
        let apart = 0;
        let off = 0;
        let after = null;
        let word = null;
        const said = [...w.player.show.voice.utterances.values()].find((u) => /i was shorter/i.test(u.text));
        const half = (said.start + said.words.at(-1).t) / 1000;
        for (let i = 0; i < 12 * 60; i += 1) {
          w.advance(1 / 60);
          w.aim(w.player.time);
          w.choosing();
          at.push(w.line.value);
          if (w.player.time > said.start / 1000 + 0.1 && w.player.time < half - 0.46) off = Math.max(off, Math.abs(w.line.value - (w.bodies.get(said.agent).eyes().project(w.view.camera).x + 1) / 2));
          if (w.player.time > half + 0.32 && word === null) word = w.line.value; // it sets off in the pause and is gone as the last word is said
          if (w.player.time > said.end.at / 1000 && after === null) after = w.line.value;
          if (w.line.value < 1) for (const [id, b] of w.day) apart = Math.max(apart, Math.hypot(b.group.children[0].position.x - w.bodies.get(id).group.position.x, b.group.children[0].position.z - w.bodies.get(id).group.position.z));
        }
        return { first: at[0], least: Math.min(...at), last: at.at(-1), apart, off, after, word };
      });
      assert.deepEqual([r.first, r.least, r.last], [1, 0, 1]);
      assert.ok(r.apart < 0.03, `the casts stand ${(r.apart * 100).toFixed(1)} cm apart`);
      assert.ok(r.off < 0.02, `the line is ${(r.off * 100).toFixed(1)}% of the picture away from who is talking`);
      assert.ok(r.word < 0.02, `the last word is being said and the line is still at ${r.word}`);
      assert.ok(r.after < 0.05, `the sentence is over and the line is still at ${r.after}`);
      return `casts at most ${(r.apart * 100).toFixed(1)} cm apart, line within ${(r.off * 100).toFixed(1)}% of the face it rests on`;
    });
    await page.close();
  },
  async () => {
    const page = await open();
    await check('the keyboard reaches the line and every control, focus shows, and nothing traps it', async () => {
      const seen = [];
      for (let i = 0; i < 5; i += 1) {
        if (i) await page.keyboard.press('Tab');
        else await tabTo(page, () => document.activeElement.id === 'line');
        seen.push(await page.evaluate(() => { const e = document.activeElement; return [e.id || e.tagName, getComputedStyle(e.id === 'line' ? e.firstElementChild : e).outlineStyle]; }));
      }
      assert.deepEqual(seen.slice(0, 4), [['line', 'solid'], ['pause', 'solid'], ['sound', 'solid'], ['captions', 'solid']]);
      assert.ok(!['line', 'pause', 'sound', 'captions'].includes(seen[4][0]));
    });
    await check('the line moves by keys and says where it is, and the scene leaves it alone after that', async () => {
      await page.focus('#line');
      for (let i = 0; i < 10; i += 1) await page.keyboard.press('ArrowLeft');
      const read = () => page.evaluate(() => [window.__world.view.split, document.getElementById('line').getAttribute('aria-valuetext')]);
      assert.deepEqual(await read(), [0.5, '50% day']);
      await page.keyboard.press('End');
      assert.deepEqual(await read(), [0, 'day']);
      await page.keyboard.press('Home');
      assert.deepEqual(await read(), [1, 'night']);
      await page.evaluate(() => window.__world.seek(27));
      await page.waitForTimeout(200);
      assert.equal((await read())[0], 1);
    });
    await check('the line moves by dragging', async () => {
      const b = await page.locator('#line').boundingBox();
      await page.mouse.move(b.x + 20, b.y + 200);
      await page.mouse.down();
      await page.mouse.move(400, b.y + 210, { steps: 6 });
      await page.mouse.up();
      const split = await page.evaluate(() => window.__world.view.split);
      assert.ok(Math.abs(split - 0.42) < 0.03, `it is at ${split}`);
      // From one side to the other in one pull, holding the handle by either edge.
      const area = await page.locator('#line').evaluate((e) => { const r = e.parentElement.getBoundingClientRect(); return [r.left, r.right]; });
      for (const hold of [3, 41]) for (const [to, want] of [[area[1] - 1, 1], [area[0] + 1, 0], [area[1] - 1, 1]]) {
        const h = await page.locator('#line').boundingBox();
        await page.mouse.move(h.x + hold, h.y + 200);
        await page.mouse.down();
        await page.mouse.move(to, h.y + 200, { steps: 6 });
        await page.mouse.up();
        assert.equal(await page.evaluate(() => window.__world.view.split), want);
      }
      await page.waitForTimeout(200);
      assert.deepEqual(page.problems, []);
    });
    await check('no sound before a press, silent within 150 ms after', async () => {
      assert.equal(await page.evaluate(() => window.__world.sound.context), null);
      await page.click('#sound');
      await page.waitForTimeout(900);
      const quiet = await page.evaluate(async () => {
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
    await page.close();
  },
  async () => {
    const page = await open({ reducedMotion: 'reduce' });
    await check('reduced motion: nobody walks, cameras hold, and the line is simply there', async () => {
      const r = await page.evaluate(() => {
        const w = window.__world;
        w.view.renderer.setAnimationLoop(null);
        w.seek(0);
        let moved = 0; let cuts = 0; let faded = 0; let eye = null;
        const at = {};
        const lines = new Set();
        for (let i = 0; i < (w.player.show.duration - 0.2) * 30; i += 1) {
          w.advance(1 / 30);
          w.choosing();
          w.aim(w.player.time);
          lines.add(Math.round(w.line.value * 20) / 20);
          const e = w.view.camera.position.toArray().join();
          if (eye && e !== eye) cuts += 1;
          eye = e;
          for (const [id, b] of w.bodies) {
            const p = b.group.position;
            if (!b.group.visible) { faded += 1; at[id] = null; continue; }
            if (at[id]) moved = Math.max(moved, Math.hypot(p.x - at[id][0], p.z - at[id][1]));
            at[id] = [p.x, p.z];
          }
        }
        return { moved, cuts, faded, lines: [...lines] };
      });
      const note = `largest visible move ${(r.moved * 100).toFixed(1)} cm, ${r.cuts} cuts, line at ${r.lines.join(' and ')}`;
      assert.ok(r.moved < 0.01 && r.cuts <= 13 && r.faded > 0 && r.lines.length === 3, note);
      return note;
    });
    await page.close();
  },
];
try {
  // Two at a time: each page draws eight people and two worlds.
  const rest = [...inOrder];
  await Promise.all([0, 1].map(async () => { while (rest.length) await rest.shift()(); }));
} finally { await browser.close(); }
process.exit(failed ? 1 : 0);
