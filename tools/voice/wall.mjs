// The Wall's checks, posters and films.
//   node tools/voice/wall.mjs check   --playwright <playwright-core folder> [--only laptop|phone|together|access] [--trace <dir for frame times>]
//   node tools/voice/wall.mjs posters --playwright <...> --out demo/wall
//   node tools/voice/wall.mjs film    --playwright <...> --out <dir>
// Each takes --browser <executable> to use a Chromium other than Playwright's own.
// Run `node tools/3d/copy-vendor.mjs` once first: the 3D character needs its files.
// The phone-size film is a desktop browser window at a phone's size, not a real phone.

import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyVendor } from '../3d/copy-vendor.mjs';
import { chosen, options, playwright } from './cli.mjs';
import { serve } from './serve.mjs';

const job = process.argv[2], jobs = ['check', 'posters', 'film'];
if (!jobs.includes(job)) throw new Error('check, posters or film');
const args = options(job === 'check' ? ['playwright'] : ['playwright', 'out'], process.argv.slice(3));
const parts = chosen(args.only, ['laptop', 'phone', 'together', 'access']);
const { chromium } = playwright(args);
try { verifyVendor(fileURLToPath(new URL('../../', import.meta.url))); } catch (e) { throw new Error(`the 3D character needs its files: run node tools/3d/copy-vendor.mjs first (${e.message})`); }
const BODIES = ['toy', 'line', 'buddy', 'drawn', 'pixels'];
const server = await serve(), browser = await chromium.launch({ ...(args.browser ? { executablePath: args.browser } : { channel: 'chromium' }), args: ['--mute-audio', '--auto-accept-this-tab-capture'] });
const DESK = { viewport: { width: 1280, height: 800 } }, PHONE = { viewport: { width: 390, height: 700 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

async function open(options, ready = true) {
  const context = await browser.newContext(options), page = await context.newPage(), problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/favicon|GPU stall/.test(m.text() + m.location().url) && problems.push(m.text()));
  await page.goto(`${server.url}/demo/wall/`);
  await page.waitForFunction(() => window.wall?.talk); // until the script runs, window.wall is the element with that id
  if (ready) {
    await page.evaluate(() => window.wall.ready);
    await page.waitForFunction((all) => all.every((n) => n in (window.wall.last.moving ?? {})), BODIES, { timeout: 5000 }).catch(async () => {
      const there = await page.evaluate(() => Object.keys(window.wall.last.moving ?? {}));
      throw new Error(`the wall is missing ${BODIES.filter((n) => !there.includes(n)).join(', ')}: ${problems.join(' | ')}`);
    });
  }
  return { context, page, problems };
}

let failed = 0;
const ok = (name, pass, seen = '') => { console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${seen === '' ? '' : `: ${seen}`}`); if (!pass) failed++; };

/** Plays, and notes every frame: when it was drawn, what it cost and which mouths were moving. */
const watch = (page, { cutAfter = null, seconds }) => page.evaluate(async ({ cutAfter, seconds }) => {
  const { wall } = window, frames = [];
  let cut = null;
  wall.act.click();
  while (!wall.talk.playing) await new Promise(requestAnimationFrame);
  const began = performance.now();
  while (performance.now() - began < seconds * 1000) {
    await new Promise(requestAnimationFrame);
    await new Promise((r) => { queueMicrotask(r); });
    const now = performance.now() - began;
    const words = document.querySelector('.line .words'), tile = words.closest('.body').getBoundingClientRect(), box = words.getBoundingClientRect();
    frames.push({ now, ...wall.last, spare: tile.bottom - box.bottom, caption: [...wall.talk.captions.querySelectorAll('span, mark')].map((w) => w.textContent).join(' '), words: words.textContent });
    if (cutAfter !== null && cut === null && now > cutAfter * 1000 && Object.values(wall.last.moving).filter(Boolean).length === 5) { cut = performance.now() - began; wall.act.click(); }
  }
  return { frames, cut };
}, { cutAfter, seconds });

const spread = (frames) => { const g = frames.slice(1).map((f, i) => f.now - frames[i].now).sort((a, b) => a - b), c = frames.map((f) => f.costMs).sort((a, b) => a - b), at = (l, p) => l[Math.floor((l.length - 1) * p)]; return { middle: at(g, 0.5), late: g.filter((x) => x > 25).length, n: g.length, worst: g.at(-1), when: frames.slice(1).filter((f, i) => f.now - frames[i].now > 25).map((f) => Math.round(f.now)), cost: at(c, 0.95) }; };

/** When a body has stopped: the time of the first frame after the last one, before `until`, in which its mouth moved. */
const stopped = (frames, clock, body, until) => {
  const last = frames.filter((f) => f[clock] < until && f.moving[body]).at(-1);
  return last && frames.find((f) => f[clock] > last[clock])?.[clock];
};

async function check(name, options) {
  const { context, page, problems } = await open(options);
  ok(`${name}: silent until a press`, await page.evaluate(() => !window.wall.talk.context));
  ok(`${name}: captions are on`, await page.evaluate(() => !window.wall.talk.captions.hidden));
  ok(`${name}: nothing scrolls sideways`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const fits = await page.evaluate(() => Math.round(innerHeight - window.wall.talk.captions.getBoundingClientRect().bottom));
  ok(`${name}: the wall, buttons and captions fit on one screen`, fits >= 0, `${fits} px spare`);

  const a = await watch(page, { seconds: 22 }), end = await page.evaluate(() => { const u = window.wall.talk.script.utterances.get('w1'); return u.end.at; });
  const speed = spread(a.frames);
  if (args.trace) writeFileSync(join(resolve(args.trace), `frames-${name.replace(' ', '-')}.json`), JSON.stringify(a.frames.map((f) => [+f.now.toFixed(1), +f.costMs.toFixed(2)])));
  ok(`${name}: 60 frames a second`, speed.middle < 17.5 && speed.late / speed.n < 0.01, `middle ${speed.middle.toFixed(1)} ms, ${speed.late} of ${speed.n} late, worst ${speed.worst.toFixed(0)} ms${speed.when.length ? ` (at ${speed.when.join()} ms)` : ''}, drawing 95% under ${speed.cost.toFixed(1)} ms`);
  const spare = Math.min(...a.frames.map((f) => f.spare));
  ok(`${name}: the text body stays inside its tile`, spare >= 0, `${Math.round(spare)} px spare`);
  const pages = [...new Set(a.frames.map((f) => f.caption).filter(Boolean))];
  ok(`${name}: no caption is one or two words alone`, pages.every((p) => p.split(' ').length > 2 || p === 'Wait. Stop!'), pages.join(' / '));
  for (const body of BODIES) {
    const at = stopped(a.frames, 't', body, end + 1200);
    ok(`${name}: recorded cut, ${body} has stopped`, at - end <= 150, at === undefined ? 'it never moved, or never stopped' : `${Math.max(0, Math.round(at - end))} ms`);
  }
  ok(`${name}: no caption gives the cut away`, pages.every((p) => !/we all/.test(p)));
  const freeze = a.frames.filter((f) => f.t > end - 100 && f.t < end + 700), first = freeze.findIndex((f) => f.startled);
  ok(`${name}: at the cut every eye is on you`, first > 0 && freeze.slice(first).every((f) => Object.values(f.gaze).every(([x, y]) => x === 0 && y === 0)));
  const b = await watch(page, { seconds: 5, cutAfter: 3 });
  for (const body of BODIES) {
    const at = stopped(b.frames, 'now', body, b.cut + 350);
    ok(`${name}: visitor's cut, ${body} has stopped`, b.cut !== null && at - b.cut <= 150, at === undefined ? 'it never moved, or never stopped' : `${Math.round(at - b.cut)} ms`);
  }
  const held = b.frames.filter((f) => f.startled && f.now < b.cut + 350).at(-1) ?? {}, was = b.frames.filter((f) => f.now < b.cut).at(-1);
  ok(`${name}: the caption and the text body end on the same broken word`, /—$/.test(held.caption) && held.caption.endsWith(held.words) && held.caption.split(' ')[0] === was.caption.split(' ')[0], `${held.caption} / ${held.words}`);
  const back = b.frames.find((f) => f.now > b.cut + 350 && f.talking);
  ok(`${name}: half a second of silence, then it answers`, back && Math.abs(back.now - b.cut - 500) < 120, back ? `${Math.round(back.now - b.cut)} ms` : 'no answer');
  ok(`${name}: it says so`, /stopped to listen/.test(await page.evaluate(() => window.wall.talk.note.textContent)));
  ok(`${name}: no problems reported by the page`, problems.length === 0, problems.join(' | '));
  await context.close();
}

