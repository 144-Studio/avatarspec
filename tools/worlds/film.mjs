// Films the page at real speed, with its sound, straight from the canvas. For local reviews only.
//   node tools/worlds/film.mjs --pw <playwright-core> --out <file.webm> [--size 1280x720] [--dpr 1.5] [--from 4] [--seconds 10] [--query ""]
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const { chromium } = await import(pathToFileURL(join(arg('pw'), 'index.mjs')).href);
const [width, height] = arg('size', '1280x720').split('x').map(Number);
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(arg('dpr', '1.5')) });
  await page.goto(`http://127.0.0.1:8144/demo/worlds/?play&t=${arg('from', '4')}&${arg('query', '')}`);
  await page.waitForFunction(() => window.__world?.marks.first, null, { timeout: 30000 });
  await page.click('#sound');
  await page.waitForTimeout(400);
  const data = await page.evaluate(async (seconds) => {
    const w = window.__world;
    const tap = w.sound.context.createMediaStreamDestination();
    w.sound.output.connect(tap);
    const stream = new MediaStream([...document.getElementById('view').captureStream(60).getVideoTracks(), ...tap.stream.getAudioTracks()]);
    const film = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9,opus', videoBitsPerSecond: 12e6 });
    const parts = [];
    film.ondataavailable = (e) => parts.push(e.data);
    w.frames.length = 0;
    film.start();
    await new Promise((r) => setTimeout(r, seconds * 1000));
    film.stop();
    await new Promise((r) => { film.onstop = r; });
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return { film: btoa(s), frames: w.frames.length, slow: w.frames.filter((f) => f > 20).length };
  }, Number(arg('seconds', '10')));
  writeFileSync(arg('out'), Buffer.from(data.film, 'base64'));
  console.log(JSON.stringify({ out: arg('out'), frames: data.frames, slow: data.slow }));
} finally { await browser.close(); }
