// Checks the in-browser voice: a typed line is spoken in Chromium with every request answered by this machine.
//   node tools/voice/check-say.mjs --playwright <playwright-core folder> [--shots <dir>]      (after copy-voice.mjs)
import { join, resolve } from 'node:path';
import { options, playwright } from './cli.mjs';
import { serve } from './serve.mjs';

const args = options(['playwright']);
const { chromium } = playwright(args);
const server = await serve(), browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] }), page = await browser.newPage();
const outside = [], errors = [];
page.on('request', (r) => { if (!/^(data|blob):/.test(r.url()) && !r.url().startsWith(server.url)) outside.push(r.url()); });
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
const give = (e) => { console.log('FAIL', e.message.split('\n')[0], '\n' + errors.join('\n')); process.exit(1); };
process.on('uncaughtException', give);
process.on('unhandledRejection', give);
await page.goto(`${server.url}/tools/voice/say/`);
const time = async () => { const t = Date.now(); await page.click('#speak'); await page.waitForFunction(() => document.getElementById('talk').playing || (!document.getElementById('speak').disabled && document.getElementById('status').textContent), null, { timeout: 60000 }); return { ms: Date.now() - t, spoke: await page.evaluate(() => document.getElementById('talk').playing) }; };
const first = await time();
await page.waitForTimeout(700);
if (args.shots) await page.screenshot({ path: join(resolve(args.shots), 'say.png') });
const r = await page.evaluate(async () => { const t = document.getElementById('talk'), seen = new Set(); while (t.playing) { await new Promise(requestAnimationFrame); seen.add([...t.faces.values()][0].shown); } return { said: t.log.textContent, seen: [...seen].filter((x) => !/ blink/.test(x)), ms: t.script.duration }; });
const again = await time();
const ok = first.spoke && again.spoke && r.seen.length >= 4 && /map/.test(r.said) && !outside.length && !errors.length;
console.log(ok ? 'ok  ' : 'FAIL', `said "${r.said}" in ${(r.ms / 1000).toFixed(1)} s with shapes ${r.seen.join(' ')}; ready after ${(first.ms / 1000).toFixed(1)} s the first time, ${(again.ms / 1000).toFixed(1)} s after that${again.spoke ? '' : ', when it did not speak'}; ${outside.length} outside requests`);
if (errors.length) console.log(errors.slice(0, 5).join('\n'));
if (outside.length) console.log(outside.slice(0, 5).join('\n'));
await browser.close();
server.close();
process.exit(ok ? 0 : 1);
