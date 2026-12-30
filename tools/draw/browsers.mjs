// Tries site/assets/draw/ in Chromium, WebKit (Safari's engine) and Firefox, under the site's own policy. Not part of CI:
// it needs Playwright's browsers.
//
//   node tools/draw/browsers.mjs [--packages <folder>] [--playwright <a package.json beside playwright-core>] [engine …]

import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { samplesFolder } from '../../component/as-avatar.js';
import { CSP } from '../../site/config.mjs';
import { FILE } from './build.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'), args = process.argv.slice(2);
const take = (flag, other) => { const i = args.indexOf(flag); return i < 0 ? other : resolve(args.splice(i, 2)[1]); };
const PACKAGES = take('--packages', join(ROOT, 'packages'));
const pw = createRequire(take('--playwright', join(ROOT, 'package.json')))('playwright-core');
const engines = args.length ? args : ['chromium', 'webkit', 'firefox'];
const ids = readdirSync(PACKAGES).filter((d) => d.endsWith('-states'));
if (!ids.length) throw new Error(`no generative package in ${PACKAGES}`);

const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><title>draw</title><div id="controls"><input id="name" aria-label="Name"><button>Draw</button></div><p id="far">far away</p><script type="module" src="/page.js"></script></html>`;
const SCRIPT = `import * as draw from '/assets/draw/draw.js'; const bears = draw.drawer('bears-states'); draw.warmOn(document.getElementById('controls'), bears); Object.assign(window, { draw, bears });`;
const TYPES = { '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml' };

async function run(engine) {
  const asked = [], refuse = new Set();
  let change = null, step = 'opening';
  const server = createServer((q, r) => {
    const path = new URL(q.url, 'http://x').pathname, send = (code, type, body) => { r.writeHead(code, { 'content-type': type, 'content-security-policy': CSP, 'cache-control': 'no-store' }); r.end(body); };
    asked.push(path);
    if (path === '/') return send(200, 'text/html', PAGE);
    if (path === '/page.js') return send(200, TYPES['.js'], SCRIPT);
    const file = path.startsWith('/packages/') ? join(PACKAGES, path.slice(10)) : join(ROOT, 'site', path);
    if ([...refuse].some((x) => path.endsWith(x)) || path.includes('..') || !existsSync(file)) return send(404, 'text/plain', '');
    send(200, TYPES[extname(file)] ?? 'application/octet-stream', change?.(path) ?? readFileSync(file));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const address = `http://127.0.0.1:${server.address().port}/`, browser = await pw[engine].launch(), results = [], errors = [];
  const check = (name, ok, more = '') => { results.push(ok); console.log(`${engine}: ${ok ? 'ok  ' : 'FAIL'} ${name}${more && ` (${more})`}`); };
  const loaded = () => asked.some((p) => p.endsWith(FILE) || p.endsWith('.definition.json'));
  const until = async (test) => { for (let i = 0; i < 100 && !test(); i++) await new Promise((ok) => setTimeout(ok, 50)); return test(); };
  const open = async (options = {}) => {
    asked.length = 0;
    const page = await (await browser.newContext(options)).newPage();
    page.on('pageerror', (e) => {
      // WebKit also reports the drawing file this test broke on purpose, in the steps that break it.
      if (['altered file', 'without the package’s drawing'].includes(step) && e.message.includes('.definition.json')) return;
      errors.push(`${step}: ${e.message}`);
    });
    page.on('console', (m) => { if (/Content.Security.Policy|refused to/i.test(m.text())) errors.push(`${step}: ${m.text()}`); });
    await page.goto(address);
    await page.waitForFunction(() => window.bears);
    return page;
  };

  try {
    // Nothing downloads until someone reaches the controls.
    for (const [how, reach, options] of [
      ['hovering', (p) => p.hover('#name')],
      ['tabbing in', (p) => p.focus('#name')],
      ['tapping', (p) => p.tap('#name'), { hasTouch: true }],
    ]) {
      step = how;
      const page = await open(options);
      const atOpen = loaded();
      await page.hover('#far');
      await page.waitForTimeout(300);
      const before = loaded();
      await reach(page);
      check(`${how} starts the download, and nothing before it`, !before && await until(loaded), before ? `downloaded early, ${atOpen ? 'on opening' : 'after moving away'}` : '');
      await page.evaluate(() => window.bears.ready()); // let it finish before closing
      await page.context().close();
    }

    step = 'drawing';
    const page = await open();
    const same = await page.evaluate(async (list) => {
      const bad = []; let all = 0;
      for (const [id, base] of list) {
        const d = window.draw.drawer(id), { avatars } = await (await fetch(`${base}index.json`)).json();
        await Promise.all(avatars.flatMap((a) => ['idle', 'thinking', 'speaking', 'needs-you', 'glad'].map(async (s) => {
          all++;
          if (await d.draw(a.name, s, { still: true }) !== await (await fetch(`${base}${a.hash}/${s}.svg`)).text()) bad.push(`${id} ${a.name} ${s}`);
        })));
      }
      return { all, bad };
    }, ids.map((id) => [id, `/packages/${id}/${samplesFolder(JSON.parse(readFileSync(join(PACKAGES, id, 'avatar.json'), 'utf8')))}`]));
    check('draws the packages’ own sample files, byte for byte', !same.bad.length, `${same.all - same.bad.length} of ${same.all}`);

    step = 'showing';
    const shown = await page.evaluate(async (list) => {
      const names = ['Ada', 'Łukasz', '王小明', '👩‍🚀', '<b>x</b>', '"&\'', '\ud800', 'n'.repeat(5000)], bad = []; let all = 0;
      for (const id of list) {
        const d = window.draw.drawer(id);
        for (const n of names) for (const o of [{ still: true }, { still: false }, { still: false, transparent: true }]) { all++; try { await d.picture(n, 'speaking', o); } catch (e) { bad.push(`${id}: ${e.message}`); } }
      }
      return { all, bad };
    }, ids);
    check('any name becomes a picture the browser can show, moving or still', !shown.bad.length, `${shown.all - shown.bad.length} of ${shown.all}${shown.bad.length ? `, ${shown.bad[0]}` : ''}`);

    const moves = await page.evaluate(async () => {
      const svg = (still) => window.bears.draw('Ada', 'speaking', { still });
      return [(await svg(false)).includes('@keyframes'), (await svg(true)).includes('@keyframes')];
    });
    check('a moving picture has movement and a still one has none', moves[0] && !moves[1]);

    step = 'keeping';
    const kept = await page.evaluate(async (list) => {
      const pixels = async (src) => { const i = new Image(200, 200); i.src = src; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 200; const x = c.getContext('2d'); x.drawImage(i, 0, 0, 200, 200); return x.getImageData(0, 0, 200, 200).data; };
      const bad = [];
      for (const id of list) {
        const d = window.draw.drawer(id), url = URL.createObjectURL(await d.file('Quillfeather', 'glad')), a = await pixels(await d.picture('Quillfeather', 'glad', { still: true })), b = await pixels(url);
        if (!a.some(Boolean) || a.some((v, i) => v !== b[i])) bad.push(id);
        URL.revokeObjectURL(url);
      }
      return bad;
    }, ids);
    check('a kept file looks the same as the picture on the page', !kept.length, kept.join(', '));
    await page.context().close();

    step = 'reduced motion';
    const calm = await open({ reducedMotion: 'reduce' });
    check('reduced motion draws stills', !(await calm.evaluate(() => window.bears.draw('Ada', 'speaking'))).includes('@keyframes'));
    await calm.context().close();

    // A file that does not arrive: the call rejects, and the next one works.
    for (const [what, name] of [['the library', FILE], ['the package’s drawing', '.definition.json']]) {
      step = `without ${what}`;
      refuse.add(name);
      const p = await open(), tryIt = () => p.evaluate(() => window.bears.picture('Ada').then(() => 'drawn', () => 'refused'));
      const first = await tryIt();
      refuse.clear();
      const second = await tryIt();
      check(`without ${what} it says so, then works on the next try`, first === 'refused' && second === 'drawn', `${first}, then ${second}`);
      await p.context().close();
    }

    step = 'altered file';
    change = (path) => (path.endsWith('.definition.json') ? `${readFileSync(join(PACKAGES, path.slice(10)), 'utf8')} ` : undefined);
    const altered = await open();
    check('a drawing file that does not match the package’s checksum is refused', await altered.evaluate(() => window.bears.draw('Ada').then(() => false, () => true)));
    await altered.context().close();
    change = null;

    check('the site’s policy blocked nothing, and no page errors', !errors.length, errors[0] ?? '');
  } finally { await browser.close(); server.close(); }
  return results.every(Boolean);
}

const passed = await Promise.all(engines.map((e) => run(e).catch((x) => { console.log(`${e}: FAIL ${x.message}`); return false; })));
process.exit(passed.every(Boolean) ? 0 : 1);
