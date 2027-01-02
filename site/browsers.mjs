// Opens one page of each kind in WebKit and Firefox, under the headers the site is served with, and tries three controls.
//   npm run check:browsers                        after the site is built and joined (site/README.md)
//   node site/browsers.mjs [--dist <folder>] [webkit | firefox | chromium …]
// It needs Playwright's own browsers: node node_modules/playwright-core/cli.js install webkit firefox
// Playwright's WebKit is close to Safari and is not Safari. Sound, 3D and layout still need a look in the real one.

import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as playwright from 'playwright-core';
import { serve } from './a11y.mjs';

const WITHIN = 15_000; // ms, for anything a page has to do
const AT_MOST = 60_000; // ms, for one page in all

/** Gives up on `work` after `ms`: a frozen page answers nothing, and Playwright would wait for it for good. */
function atMost(ms, work, why) {
  let timer;
  return Promise.race([work, new Promise((_, no) => { timer = setTimeout(() => no(new Error(why)), ms); })]).finally(() => clearTimeout(timer));
}

// One page of each kind, and every page with scripts of its own. A kind that is new to the site needs a line here.
export const KINDS = [
  { path: '/', kind: 'home' },
  { path: '/spec/', kind: 'document', act: search },
  { path: '/docs/hosts/', kind: 'document with live avatars' },
  { path: '/schema/0.1', kind: 'schema list' },
  { path: '/voice/sources/', kind: 'sources list' },
  { path: '/streams/', kind: 'streams' },
  { path: '/streams/claude-agent-sdk/', kind: 'stream demo' },
  { path: '/gallery/', kind: 'gallery' },
  { path: '/packages/bears-states/', kind: 'package that draws any name', act: name },
  { path: '/packages/blockbuddies/gritty-sphinx/', kind: 'package with one character' },
  { path: '/packages/minimal-l0/', kind: 'package with a set of pictures' },
  { path: '/packages/toon-adventurer/', kind: 'sprite package' },
  { path: '/packages/polybot-l3/', kind: '3D body package' },
  { path: '/packages/understudy/', kind: '3D character package' },
  { path: '/gallery/voice/', kind: 'talking faces', act: talk },
  { path: '/gallery/scene/', kind: 'shared space' },
  { path: '/gallery/worlds/', kind: '3D world' },
  { path: '/gallery/worlds/corner/', kind: '3D street corner' },
  { path: '/gallery/platformer/', kind: 'side-scrolling game' },
  { path: '/no-such-page/', kind: 'not found', status: 404 },
];

/** Search loads its code and its index only when somebody reaches for it. */
async function search(page) {
  await page.locator('[data-search]:visible, [data-search-full]:visible').first().click();
  await page.getByRole('dialog').getByRole('textbox').or(page.getByRole('dialog').getByRole('combobox')).first().fill('precedence');
  await page.getByRole('dialog').getByText(/precedence/i).first().waitFor();
}

/** A typed name is drawn in the browser, by code that loads when somebody reaches for the field. */
async function name(page) {
  await page.getByLabel('Type a name').fill('Wilhelmina');
  await page.getByRole('img', { name: /^Wilhelmina in the / }).and(page.locator('[src^="data:image/svg+xml"]')).waitFor();
}

/** Play starts the voices: the first caption shows only once the sound's own clock is running. */
async function talk(page) {
  await page.locator('#player').getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForFunction(() => {
    const player = document.querySelector('#player');
    return player.playing && player.captions.textContent.trim();
  }).catch(async () => {
    const note = await page.evaluate(() => document.querySelector('#player').note.textContent);
    throw new Error(`Play showed no caption within ${WITHIN / 1000} seconds. The player says: ${note || 'nothing'}`);
  });
}

/** Waits until nothing has been loading for half a second, and returns the files that never came. Playwright can miss the
 *  end of a request, so at the end the page itself says which files it has. */
async function settle(page, open) {
  for (let busy = Date.now(), until = busy + WITHIN; Date.now() < until;) {
    if (open.size) busy = Date.now();
    else if (Date.now() - busy >= 500) return [];
    await page.waitForTimeout(50);
  }
  const have = new Set(await page.evaluate(() => performance.getEntries().filter((e) => e.responseEnd > 0).map((e) => e.name)));
  return [...open].map((r) => r.url()).filter((url) => !have.has(url));
}