/** Looking, blinking and pressing, by mouse, key and tap. */
async function together() {
  const { context, page } = await open(DESK), gaze = () => page.evaluate(() => Object.values(window.wall.last.gaze)), state = () => page.evaluate(() => ({ playing: window.wall.talk.playing, says: window.wall.act.innerText.trim(), sounds: window.wall.talk.live.frames.filter((f) => f.type === 'voice.end' && f.data.reason === 'interrupted').length }));
  await page.waitForTimeout(700);
  ok('before anybody comes, they look at the button', (await gaze()).every(([, y]) => y < -0.2));
  for (const [where, x, y, right] of [['right', 1270, 20, (g) => g[0] > 0.2], ['left', 5, 790, (g) => g[0] < -0.2 && g[1] > 0.2]]) {
    await page.mouse.move(x, y);
    await page.waitForTimeout(700);
    ok(`all five look ${where} at the pointer`, (await gaze()).every(right), JSON.stringify((await gaze()).map((g) => g.map((v) => +v.toFixed(1)))));
  }
  const blinks = await page.evaluate(async () => { const seen = new Set(); let n = 0, was = false; for (const from = performance.now(); performance.now() - from < 9000;) { await new Promise(requestAnimationFrame); const { blink } = window.wall.last; if (blink) { seen.add([document.querySelector('.eyes i').textContent, ...[...document.querySelectorAll('.eye')].filter((e) => e.style.visibility === 'visible').map((e) => e.style.transform.includes(', 0.1)'))].join()); if (!was) n++; } was = blink; } return { n, seen: [...seen] }; });
  ok('they blink together', blinks.n > 1 && blinks.seen.length === 1 && blinks.seen[0] === '-‿-,true,true,true,true', `${blinks.n} times in 9 s`);
  await page.evaluate(() => { window.presses = 0; for (const n of ['play', 'interrupt', 'load']) { const f = window.wall.talk[n]; window.wall.talk[n] = function (...a) { if (n !== 'play') window.presses += n === 'interrupt' ? 1 : 0; return f.apply(this, a); }; } });
  await page.focus('#act');
  await page.keyboard.press(' ');
  await page.waitForFunction(() => window.wall.last.talking);
  ok('the button starts it, and becomes Cut in', /^Cut in/.test((await state()).says));
  await page.waitForTimeout(700);
  await page.keyboard.press(' ', { delay: 200 });
  await page.waitForTimeout(1200);
  ok('space cuts in once, with the button focused', (await page.evaluate(() => window.presses)) === 1 && (await state()).playing);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  const alone = () => page.evaluate(() => window.wall.talk.buttons.play.hidden && document.activeElement === window.wall.act);
  ok('after a stop, only the big button starts the sound', await alone());
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.wall.last.talking);
  ok('and it starts the whole conversation again', await page.evaluate(() => window.wall.talk.script.utterances.has('w1')));
  await page.evaluate(() => { window.wall.talk.buttons.play.focus(); });
  await page.keyboard.press(' ');
  await page.waitForTimeout(100);
  ok('after Pause too, and the focus moves to it', (await alone()) && (await state()).says === 'Resume');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.presses = 0; window.wall.act.blur(); });
  await page.locator('.buddy .body').click();
  await page.waitForFunction(() => window.wall.last.talking);
  await page.locator('.pixels .body').click();
  ok('a press anywhere on the wall starts it, and cuts in', (await page.evaluate(() => window.presses)) === 1);
  await context.close();
  const phone = await open(PHONE);
  await phone.page.touchscreen.tap(380, 640);
  await phone.page.waitForTimeout(600);
  ok('on a touch screen they look at the last tap', (await phone.page.evaluate(() => Object.values(window.wall.last.gaze))).every(([, y]) => y > 0.2));
  await phone.context.close();
}

