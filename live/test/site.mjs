// The live page as the site publishes it, under the site's own headers, against the stand-in voice.
// Build the site with LIVE_PAGE.on set to true and join it first. Needs openssl, and Playwright, whose folder can be given:
//   PLAYWRIGHT=/path/to/playwright-core node live/test/site.mjs [folder for pictures]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { connect } from 'node:net';
import { join } from 'node:path';
import { createServer } from 'node:tls';
import { serve } from '../../site/a11y.mjs';
import { LIVE_PAGE } from '../../site/config.mjs';
import { fakeProvider } from '../fake.mjs';
import { MemoryLedger } from '../ledger.mjs';
import { LIMITS } from '../limits.mjs';
import { HELP } from '../openrouter.mjs';
import { liveServer } from '../server.mjs';

const ROOT = join(import.meta.dirname, '../..'), HOST = new URL(LIVE_PAGE.connect[0]).host, [pictures] = process.argv.slice(2);
const need = createRequire(import.meta.url), playwright = need(process.env.PLAYWRIGHT ?? 'playwright-core'), axe = readFileSync(need.resolve('axe-core/axe.min.js'), 'utf8');
if (pictures) mkdirSync(pictures, { recursive: true });

// The service, behind a certificate made for this run, so that the page can use its real address.
const site = await serve(join(ROOT, 'site/dist')), limits = { ...LIMITS, perVisitor: { voice: 1000, text: 1000 }, portions: 1, statusMs: { open: 0, closed: 0, unavailable: 0 } }, ledger = new MemoryLedger(limits);
const live = liveServer({ limits, ledger, provider: fakeProvider(), origins: [site.origin], secret: 'only for this computer, never deployed', address: (req) => req.socket.remoteAddress });
await new Promise((ok) => { live.listen(0, '127.0.0.1', ok); });
mkdirSync(join(ROOT, '.temp'), { recursive: true });
const dir = mkdtempSync(join(ROOT, '.temp/cert-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', `/CN=${HOST}`, '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' });
const tls = createServer({ key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) }, (from) => {
  const to = connect(live.address().port, '127.0.0.1');
  for (const s of [from, to]) s.on('error', () => { from.destroy(); to.destroy(); });
  from.pipe(to).pipe(from);
});
await new Promise((ok) => { tls.listen(0, '127.0.0.1', ok); });
rmSync(dir, { recursive: true, force: true });

// Every other name goes nowhere, so nothing here can leave this computer.
const browser = await playwright.chromium.launch({ args: [`--host-resolver-rules=MAP ${HOST}:443 127.0.0.1:${tls.address().port},MAP * ~NOTFOUND,EXCLUDE 127.0.0.1`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=user-gesture-required'] });

async function open(path, { width = 1280, height = 720, scheme = 'light' } = {}, first) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, ignoreHTTPSErrors: true }), page = await context.newPage(), problems = [];
  page.on('console', (m) => { if (m.type() === 'error' || /content security|permissions policy/i.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  if (first) await first(page);
  await page.goto(site.origin + path);
  const until = (f, what) => page.waitForFunction(f, null, { timeout: 10_000, polling: 20 }).catch(async () => { throw new Error(`never: ${what}; status "${await page.textContent('#status').catch(() => '')}"; ${problems.join(' | ')}`); });
  if (path === LIVE_PAGE.path) { await until(() => window.live, 'the page'); await page.evaluate(() => window.live.ready); }
  return { page, problems, until, close: () => context.close(), picture: (name, fullPage = true) => pictures && page.screenshot({ path: join(pictures, `${name}.png`), fullPage }) };
}
/** What stops a page connecting: the directive of its policy, or null when it got as far as the network. */
const stopped = (page, url) => page.evaluate(async (to) => {
  let by = null;
  const heard = (e) => { by = e.effectiveDirective; };
  document.addEventListener('securitypolicyviolation', heard);
  try { if (to.startsWith('ws')) await new Promise((ok) => { const ws = new WebSocket(to); ws.onopen = ws.onerror = ws.onclose = ok; }); else await fetch(to, { mode: 'no-cors' }); } catch { /* only the reason counts */ }
  await new Promise((ok) => { setTimeout(ok, 100); });
  document.removeEventListener('securitypolicyviolation', heard);
  return by;
}, url);
const speaking = () => window.live.last.playing && window.live.last.position > 600;

/** What the visitor needs is on the first screen (the question, or the recording's button while the question is off), and the words that matter can be read (axe-core leaves out what it can't be sure of). */
async function readable({ page }, first = '#question') {
  const { bottom, height } = await page.evaluate((id) => ({ bottom: Math.round(document.querySelector(id).getBoundingClientRect().bottom + scrollY), height: innerHeight }), first);
  assert.ok(bottom <= height, `${first} ends at ${bottom}, below a screen of ${height}`);
  const contrast = await page.evaluate(() => {
    const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const light = (color, under = '#fff') => { for (const c of [under, color]) { paint.fillStyle = c; paint.fillRect(0, 0, 1, 1); } const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].map((x) => { const v = x / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const ground = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/, 0\)$|^transparent$/.test(c)) return c; } return '#fff'; };
    return ['.ai', '.caption', '.state', '#go', '#play', '.safety', '#privacy', '#rules', '.chips button', 'figcaption button[aria-pressed="true"]', 'figcaption button[aria-pressed="false"]'].map((s) => { const el = document.querySelector(s), g = ground(el), [a, b] = [light(getComputedStyle(el).color, g), light(g)]; return [s, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)]; });
  });
  for (const [what, ratio] of contrast) assert.ok(ratio >= 4.5, `${what} can't be read: ${ratio.toFixed(1)} to 1`);
}

