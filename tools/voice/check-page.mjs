// Checks the talking-faces page in Chromium: plays, interrupts, saves, replays offline, keyboard, captions, phone size.
//   node tools/voice/check-page.mjs --playwright <playwright-core folder> [--browser <executable>] [--shots <dir>] [--only exchange,wall,phone,live,canvas]
// Exits 1 if any check fails.

import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { Performance } from '../../voice/performance.js';
import { serve } from './serve.mjs';

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const { chromium } = createRequire(import.meta.url)(resolve(args.playwright));
const shots = args.shots && resolve(args.shots);
if (shots) mkdirSync(shots, { recursive: true });
const server = await serve(), url = `${server.url}/demo/voice/`;
const browser = await chromium.launch({ executablePath: args.browser, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail === '' ? '' : `: ${detail}`}`); };
const errors = [];
async function open(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 900 }, ...options }), page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => window.gallery && document.querySelector('as-talk').live);
  return { context, page };
}
const shot = (page, name, options) => shots && page.screenshot({ path: join(shots, `${name}.png`), ...options });

async function exchange() {
  const { page, context } = await open();
  await shot(page, 'exchange-start');
  check('silent until a tap', await page.evaluate(() => !document.querySelector('as-talk').playing && !document.querySelector('as-talk').context));
  // Reach and use the controls with the keyboard alone.
  let focus = '';
  for (let i = 0; i < 12 && focus !== 'Play'; i++) { await page.keyboard.press('Tab'); focus = await page.evaluate(() => document.activeElement?.shadowRoot?.activeElement?.textContent ?? ''); }
  check('Play can be reached with Tab', focus === 'Play');
  check('focus is visible', await page.evaluate(() => { const s = getComputedStyle(document.querySelector('as-talk').shadowRoot.activeElement); return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2; }));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  check('it plays', await page.evaluate(() => document.querySelector('as-talk').playing));
  const caption = await page.evaluate(() => { const c = document.querySelector('as-talk').captions, s = getComputedStyle(c); return { text: c.textContent, hidden: c.hidden, color: s.color, background: s.backgroundColor }; });
  check('captions are on and name the speaker', !caption.hidden && caption.text.startsWith('Nova: '), caption.text);
  check('one agent is marked as talking, in words', await page.evaluate(() => [...document.querySelector('as-talk').shadowRoot.querySelectorAll('small')].map((s) => s.textContent).join('|') === 'talking|listening'));
  await shot(page, 'exchange-talking');
  // Sample the mouth for two seconds, then interrupt.
  const cut = await page.evaluate(async () => {
    const t = document.querySelector('as-talk'), f = t.faces.get('nova'), seen = new Set(), costs = [], held = [];
    let last = null, since = 0, before = performance.now(), stalled = false, stalls = 0;
    const until = performance.now() + 2000;
    while (performance.now() < until) {
      await new Promise(requestAnimationFrame);
      const shape = f.shown.replace(' blink', ''), now = performance.now();
      const skipped = now - before > 30; // the browser itself missed frames: this shape's time on screen says nothing
      if (skipped) { stalled = true; stalls++; }
      before = now;
      if (shape !== last) { if (last && since && !stalled) held.push(now - since); since = last === null ? 0 : now; last = shape; stalled = skipped; } // the first one was already under way
      seen.add(shape); costs.push(t.costMs);
    }
    // interrupt while the mouth is open, the hard case
    while (['closed', 'idle', 'listening'].includes(f.shown.replace(' blink', '')) && t.playing) await new Promise(requestAnimationFrame);
    const shape = f.shown, at = performance.now(), expected = t.live.speech('nova', t.time)?.position, r = t.interrupt();
    let shut = null, transforms = new Set();
    while (performance.now() - at < 700) {
      await new Promise(requestAnimationFrame);
      if (shut === null && ['closed', 'listening', 'idle'].includes(f.shown)) shut = performance.now() - at;
      transforms.add(f.face.element.style.transform);
    }
    return { r, shape, shut, expected, moved: transforms.size, after: f.shown, seen: [...seen], held: held.sort((a, b) => a - b), stalls, cost: costs.sort((a, b) => a - b)[Math.floor(costs.length * 0.95)], note: t.note.textContent };
  });
  check('the mouth uses several shapes', cut.seen.length >= 4, cut.seen.join(' '));
  check('every shape holds for 80 ms or more', cut.held.length > 8 && cut.held[0] >= 79, `shortest of ${cut.held.length} was ${cut.held[0]?.toFixed(0)} ms on screen; ${cut.stalls} stalled frames left out`);
  check('interrupted while the mouth was open', !['closed', 'idle', 'listening'].includes(cut.shape), cut.shape);
  check('the mouth shuts within 150 ms', cut.shut !== null && cut.shut <= 150, `${cut.shut?.toFixed(0)} ms`);
  check('the body reacts', cut.moved > 5 && cut.after === 'listening', `${cut.moved} poses, then ${cut.after}`);
  check('it says how much was heard', Math.abs(cut.r.heard - cut.expected) < 40 && /You heard/.test(cut.note), cut.note);
  check('a frame takes under 2 ms', cut.cost < 2, `95% under ${cut.cost.toFixed(2)} ms`);
  await shot(page, 'exchange-interrupted');
  check('the transcript says it was interrupted', await page.evaluate(() => /Nova: .*\(interrupted\)/.test(document.querySelector('as-talk').log.textContent)));
  // Save, then replay with the network off, and compare what is drawn at the same moments.
  const saved = await page.evaluate(async () => { const t = document.querySelector('as-talk'); return { file: await t.save(), live: t.live.toString() }; });
  const strip = (text) => { const p = Performance.parse(text); return JSON.stringify(p.frames.map((f) => ({ ...f, data: { ...f.data, audio: undefined } }))); };
  check('the saved file has the same frames', strip(saved.file) === strip(saved.live));
  await context.setOffline(true);
  const replay = await page.evaluate(async (text) => {
    const t = document.querySelector('as-talk'), before = t.live, shapes = (p, tracksOf) => { const list = []; for (let ms = 0; ms < p.frames.at(-1).at + 300; ms += 10) for (const id of t.faces.keys()) { const s = p.at(id, ms); list.push(s.utterance && s.talking ? tracksOf.shape('shapes-6', s.utterance, s.position).shape : s.viseme); } return list.join(); };
    const Tracks = t.tracks.constructor, a = shapes(before, new Tracks(before));
    await t.replay();
    const started = t.playing;
    while (t.playing) await new Promise(requestAnimationFrame);
    await new Promise((ok) => setTimeout(ok, 600));
    const b = shapes(t.live, new Tracks(t.live));
    return { same: a === b, started, sound: t.sounds.size, end: t.live.at('nova', t.time).ended?.reason, frames: t.live.frames.length, count: before.frames.length, text: text.length };
  }, saved.file);
  await context.setOffline(false);
  check('it replays with the network off', replay.started && replay.end === 'interrupted');
  check('the replay has identical cues and mouths', replay.same && replay.frames === replay.count, `${replay.frames} frames`);
  await page.keyboard.press('Escape');
  check('Esc stops it', await page.evaluate(() => !document.querySelector('as-talk').playing));
  if (shots) writeFileSync(join(shots, 'session.ndjson'), saved.file);
  await context.close();
}

async function wall() {
  const { page, context } = await open();
  const quiet = await page.evaluate(() => window.gallery.faces.every((f) => f.now === 'idle' && !f.element.style.transform));
  check('a silent avatar is its own idle picture', quiet);
  await page.locator('#wall').scrollIntoViewIfNeeded();
  await shot(page, 'wall-silent', { fullPage: true });
  await page.click('#talk');
  const seen = await page.evaluate(async () => {
    const { faces, costs, time } = window.gallery, seen = faces.map(() => new Set()), gaps = [];
    costs.length = 0;
    let before = performance.now();
    while (time() < 5200) { await new Promise(requestAnimationFrame); const n = performance.now(); gaps.push(n - before); before = n; faces.forEach((f, i) => seen[i].add(f.now.replace(' blink', ''))); }
    const q = (l, p) => [...l].sort((a, b) => a - b)[Math.floor(l.length * p)];
    return { list: faces.map((f, i) => [f.data.style, seen[i].size, f.data.set === 'open-close' ? 2 : 4]), cost: q(costs, 0.95), gap: q(gaps, 0.95), trace: gaps.map((g, i) => [+g.toFixed(1), +(costs[i] ?? 0).toFixed(2)]) };
  });
  const few = seen.list.filter(([, n, least]) => n < least);
  check(`all ${seen.list.length} faces talk`, !few.length, few.map((f) => f.join(' ')).join(', '));
  check('thirty faces draw in under 4 ms', seen.cost < 4, `95% under ${seen.cost.toFixed(2)} ms, frames ${seen.gap.toFixed(1)} ms apart`);
  if (shots) writeFileSync(join(shots, 'wall-frame-times.json'), JSON.stringify(seen.trace));
  await context.close();
  const b = await open();
  await b.page.click('#talk');
  await b.page.waitForFunction(() => window.gallery.faces[0].now.startsWith('wide'));
  await shot(b.page, 'wall-talking', { fullPage: true });
  await b.context.close();
}

async function phone() {
  const { page, context } = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  check('no sideways scroll at phone size', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  check('controls are at least 44 px', await page.evaluate(() => [...document.querySelector('as-talk').shadowRoot.querySelectorAll('button')].every((b) => b.offsetHeight >= 44 && b.offsetWidth >= 44)));
  await page.evaluate(() => document.querySelector('as-talk').play());
  const still = await page.evaluate(async () => {
    const t = document.querySelector('as-talk'), f = t.faces.get('nova'), seen = new Set();
    let moved = 0;
    while (t.time < 2500) { await new Promise(requestAnimationFrame); seen.add(f.shown); if (f.face.element.style.transform || / blink/.test(f.shown)) moved++; }
    const box = (e) => e.getBoundingClientRect(), c = box(t.captions), over = [...t.faces.values()].some((x) => { const b = box(x.face.element); return c.top < b.bottom && c.bottom > b.top; });
    return { seen: seen.size, moved, over };
  });
  check('reduced motion keeps the mouth and stills the body', still.seen >= 3 && still.moved === 0, `${still.seen} shapes`);
  check('captions never cover a face', !still.over);
  await shot(page, 'phone-size');
  await context.close();
}

/** A voice nobody gave timings for, as a live MediaStream track. Then the person cuts in. */
async function live() {
  const { page, context } = await open();
  await page.focus('#talk');
  const r = await page.evaluate(async () => {
    const t = document.querySelector('as-talk'), c = new AudioContext(), f = t.faces.get('nova'), seen = new Set();
    await c.resume();
    const sound = await c.decodeAudioData(await (await fetch('exchange/u1.flac')).arrayBuffer());
    const player = new AudioBufferSourceNode(c, { buffer: sound }), track = new MediaStreamAudioDestinationNode(c);
    player.connect(track);
    await t.listen('nova', track.stream, { text: 'A live voice.' });
    const before = f.shown;
    player.start();
    const until = performance.now() + 2500;
    while (performance.now() < until) { await new Promise(requestAnimationFrame); seen.add(f.shown.replace(' blink', '')); }
    while (['closed', 'idle', 'listening'].includes(f.shown.replace(' blink', ''))) await new Promise(requestAnimationFrame);
    const at = performance.now(), cut = t.interrupt();
    while (!['closed', 'idle', 'listening'].includes(f.shown.replace(' blink', ''))) await new Promise(requestAnimationFrame);
    const shut = performance.now() - at, count = t.live.frames.length;
    await new Promise((ok) => setTimeout(ok, 300));
    return { before, seen: [...seen], shut, heard: cut?.heard, later: t.live.frames.length - count };
  });
  check('a live voice with no timings moves the mouth', r.seen.length >= 4, r.seen.join(' '));
  check('interrupting a live voice shuts the mouth within 150 ms', r.shut <= 150 && r.heard > 1500 && r.later === 0, `${r.shut.toFixed(0)} ms, ${r.heard} ms heard`);
  await context.close();
}

/** The face as a texture: painted only when it changes, readable, accepted by WebGL, and alive while the element is hidden. */
async function canvas() {
  const { page, context } = await open();
  const r = await page.evaluate(async () => {
    const t = document.querySelector('as-talk'), c = t.canvas('nova', { size: 512 }), gl = document.createElement('canvas').getContext('webgl'), looks = new Map(), costs = [];
    let paints = 0, frames = 0;
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    c.addEventListener('paint', () => {
      paints++;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      const d = c.getContext('2d').getImageData(180, 290, 150, 110).data; // where Nova's mouth is
      let h = 0;
      for (let i = 0; i < d.length; i += 4) h = (Math.imul(h, 31) + d[i]) | 0;
      const shape = t.faces.get('nova').shown.replace(' blink', '');
      looks.set(shape, (looks.get(shape) ?? new Set()).add(h));
    });
    t.style.display = 'none';
    await t.play();
    while (t.time < 3500) { await new Promise(requestAnimationFrame); frames++; costs.push(t.costMs); }
    t.interrupt();
    await new Promise((ok) => setTimeout(ok, 400));
    const hashes = [...looks.values()].map((s) => [...s]);
    return { paints, frames, shapes: looks.size, steady: hashes.every((h) => h.length === 1), distinct: new Set(hashes.flat()).size, error: gl.getError(), end: t.faces.get('nova').now, worst: Math.max(...costs), cost: costs.sort((a, b) => a - b)[Math.floor(costs.length * 0.95)] };
  });
  check('a canvas follows the face, even while the element is hidden', r.shapes >= 5 && r.steady && r.distinct >= 5, `${r.shapes} shapes, ${r.distinct} pictures`);
  check('WebGL takes it as a texture, only when it changes', r.error === 0 && r.paints < r.frames / 3, `${r.paints} uploads in ${r.frames} frames`);
  check('drawing with a 512 px canvas stays under 2 ms', r.cost < 2, `95% under ${r.cost.toFixed(2)} ms, worst ${r.worst.toFixed(1)} ms`);
  await context.close();
}

const parts = { exchange, wall, phone, live, canvas };
await Promise.all((args.only ?? Object.keys(parts).join(',')).split(',').map((k) => parts[k]().catch((e) => check('ran to the end', false, e.message))));
check('no page errors', !errors.length, errors.slice(0, 5).join(' | '));
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
