// Records the talking-faces page for review: stills, 64 px stills, ten seconds with sound at two sizes, frame times.
//   node tools/voice/record.mjs --playwright <playwright-core folder> --out <dir> [--only wall]
// The phone-size recording is a desktop browser window at a phone's size, not a real phone.

import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { serve } from './serve.mjs';

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const { chromium } = createRequire(import.meta.url)(resolve(args.playwright)), out = resolve(args.out);
mkdirSync(out, { recursive: true });
const server = await serve();
const browser = await chromium.launch({ channel: 'chromium', args: ['--mute-audio', '--auto-accept-this-tab-capture'] });

async function film(name, options) {
  const context = await browser.newContext(options), page = await context.newPage();
  await page.goto(`${server.url}/demo/voice/`);
  await page.waitForFunction(() => document.querySelector('as-talk')?.live);
  await page.locator('as-talk').scrollIntoViewIfNeeded();
  await page.focus('#talk');
  await page.keyboard.press('Shift'); // the browser only allows a capture after a key or a tap
  const r = await page.evaluate(async () => {
    const t = document.querySelector('as-talk');
    const view = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 60 }, audio: false, preferCurrentTab: true });
    await t.play();
    const sound = new MediaStreamAudioDestinationNode(t.context);
    t.out.connect(sound);
    const film = new MediaRecorder(new MediaStream([...view.getVideoTracks(), ...sound.stream.getAudioTracks()]), { videoBitsPerSecond: 5e6 }), parts = [];
    film.ondataavailable = (e) => parts.push(e.data);
    film.start();
    const frames = [], began = performance.now();
    let before = began;
    while (performance.now() - began < 10000) {
      await new Promise(requestAnimationFrame);
      const now = performance.now();
      frames.push([+(now - began).toFixed(1), +(now - before).toFixed(1), +t.costMs.toFixed(3), t.faces.get('nova').shown, t.faces.get('pip').shown]);
      before = now;
      if (now - began > 8200 && !t.cut) { t.cut = true; t.interrupt(); } // the last seconds show an interruption
    }
    await new Promise((ok) => { film.onstop = ok; film.stop(); });
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return { film: btoa(s), frames };
  });
  writeFileSync(join(out, `${name}.webm`), Buffer.from(r.film, 'base64'));
  writeFileSync(join(out, `${name}-frames.csv`), 'ms,gap_ms,draw_ms,nova,pip\n' + r.frames.map((f) => f.join()).join('\n') + '\n');
  const gaps = r.frames.slice(1).map((f) => f[1]).sort((a, b) => a - b);
  console.log(`${name}: ${gaps.length} frames, middle ${gaps[gaps.length >> 1]} ms, 95% under ${gaps[Math.floor(gaps.length * 0.95)]} ms, worst ${gaps.at(-1)} ms`);
  await context.close();
}

/** The whole wall talking: one line, over and over. */
async function filmWall() {
  const context = await browser.newContext({ viewport: { width: 1180, height: 1260 } }), page = await context.newPage();
  await page.goto(`${server.url}/demo/voice/`);
  await page.waitForFunction(() => window.gallery);
  await page.evaluate(() => scrollTo(0, document.querySelector('section').offsetTop - 12));
  await page.focus('#talk');
  await page.keyboard.press('Shift');
  const data = await page.evaluate(async () => {
    const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), parts = [];
    const view = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 60 }, audio: false, preferCurrentTab: true });
    document.querySelector('#talk').click();
    while (!window.gallery.sound) await wait(5);
    const sound = new MediaStreamAudioDestinationNode(window.gallery.sound.context);
    window.gallery.sound.connect(sound);
    let last = window.gallery.sound;
    const again = setInterval(() => {
      const now = window.gallery.sound;
      if (!now) document.querySelector('#talk').click();
      else if (now !== last) { last = now; now.connect(sound); }
    }, 5);
    const film = new MediaRecorder(new MediaStream([...view.getVideoTracks(), ...sound.stream.getAudioTracks()]), { videoBitsPerSecond: 12e6 });
    film.ondataavailable = (e) => parts.push(e.data);
    film.start();
    await wait(10500);
    clearInterval(again);
    await new Promise((ok) => { film.onstop = ok; film.stop(); });
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(s);
  });
  writeFileSync(join(out, 'wall-talking.webm'), Buffer.from(data, 'base64'));
  await context.close();
}

async function still(name, small) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: small ? 1 : 2 }), page = await context.newPage();
  await page.goto(`${server.url}/demo/voice/`);
  await page.waitForFunction(() => window.gallery && document.querySelector('as-talk').live);
  await page.evaluate((small) => { const t = document.querySelector('as-talk'); if (small) t.style.setProperty('--as-size', '64px'); }, small);
  // The first moment Nova's mouth is wide open: worked out from the file, so the picture is the same every time.
  await page.evaluate(() => { const t = document.querySelector('as-talk'); for (let ms = 300; ms < 6000; ms += 20) { t.seek(ms); if (t.faces.get('nova').shown === 'wide') break; } });
  await page.locator('as-talk').screenshot({ path: join(out, `${name}.png`) });
  if (small) { await page.check('#small'); await page.click('#talk'); await page.waitForFunction(() => window.gallery.faces[0].now.startsWith('wide')); await page.locator('#wall').screenshot({ path: join(out, 'every-face-64px.png') }); }
  await context.close();
}

if (args.only === 'wall') await filmWall();
else await Promise.all([
  still('still', false), still('still-64px', true),
  film('ten-seconds', { viewport: { width: 1100, height: 900 } }),
  film('phone-size-not-a-phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }),
]);
await browser.close();
server.close();
