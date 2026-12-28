// Films the live page with its sound, on the stand-in voice: type, cut in, hold to talk, and the money running out.
//   PLAYWRIGHT=/path/to/playwright-core node live/test/film.mjs <folder>
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { dev } from '../dev.mjs';
import { fakeProvider } from '../fake.mjs';

const out = process.argv[2], { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright-core');
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
mkdirSync(out, { recursive: true });
const provider = fakeProvider({ thinkMs: 700 }), open = provider.open.bind(provider);
let tell;
provider.open = (o) => { tell = o.on; return open(o); };
const d = await dev({ provider });
const browser = await chromium.launch({ channel: 'chromium', args: ['--mute-audio', '--auto-accept-this-tab-capture'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 1120 } });
// Chromium's own fake microphone would also replace the picture with a test pattern, so the film brings its own quiet tone.
await page.addInitScript(() => {
  navigator.mediaDevices.getUserMedia = async () => {
    const context = new AudioContext(), tone = new OscillatorNode(context, { frequency: 180 }), quiet = new GainNode(context, { gain: 0.05 }), into = new MediaStreamAudioDestinationNode(context);
    tone.connect(quiet).connect(into);
    tone.start();
    return into.stream;
  };
});
await page.goto(d.url);
await page.waitForFunction(() => window.live);
await page.evaluate(() => window.live.ready);
await page.keyboard.press('Shift'); // the browser only allows a capture after a key or a tap
await page.evaluate(async () => {
  const label = document.createElement('div');
  Object.assign(label.style, { position: 'fixed', inset: '0 0 auto 0', zIndex: 9, padding: '10px 16px', background: '#16181a', color: '#fff', font: '600 17px/1.4 system-ui', textAlign: 'center' });
  document.body.style.paddingTop = '60px';
  document.body.append(label);
  window.say = (text, voice = 'Stand-in voice: it hums. No real voice service yet.') => { label.textContent = `${text}  ·  ${voice}`; };
  const view = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false, preferCurrentTab: true });
  const mix = new AudioContext(), into = new MediaStreamAudioDestinationNode(mix), joined = new Set();
  const join = (context, node) => { if (!node || joined.has(node)) return; joined.add(node); const tap = new MediaStreamAudioDestinationNode(context); node.connect(tap); mix.createMediaStreamSource(tap.stream).connect(into); };
  setInterval(() => { join(window.live.player.it?.context, window.live.player.it?.out); join(window.live.talk.context, window.live.talk.out); }, 30);
  const film = new MediaRecorder(new MediaStream([...view.getVideoTracks(), ...into.stream.getAudioTracks()]), { videoBitsPerSecond: 4e6 }), parts = [];
  film.ondataavailable = (e) => parts.push(e.data);
  film.start();
  window.finish = async () => {
    await new Promise((ok) => { film.onstop = ok; film.stop(); });
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(s);
  };
});
const title = (...a) => page.evaluate((x) => window.say(...x), a);
const heard = (ms) => page.waitForFunction((n) => window.live.last.playing && window.live.last.position > n, ms, { timeout: 15_000 });

await title('1. Type a question');
await wait(1500);
await page.locator('#question').pressSequentially('What are you?', { delay: 70 });
await page.keyboard.press('Enter');
await heard(3600);
await title('2. Cut in: all five stop');
await page.click('#go');
await wait(2200);
await title('3. Turn on the microphone, then hold to talk');
await page.click('#mic');
await page.waitForFunction(() => !document.getElementById('hold').hidden);
await wait(1000);
const box = await page.locator('#hold').boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down();
await wait(1800);
await page.mouse.up();
await heard(3400);
await title('4. Hold again: it stops and listens');
await page.mouse.down();
await wait(1800);
await page.mouse.up();
await heard(2600);
await title('5. The day’s money runs out, mid-answer');
tell({ type: 'broke', code: 'money' });
await wait(5000);
await title('6. The recording still plays', 'This voice is Kokoro, recorded earlier.');
await page.evaluate(() => window.live.talk.play());
await wait(8000);
writeFileSync(join(out, 'live-agents-stand-in.webm'), Buffer.from(await page.evaluate(() => window.finish()), 'base64'));
await browser.close();
await d.close();