const checks = {
  'it answers a typed question and stops when cut in on, with nothing blocked': async () => {
    const v = await open(LIVE_PAGE.path);
    await readable(v);
    assert.equal(await v.page.locator('.ai').textContent(), 'AI character');
    await v.picture('desk-idle');
    await v.page.fill('#question', 'Who are you?');
    await v.page.press('#question', 'Enter');
    await v.until(speaking, 'an answer');
    await v.picture('desk-speaking');
    await v.page.click('#go');
    await v.until(() => window.live.last.shutMs !== undefined, 'shut mouths');
    assert.ok(await v.page.evaluate(() => window.live.last.shutMs) <= 150);
    assert.deepEqual(v.problems, []);
    await v.close();
  },
  'on a phone it fits, answers, and has nothing blocked': async () => {
    const v = await open(LIVE_PAGE.path, { width: 390, height: 844 });
    assert.ok(await v.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing sticks out sideways');
    await readable(v);
    await v.picture('phone-idle');
    await v.page.fill('#question', 'Hello?');
    await v.page.press('#question', 'Enter');
    await v.until(speaking, 'an answer');
    await v.picture('phone-speaking');
    assert.deepEqual(v.problems, []);
    await v.close();
  },
  'on a short phone, most of the question box is on the first screen': async () => {
    const v = await open(LIVE_PAGE.path, { width: 390, height: 664 });
    const { top, height } = await v.page.evaluate(() => { const r = document.getElementById('question').getBoundingClientRect(); return { top: r.top, height: r.height }; });
    assert.ok(top + height / 2 < 664, `it runs from ${top} to ${top + height}`);
    assert.ok(await v.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing sticks out sideways');
    await v.picture('phone-short-idle', false);
    await v.close();
  },
  'it may reach the live service and nowhere else, and never a microphone': async () => {
    const v = await open(LIVE_PAGE.path);
    assert.ok(!await v.page.locator('#mic').isVisible(), 'typed only: no microphone button');
    for (const url of [`https://${HOST}/status`, `wss://${HOST}/talk`]) assert.equal(await stopped(v.page, url), null, url);
    for (const url of ['https://avatarspec.example/', 'wss://avatarspec.example/', `http://${HOST}/status`, `https://x.${HOST}/`]) assert.equal(await stopped(v.page, url), 'connect-src', url);
    assert.equal(await v.page.evaluate(() => navigator.mediaDevices?.getUserMedia({ audio: true }).then(() => 'opened', (e) => e.name)) ?? 'NotAllowedError', 'NotAllowedError');
    await v.close();
  },
  'no other page may reach the service': async () => {
    for (const path of ['/', '/gallery/', '/gallery/voice/', '/spec/', '/gallery/live/nowhere/']) {
      const v = await open(path);
      for (const url of LIVE_PAGE.connect) assert.equal(await stopped(v.page, `${url}/status`), 'connect-src', `${path} to ${url}`);
      await v.close();
    }
  },
  'axe-core finds nothing, light and dark': async () => {
    for (const scheme of ['light', 'dark']) {
      const v = await open(LIVE_PAGE.path, { scheme });
      await readable(v);
      if (scheme === 'dark') await v.picture('desk-dark');
      await v.page.evaluate(axe);
      const { violations } = await v.page.evaluate(() => globalThis.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'], resultTypes: ['violations'] }));
      assert.deepEqual(violations.map((x) => `${scheme}: ${x.id}: ${x.nodes.map((n) => n.target.join(' ')).join(' | ')}`), []);
      await v.close();
    }
  },
  'where to get help is on the screen of a phone, a short one too, beside the answer': async () => {
    for (const height of [844, 664]) {
      const v = await open(LIVE_PAGE.path, { width: 390, height }, (page) => page.routeWebSocket(/\/talk/, (ws) => {
        const to = ws.connectToServer();
        ws.onMessage((m) => { to.send(m); if (String(m).includes('It is peaceful up here')) ws.send(JSON.stringify({ type: 'help', text: HELP })); });
      }));
      await v.page.fill('#question', 'It is peaceful up here');
      await v.page.press('#question', 'Enter');
      await v.until(speaking, 'an answer');
      const { text, top, bottom } = await v.page.evaluate(() => { const el = document.getElementById('status'), r = el.getBoundingClientRect(); return { text: el.textContent, top: r.top, bottom: r.bottom }; });
      assert.equal(text, HELP);
      assert.equal(await v.page.textContent('#state'), 'speaking', 'never a mood beside it');
      assert.ok(top >= 0 && bottom <= height, `it runs from ${top} to ${bottom} on a screen of ${height}`);
      await v.picture(`phone-help-${height}`, false);
      await v.close();
    }
  },
  'resting for today, light and dark: it says so, and the recording is one press away': async () => {
    await ledger.shut(3_600_000, 'resting');
    for (const [name, size] of [['phone-resting', { width: 390, height: 844 }], ['desk-resting-dark', { scheme: 'dark' }]]) {
      const v = await open(LIVE_PAGE.path, size);
      await v.until(() => /resting for today/.test(document.getElementById('status').textContent), 'the reason');
      await readable(v, '#play');
      assert.deepEqual([await v.page.isDisabled('#question'), await v.page.isDisabled('#go'), await v.page.isVisible('#chips')], [true, true, false]);
      await v.picture(name);
      await v.page.click('#play');
      await v.until(() => window.live.talk.playing && window.live.last.talking, 'the recording');
      assert.deepEqual(v.problems, []);
      await v.close();
    }
  },
  'the service is gone: it says so, and the recording plays': async () => { // last: it takes the service away
    tls.close();
    await live.stop();
    const v = await open(LIVE_PAGE.path);
    await v.page.fill('#question', 'Hello?');
    await v.page.press('#question', 'Enter');
    await v.until(() => window.live.last.state === 'offline' && document.getElementById('status').textContent, 'offline, and the reason');
    assert.match(await v.page.textContent('#status'), /closed right now/);
    assert.ok(!await v.page.isVisible('#caption'), 'no empty caption');
    await v.picture('desk-gone');
    await v.page.click('#play');
    await v.until(() => window.live.talk.playing && window.live.last.talking, 'the recording');
    await v.close();
  },
};

let failed = LIVE_PAGE.on ? 0 : 1;
if (failed) console.log('✖ LIVE_PAGE.on is false: there is no page to check');
else for (const [name, run] of Object.entries(checks)) try { await run(); console.log(`✔ ${name}`); } catch (e) { failed++; console.log(`✖ ${name}\n  ${e.message}`); }
await browser.close();
site.close();
process.exit(failed ? 1 : 0);