/** Everything wrong with one page in one browser. */
async function look(browser, origin, { path, act, status = 200 }) {
  const problems = [];
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  context.setDefaultTimeout(WITHIN);
  // An avatar that cannot be drawn says so in an event, and shows an emoji in its place.
  await context.addInitScript(() => {
    globalThis.avatarErrors = [];
    performance.setResourceTimingBufferSize(5000); // settle() reads this list, which stops at 250 files otherwise
    addEventListener('as-error', (e) => globalThis.avatarErrors.push(e.detail?.code ?? 'unknown'), true);
  });
  const page = await context.newPage(), open = new Set();
  page.on('request', (r) => open.add(r));
  page.on('requestfinished', (r) => open.delete(r));
  page.on('pageerror', (e) => problems.push(`error: ${e.message}`));
  page.on('console', (m) => { if (/Content.Security.Policy|refused to/i.test(m.text())) problems.push(`blocked: ${m.text()}`); });
  page.on('requestfailed', (r) => {
    open.delete(r);
    const why = r.failure()?.errorText ?? '';
    if (!/abort|cancel/i.test(why)) problems.push(`did not load: ${r.url()} ${why}`); // a page may drop a request it no longer needs
  });
  page.on('response', (r) => { if (r.status() >= 400 && r.url() !== origin + path) problems.push(`${r.status()}: ${r.url()}`); });
  try {
    const answer = await page.goto(origin + path, { waitUntil: 'load' });
    if (answer.status() !== status) problems.push(`answered ${answer.status()}, not ${status}`);
    for (const url of await settle(page, open)) problems.push(`still loading after ${WITHIN / 1000} seconds: ${url}`);
    await page.waitForFunction(() => !document.querySelector('as-avatar:not([aria-label])')).catch(async () => {
      const unnamed = await page.locator('as-avatar:not([aria-label])').count();
      problems.push(`${unnamed} avatar(s) still have no name after ${WITHIN / 1000} seconds`);
    });
    await act?.(page);
    for (const code of await page.evaluate(() => globalThis.avatarErrors)) problems.push(`an avatar reported ${code}`);
  } catch (e) {
    problems.push(`stopped: ${e.message.split('\n')[0]}`);
  }
  await context.close();
  return [...new Set(problems)].map((p) => p.replaceAll(origin, '').slice(0, 300));
}

/** Without WebGL a page never asks for its 3D models, so the 3D pages would pass unseen. */
async function draws3d(browser) {
  const page = await browser.newPage();
  const drawn = await page.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2')));
  await page.close();
  return drawn;
}

/** Every page of `kinds` in every engine, a few at a time. */
export async function checkBrowsers(dist, { engines = ['webkit', 'firefox'], kinds = KINDS, parallel = 2 } = {}) {
  const site = await serve(dist), problems = [];
  try {
    await Promise.all(engines.map(async (engine) => {
      const browser = await playwright[engine].launch(), jobs = [...kinds];
      try {
        const drawn = await atMost(WITHIN, draws3d(browser), `no answer about WebGL within ${WITHIN / 1000} seconds`).catch((e) => e.message);
        if (drawn !== true) problems.push(`${engine}: ${drawn || 'no WebGL on this machine, so 3D was not tested. On Linux, run this under xvfb-run'}`);
        await Promise.all(Array.from({ length: parallel }, async () => {
          while (jobs.length) {
            const job = jobs.shift(), started = Date.now(), found = await atMost(AT_MOST, look(browser, site.origin, job), `frozen: no answer within ${AT_MOST / 1000} seconds`).catch((e) => [e.message]);
            console.log(`${found.length ? 'FAIL' : 'ok  '} ${engine} ${job.path} (${job.kind}) ${Date.now() - started} ms`);
            problems.push(...found.map((p) => `${engine} ${job.path}: ${p}`));
          }
        }));
      } finally { await atMost(10_000, browser.close(), 'the browser did not close').catch((e) => console.log(`${engine}: ${e.message}`)); }
    }));
  } finally { site.close(); }
  return { problems: problems.sort(), runs: engines.length * kinds.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), at = args.indexOf('--dist');
  const dist = at < 0 ? join(dirname(fileURLToPath(import.meta.url)), 'dist') : resolve(args.splice(at, 2)[1] ?? '');
  const unknown = args.filter((a) => !['webkit', 'firefox', 'chromium'].includes(a));
  if (unknown.length || !existsSync(join(dist, 'vercel.json'))) {
    console.error(unknown.length ? `browsers: unknown argument ${unknown[0]}` : `browsers: no build at ${dist}; build and join the site first`);
    process.exit(2);
  }
  const { problems, runs } = await checkBrowsers(dist, args.length ? { engines: args } : {});
  for (const p of problems) console.error(`  ${p}`);
  console.log(problems.length ? `browsers: ${problems.length} problem(s) in ${runs} runs` : `browsers: no problems in ${runs} runs`);
  process.exit(problems.length ? 1 : 0); // now, even if a frozen browser is still open
}