async function access() {
  const { context, page } = await open({ ...DESK, reducedMotion: 'reduce' });
  await page.mouse.move(1270, 20);
  const calm = await page.evaluate(async () => { const seen = new Set(); for (let i = 0; i < 240; i++) { await new Promise(requestAnimationFrame); seen.add(JSON.stringify([window.wall.last.gaze, window.wall.last.blink])); } return seen.size; });
  ok('reduced motion: eyes hold still', calm === 1);
  await page.keyboard.press('Tab');
  ok('Tab goes to the big button first', await page.evaluate(() => document.activeElement.id === 'act'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.wall.last.t > 1500);
  const held = await page.evaluate(async () => { const set = new Set(), mouths = new Set(); for (let i = 0; i < 90; i++) { await new Promise(requestAnimationFrame); for (const f of document.querySelectorAll('.face')) set.add(f.style.transform); mouths.add(JSON.stringify(window.wall.last.moving)); } return [set.size, mouths.size]; });
  ok('reduced motion: heads hold still and mouths carry on', held[0] === 1 && held[1] > 1);
  await page.keyboard.press('Escape');
  ok('Esc stops it', await page.evaluate(() => !window.wall.talk.playing));
  await context.close();
}

async function poster(file, options, aspect) {
  const { context, page } = await open({ ...options, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  await page.evaluate(() => { document.querySelector('.toy .body').style.borderRadius = '0'; window.wall.act.style.visibility = 'hidden'; });
  await page.waitForFunction(() => window.wall.last.t === 0);
  const png = await page.locator('.toy .body').screenshot();
  const webp = await page.evaluate(async (src) => { const i = new Image(); i.src = src; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/webp', 0.86).split(',')[1]; }, `data:image/png;base64,${png.toString('base64')}`);
  writeFileSync(join(resolve(args.out), file), Buffer.from(webp, 'base64'));
  await context.close();
}

/** Eyes on the pointer, the whole recording with its own cut, then a cut by the visitor. The dot stands for the pointer. */
async function film(name, options) {
  const { context, page } = await open(options), touch = !!options.hasTouch;
  await page.keyboard.press('Shift'); // the browser only allows a capture after a key or a tap
  await page.evaluate(async (touch) => {
    const { talk } = window.wall, view = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 60 }, audio: false, preferCurrentTab: true });
    talk.context ??= new AudioContext({ latencyHint: 'interactive' });
    const sound = new MediaStreamAudioDestinationNode(talk.context), film = window.film = { parts: [], recorder: new MediaRecorder(new MediaStream([...view.getVideoTracks(), ...sound.stream.getAudioTracks()]), { videoBitsPerSecond: 9e6 }) };
    let heard = null;
    talk.addEventListener('change', () => { if (talk.playing && talk.out !== heard) { heard = talk.out; heard.connect(sound); } });
    const dot = document.body.appendChild(document.createElement('div'));
    Object.assign(dot.style, { position: 'fixed', zIndex: 9, width: '22px', height: '22px', margin: '-11px', borderRadius: '50%', background: 'rgb(22 24 26 / .55)', boxShadow: '0 0 0 2px #fff', pointerEvents: 'none', visibility: 'hidden' });
    const put = (e) => { dot.style.left = `${e.clientX}px`; dot.style.top = `${e.clientY}px`; dot.style.visibility = 'visible'; if (touch) setTimeout(() => { dot.style.visibility = 'hidden'; }, 500); };
    addEventListener(touch ? 'pointerdown' : 'pointermove', put);
    film.recorder.ondataavailable = (e) => film.parts.push(e.data);
    film.recorder.start();
  }, touch);
  const { width, height } = options.viewport, go = async (x, y) => { if (touch) { await page.touchscreen.tap(x * width, y * height); await page.waitForTimeout(900); } else { await page.mouse.move(x * width, y * height, { steps: 45 }); await page.waitForTimeout(250); } };
  const press = async () => { const b = await page.locator('#act').boundingBox(), at = [(b.x + b.width / 2) / width, (b.y + b.height * 0.8) / height]; if (touch) await page.touchscreen.tap(at[0] * width, at[1] * height); else { await go(...at); await page.mouse.down(); await page.mouse.up(); } };
  const over = () => page.waitForFunction(() => window.wall.talk.finished && window.wall.act.innerText.startsWith('Hear'), null, { timeout: 40000 });
  await page.waitForTimeout(900);
  for (const [x, y] of touch ? [[0.95, 0.05], [0.05, 0.88]] : [[0.95, 0.1], [0.55, 0.95], [0.05, 0.3]]) await go(x, y);
  await press();
  await over();
  await page.waitForTimeout(700);
  await press();
  await page.waitForTimeout(4300);
  await press();
  await over();
  await page.waitForTimeout(700);
  const data = await page.evaluate(async () => {
    const { recorder, parts } = window.film;
    await new Promise((r) => { recorder.onstop = r; recorder.stop(); });
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(s);
  });
  writeFileSync(join(resolve(args.out), `${name}.webm`), Buffer.from(data, 'base64'));
  await context.close();
}

if (job === 'check') { // one at a time, because they measure speed; --only picks some of them
  const all = { laptop: () => check('laptop', DESK), phone: () => check('phone size', PHONE), together, access };
  for (const name of parts) await all[name]();
}
else if (job === 'posters') await Promise.all([poster('poster.webp', DESK), poster('poster-wide.webp', { viewport: PHONE.viewport })]);
else { await film('wall-laptop', DESK); await film('wall-phone-size', PHONE); }
await browser.close();
server.close();
if (failed) { console.log(`${failed} failed`); process.exitCode = 1; }
