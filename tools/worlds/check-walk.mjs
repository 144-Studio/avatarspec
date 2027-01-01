// "Walk around" in a real browser: both worlds, at a desk, on a tablet, on two phones and with reduced motion.
// Needs a server and a playwright-core.
//   node tools/worlds/check-walk.mjs --pw <path to playwright-core> [--url http://127.0.0.1:8144/demo/worlds/]
//     [--engine webkit|firefox] [--page court|corner] [--only desktop|tablet|phone|small|calm|calm-phone] [--shots <folder>]
// Proves by measuring, on every drawn frame: each key moves the body the right way as the camera sees it, it cannot leave
// the place, enter anything solid or pass through anybody, planted feet stay put, it stops when the focus leaves, the
// page scrolls under a finger that is not on the stick, and nothing is said in the console.

import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const pw = await import(pathToFileURL(join(arg('pw'), 'index.mjs')).href);
const base = arg('url', 'http://127.0.0.1:8144/demo/worlds/');
const engine = arg('engine', 'chromium');
const only = arg('only', '');
const shots = arg('shots', '');
const b = await pw[engine].launch(engine === 'chromium' ? { headless: true, channel: 'chromium', args: ['--mute-audio', '--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } : {});
let bad = 0;
const SIZES = [
  ['desktop', { viewport: { width: 1280, height: 900 } }],
  ['tablet', { viewport: { width: 768, height: 1000 } }],
  ['phone', { viewport: { width: 375, height: 740 }, hasTouch: true, ...(engine !== 'firefox' && { isMobile: true }) }],
  ['small', { viewport: { width: 320, height: 640 }, hasTouch: true, ...(engine !== 'firefox' && { isMobile: true }) }],
  ['calm', { viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' }],
  ['calm-phone', { viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce', ...(engine !== 'firefox' && { isMobile: true }) }],
];

for (const which of ['court', 'corner']) for (const [name, opt] of SIZES) {
  if ((only && only !== name) || !['both', which].includes(arg('page', 'both'))) continue;
  const calm = name.startsWith('calm');
  const HOME = which === 'court' ? { x: 0.3, z: 1.3 } : { x: -2.8, z: 1.2 }; // open ground
  const ok = (n, p, seen = '') => { if (!p) bad += 1; console.log(p ? 'ok  ' : 'FAIL', `${which} ${engine}`, n, typeof seen === 'string' ? seen : JSON.stringify(seen)); };
  const c = await b.newContext(opt);
  const p = await c.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const say = (n, pass, seen) => ok(`${name}: ${n}`, pass, seen);
  // Playwright hides the caret for a picture with a style element of its own, which the page's policy refuses; WebKit and
  // Firefox say so in the console. So with --shots those two fail the last check.
  const shot = (n) => (shots ? p.screenshot({ path: join(shots, `${which}-${engine}-${name}-${n}.png`) }) : null);
  try {
    await p.goto(`${new URL(which === 'court' ? '.' : 'corner/', base)}?try`);
    await p.waitForSelector('#walk:enabled', { timeout: 120000 });
    await p.waitForTimeout(1200);
    await p.locator('#world').scrollIntoViewIfNeeded();
    await shot('1-watching');

    // What is measured, on every drawn frame: where the body is, how near it comes to walls and people, how far a planted foot slips, how the camera moves.
    await p.evaluate(async ([corner, base]) => {
      const { createWorld } = await import(`${base}runtime/world.js`);
      const { PACE } = await import(`${base}visitor.js`);
      const place = corner ? (await import(`${base}stages/city/place.js`)).CORNER : (await import(`${base}stages/block/place.js`)).LEVER;
      const { gap } = createWorld(place);
      const w = window.__world;
      const { show } = w.player;
      const cast = show.header.cast || {};
      const m = window.__m = { PACE, place, reset() { Object.assign(m, { wall: Infinity, edge: Infinity, person: Infinity, out: 0, slip: 0, top: 0, frames: 0, cam: [], feet: 0, sides: 0 }); }, held: {}, camWas: null };
      m.reset();
      m.people = () => show.agents.filter((a) => cast[a]?.form !== 'picture' || show.last('scene.form', a, w.player.time)).map((a) => ({ id: a, x: w.player.poses.get(a).x, z: w.player.poses.get(a).z, v: Math.hypot(w.player.poses.get(a).vx, w.player.poses.get(a).vz) }));
      m.basis = () => { const e = w.view.camera.matrixWorld.elements; const f = [-e[8], -e[10]]; const n = Math.hypot(...f); return { ahead: [f[0] / n, f[1] / n], right: [e[0], e[2]] }; };
      const tick = () => {
        requestAnimationFrame(tick);
        const s = w.stroll;
        if (!s.active) return;
        const you = s.body;
        m.frames += 1;
        m.wall = Math.min(m.wall, gap(you.x, you.z));
        m.edge = Math.min(m.edge, you.x - place.bounds.x0, place.bounds.x1 - you.x, you.z - place.bounds.z0, place.bounds.z1 - you.z);
        if (you.x < place.bounds.x0 || you.x > place.bounds.x1 || you.z < place.bounds.z0 || you.z > place.bounds.z1) m.out += 1;
        for (const o of m.people()) m.person = Math.min(m.person, Math.hypot(o.x - you.x, o.z - you.z));
        m.top = Math.max(m.top, Math.hypot(you.vx, you.vz));
        const shape = s.shapes[0];
        for (const side of ['left', 'right']) {
          const f = shape.gait.feet[side];
          if (!f.planted) { m.held[side] = null; m.feet += 1; continue; }
          const at = shape.footAt(side);
          if (m.held[side]) m.slip = Math.max(m.slip, Math.hypot(at.x - m.held[side].x, at.z - m.held[side].z)); else m.held[side] = { x: at.x, z: at.z };
        }
        const cam = w.view.camera.position;
        if (m.camWas) m.cam.push(Math.hypot(cam.x - m.camWas[0], cam.y - m.camWas[1], cam.z - m.camWas[2]));
        m.camWas = [cam.x, cam.y, cam.z];
        // The body's sides in the picture: 1 is the edge.
        const e = w.view.camera.matrixWorld.elements;
        for (const k of [-0.3, 0.3]) {
          const q = [you.x + e[0] * k - e[12], 0.9 - e[13], you.z + e[2] * k - e[14]];
          const off = (i) => q[0] * e[i] + q[1] * e[i + 1] + q[2] * e[i + 2];
          m.sides = Math.max(m.sides, Math.abs((off(0) / -off(8)) * w.view.camera.projectionMatrix.elements[0]));
        }
      };
      requestAnimationFrame(tick);
    }, [which === 'corner', new URL('.', base).href]);
    const at = () => p.evaluate(() => { const s = __world.stroll; return { x: s.body.x, z: s.body.z, v: Math.hypot(s.body.vx, s.body.vz), ...__m.basis() }; });
    const still = async () => { for (let i = 0; i < 40; i += 1) { if ((await at()).v === 0) return; await p.waitForTimeout(50); } };
    /** Holds a key and says how far the body went ahead and to the right, as the camera saw it when the key went down. */
    const hold = async (k, ms = 1500, again = true) => {
      await still();
      const a = await at();
      const f0 = await p.evaluate(() => __m.frames);
      await p.keyboard.down(k); await p.waitForTimeout(ms); await p.keyboard.up(k);
      const drawn = (await p.evaluate(() => __m.frames)) - f0;
      await still();
      const z = await at();
      // The visitor does not leap after a frame that took long, so a browser that stopped drawing for a moment proves nothing: once more.
      if (drawn < (ms / 1000) * 30 && again) { console.log(`     (${name}: only ${drawn} pictures in ${ms} ms while ${k} was down; once more)`); await p.evaluate((from) => { const s = __world.stroll; s.body.put({ x: from.x, z: from.z }); }, a); return hold(k, ms, false); }
      const d = [z.x - a.x, z.z - a.z];
      return { ahead: d[0] * a.ahead[0] + d[1] * a.ahead[1], right: d[0] * a.right[0] + d[1] * a.right[1] };
    };

    const before = await p.evaluate(() => ({ active: __world.stroll.active, label: document.getElementById('walk').textContent, keys: document.getElementById('keys').hidden, pad: document.getElementById('pad').hidden }));
    say('watching first: the button says Walk around, no stick and no key line', !before.active && before.label === 'Walk around' && before.keys && before.pad, before);
    await p.click('#walk');
    await p.waitForSelector('#world.walking', { timeout: 60000 });
    await p.waitForTimeout(700);
    const began = await p.evaluate(() => ({ focus: document.activeElement.id, label: document.getElementById('walk').textContent, line: document.getElementById('keys').innerText.trim(), seen: __world.stroll.shapes.every((s) => s.group.visible) }));
    say('walking: the world has the focus, the button says Stop walking, a line says what to do', began.focus === 'world' && began.label === 'Stop walking' && began.line.length > 10 && began.seen, began);
    await shot('2-walking');

    // Each key, by what the camera sees.
    for (const [k, axis, sign] of [['w', 'ahead', 1], ['s', 'ahead', -1], ['a', 'right', -1], ['d', 'right', 1], ['ArrowUp', 'ahead', 1], ['ArrowDown', 'ahead', -1], ['ArrowLeft', 'right', -1], ['ArrowRight', 'right', 1]]) {
      await p.evaluate((home) => { const s = __world.stroll; s.body.put({ ...home, yaw: Math.PI }); for (const q of s.shapes) q.reset(s.body); }, HOME);
      const y0 = await p.evaluate(() => scrollY);
      const d = await hold(k);
      const other = axis === 'ahead' ? 'right' : 'ahead';
      say(`${k} goes ${sign > 0 ? '' : 'back '}${axis}, and the page does not scroll`, d[axis] * sign > 0.25 && Math.abs(d[other]) < Math.abs(d[axis]) * 0.6 && (await p.evaluate(() => scrollY)) === y0, { ahead: d.ahead.toFixed(2), right: d.right.toFixed(2) });
    }
    await shot('3-after-keys');
    // Shift runs.
    let walk = 0;
    let run = 0;
    for (let tries = 0; tries < 2; tries += 1) { // once more if the browser stopped drawing meanwhile
      await p.evaluate((home) => { __world.stroll.body.put({ ...home, yaw: -Math.PI / 2 }); __m.reset(); }, HOME);
      await p.keyboard.down('a'); await p.waitForTimeout(1600); walk = await p.evaluate(() => __m.top); await p.keyboard.up('a');
      await still();
      const f1 = await p.evaluate(() => __m.frames);
      await p.keyboard.down('Shift'); await p.keyboard.down('d'); await p.waitForTimeout(2200); run = await p.evaluate(() => __m.top); await p.keyboard.up('d'); await p.keyboard.up('Shift');
      if (f1 > 1.6 * 30 && (await p.evaluate(() => __m.frames)) - f1 > 2.2 * 30) break;
    }
    say('Shift runs', Math.abs(walk - 1.05) < 0.05 && Math.abs(run - 1.7) < 0.05, { walk: walk.toFixed(2), run: run.toFixed(2) });

    // The edges and the solid things: run every way for a while.
    await p.evaluate(() => __m.reset());
    await p.keyboard.down('Shift');
    for (const keys of [['w'], ['d'], ['s'], ['a'], ['w', 'a'], ['s', 'd'], ['w', 'd'], ['a', 's'], ['w'], ['d', 'w']]) { for (const k of keys) await p.keyboard.down(k); await p.waitForTimeout(2600); if (process.env.TRACE) console.log('     ', keys.join('+'), JSON.stringify(await p.evaluate(() => { const s = __world.stroll; return { x: +s.body.x.toFixed(2), z: +s.body.z.toFixed(2), yaw: +s.body.yaw.toFixed(2), v: +Math.hypot(s.body.vx, s.body.vz).toFixed(2), way: s.way, focus: document.activeElement.id, people: __m.people().map((o) => `${o.id} ${o.x.toFixed(2)},${o.z.toFixed(2)}`) }; }))); for (const k of keys) await p.keyboard.up(k); }
    await p.keyboard.up('Shift');
    const edge = await p.evaluate(() => ({ wall: __m.wall, edge: __m.edge, out: __m.out, frames: __m.frames, person: __m.person, need: __m.PACE.radius, near: __m.PACE.near }));
    say('it cannot leave the place or enter anything solid', edge.out === 0 && edge.wall >= edge.need - 1e-3 && edge.edge >= 0 && edge.edge < 0.01 && edge.frames > 500, { solid: edge.wall.toFixed(3), edge: edge.edge.toFixed(3), out: edge.out, frames: edge.frames });
    await shot('4-at-an-edge');

    // People: stand south of somebody who is standing, and walk straight at them.
    await still();
    const met = await p.evaluate(() => { const o = __m.people().filter((q) => q.v < 0.02).sort((a, b) => b.z - a.z)[0]; __world.stroll.body.put({ x: o.x + 0.03, z: o.z + 1.3, yaw: Math.PI }); __m.reset(); return o; });
    await p.keyboard.down('w'); await p.waitForTimeout(2500);
    await shot('5-at-somebody');
    const meet = await p.evaluate(() => ({ person: __m.person, near: __m.PACE.near }));
    await p.keyboard.up('w');
    say(`it cannot walk through ${met.id}`, meet.person >= meet.near - 1e-3 && meet.person < meet.near + 0.03, { nearest: meet.person.toFixed(3), allowed: meet.near.toFixed(3) });
    say('with the whole run, nobody was ever nearer', edge.person >= edge.near - 1e-3, edge.person.toFixed(3));

    // The feet and the camera.
    await p.evaluate((home) => { const s = __world.stroll; s.body.put({ ...home, yaw: Math.PI }); for (const q of s.shapes) q.reset(s.body); __m.reset(); __m.held = {}; __m.camWas = null; }, HOME);
    await p.waitForTimeout(300);
    await p.evaluate(() => { __m.reset(); __m.held = {}; });
    for (const k of ['a', 'w', 'd', 's', 'd']) { await p.keyboard.down(k); await p.waitForTimeout(1100); await p.keyboard.up(k); }
    await p.keyboard.down('Shift'); for (const k of ['a', 'w', 'd']) { await p.keyboard.down(k); await p.waitForTimeout(1100); await p.keyboard.up(k); } await p.keyboard.up('Shift');
    if (calm) for (const [k, ms] of [['d', 4000], ['s', 1500], ['a', 4000]]) { await p.keyboard.down(k); await p.waitForTimeout(ms); await p.keyboard.up(k); }
    await still();
    const gait = await p.evaluate(() => ({ slip: __m.slip, steps: __m.feet, cam: __m.cam.filter((d) => d > 1e-6), most: Math.max(0, ...__m.cam), sides: __m.sides }));
    if (calm) {
      say('reduced motion: no steps, and the camera only cuts', gait.steps === 0 && gait.cam.every((d) => d > 0.6) && gait.cam.length >= 1 && gait.cam.length < 25, { steps: gait.steps, cuts: gait.cam.map((d) => d.toFixed(2)) });
      say('reduced motion: the body never leaves the picture', gait.sides > 0 && gait.sides < 1, gait.sides.toFixed(2));
    } else {
      say('planted feet do not slide (at most 2 cm), and the camera never jumps', gait.slip < 0.02 && gait.steps > 20 && gait.most < 0.12, { slip: gait.slip.toFixed(4), most: gait.most.toFixed(3) });
    }

    // Focus.
    await p.evaluate((home) => { __world.stroll.body.put({ ...home, yaw: Math.PI / 2 }); }, HOME);
    await p.keyboard.down('d'); await p.waitForTimeout(900);
    const going = (await at()).v;
    await p.evaluate(() => document.activeElement.blur());
    await p.waitForTimeout(700);
    const one = await at(); await p.waitForTimeout(300); const two = await at();
    const note = await p.evaluate(() => document.getElementById('keys').innerText.trim());
    say('it stops when the focus leaves, with the key still down', going > 0.5 && one.v === 0 && one.x === two.x && one.z === two.z, { going: going.toFixed(2), then: one.v });
    if (!opt.hasTouch) say('and the line says how to go on', /click the scene/i.test(note), note);
    await p.keyboard.up('d');
    const y1 = await p.evaluate(() => scrollY);
    await p.keyboard.press('ArrowDown'); await p.waitForTimeout(400);
    const free = await p.evaluate(() => ({ y: scrollY, v: Math.hypot(__world.stroll.body.vx, __world.stroll.body.vz), can: document.documentElement.scrollHeight > innerHeight + 40 }));
    say('without the focus the arrow keys are the page\'s again', free.v === 0 && (!free.can || free.y > y1 || engine !== 'chromium'), { from: y1, to: free.y, can: free.can });
    await p.evaluate((y) => scrollTo(0, y), y1);
    await p.locator('#world').scrollIntoViewIfNeeded();
    const box = await p.locator('#view').boundingBox();
    await p.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.35);
    const back = await hold('w');
    say('a click on the scene gives the keys back', back.ahead > 0.25, back.ahead.toFixed(2));

    // Wave.
    await p.evaluate(() => { const o = __m.people().filter((q) => q.v < 0.02).sort((a, b) => b.z - a.z)[0]; __world.stroll.body.put({ x: o.x + 0.2, z: o.z + 1.2, yaw: Math.PI }); });
    await p.waitForTimeout(300);
    await p.keyboard.press('e'); await p.waitForTimeout(250);
    const waved = await p.textContent('#walked');
    await p.waitForTimeout(900);
    await shot('6-wave');
    say('E waves, and says so', /^You wave/.test(waved), `${waved} / ${await p.textContent('#walked')}`);

    // Layout.
    const lay = await p.evaluate(() => {
      const r = (e) => { const q = e.getBoundingClientRect(); return { l: q.left, t: q.top, r: q.right, b: q.bottom, w: q.width, h: q.height }; };
      const hit = (a, b) => a.w > 0 && b.w > 0 && a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
      const world = r(document.getElementById('world'));
      const buttons = [...document.querySelectorAll('#world .controls button')].map(r);
      const stick = r(document.getElementById('stick'));
      const wave = r(document.getElementById('wave'));
      const keys = r(document.getElementById('keys'));
      const caption = r(document.getElementById('caption'));
      const all = [...buttons, stick, wave, keys].filter((q) => q.w > 0);
      return {
        wide: document.documentElement.scrollWidth - innerWidth,
        inside: all.every((q) => q.l >= world.l - 0.5 && q.r <= world.r + 0.5 && q.t >= world.t - 0.5 && q.b <= world.b + 0.5),
        stick: stick.w, stickHides: buttons.some((q) => hit(q, stick)) || hit(stick, wave) || hit(stick, keys),
        waveHides: buttons.some((q) => hit(q, wave)) || hit(wave, keys),
        captionHides: [...buttons, stick, wave, keys].some((q) => hit(q, caption)), caption: caption.w,
        small: buttons.concat(wave).filter((q) => q.h < 44 || q.w < 44).length,
      };
    });
    say('nothing is wider than the page, and every control is inside the world', lay.wide <= 0 && lay.inside, lay.wide);
    say(`the stick ${opt.hasTouch ? 'shows and hides no button' : 'is not shown without a touch screen'}`, opt.hasTouch ? lay.stick >= 100 && !lay.stickHides : lay.stick === 0, lay.stick);
    say('the wave button and the words hide no button, and every button is 44 px or more', !lay.waveHides && !lay.captionHides && lay.small === 0, { caption: lay.caption });

    if (opt.hasTouch && engine === 'chromium') {
      const cdp = await c.newCDPSession(p); // real touches, as Chrome takes them from a screen
      const touch = async (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
      await p.evaluate((home) => { __world.stroll.body.put({ ...home, yaw: Math.PI }); }, HOME);
      await still();
      const s = await p.locator('#stick').boundingBox();
      const [cx, cy] = [s.x + s.width / 2, s.y + s.height / 2];
      const drag = async (dx, dy, ms = 1800) => { const a = await at(); const y0 = await p.evaluate(() => { __m.reset(); return scrollY; }); await touch('touchStart', cx, cy); for (let i = 1; i <= 5; i += 1) await touch('touchMove', cx + (dx * i) / 5, cy + (dy * i) / 5); await p.waitForTimeout(ms); const top = await p.evaluate(() => __m.top); await touch('touchEnd'); await still(); const z = await at(); const d = [z.x - a.x, z.z - a.z]; return { ahead: d[0] * a.ahead[0] + d[1] * a.ahead[1], right: d[0] * a.right[0] + d[1] * a.right[1], top, scrolled: (await p.evaluate(() => scrollY)) - y0 }; };
      const up = await drag(0, -30);
      const right = await drag(56, 0);
      say('the stick: up walks ahead, all the way right runs right, and the page stays put', up.ahead > 0.25 && up.top < 1.0 && right.right > 0.5 && right.top > 1.5 && !up.scrolled && !right.scrolled, { up: up.ahead.toFixed(2), upSpeed: up.top.toFixed(2), right: right.right.toFixed(2), rightSpeed: right.top.toFixed(2) });
      await shot('7-stick');
      // A finger anywhere else on the scene scrolls the page.
      const w = await p.locator('#world').boundingBox();
      const y0 = await p.evaluate(() => scrollY);
      const [fx, fy] = [w.x + w.width * 0.55, Math.min(w.y + w.height * 0.45, 500)];
      await touch('touchStart', fx, fy); for (let i = 1; i <= 8; i += 1) { await touch('touchMove', fx, fy - i * 25); await p.waitForTimeout(16); } await touch('touchEnd');
      await p.waitForTimeout(500);
      const y2 = await p.evaluate(() => scrollY);
      say('a finger on the scene, off the stick, scrolls the page', Math.abs(y2 - y0) > 50, { from: y0, to: y2 });
      await p.evaluate((y) => scrollTo(0, y), y0);
    }

    // Back to watching.
    await p.locator('#world').focus();
    await p.keyboard.press('Escape');
    await p.waitForTimeout(300);
    const ended = await p.evaluate(() => ({ active: __world.stroll.active, focus: document.activeElement.id, label: document.getElementById('walk').textContent, seen: __world.stroll.shapes.some((s) => s.group.visible), keys: document.getElementById('keys').hidden, pad: document.getElementById('pad').hidden, walking: document.getElementById('world').classList.contains('walking') }));
    say('Escape goes back to watching, with the focus on the button', !ended.active && ended.focus === 'walk' && ended.label === 'Walk around' && !ended.seen && ended.keys && ended.pad && !ended.walking, ended);
    await p.waitForTimeout(400);
    await shot('8-watching-again');
    await p.keyboard.press('Enter');
    await p.waitForSelector('#world.walking', { timeout: 20000 });
    const again = await hold('w');
    await p.click('#walk');
    say('Enter on the button walks again, and the button stops it too', again.ahead > 0.25 && !(await p.evaluate(() => __world.stroll.active)), again.ahead.toFixed(2));
    const time = await p.evaluate(async () => { const a = __world.player.time; await new Promise((r) => setTimeout(r, 500)); return [a, __world.player.time, __world.player.ended]; });
    say('the recording played on all the while', time[2] || time[1] !== time[0], time.map((t) => (typeof t === 'number' ? t.toFixed(1) : t)));
    say('no errors in the console', !errs.length, errs.join(' | ').slice(0, 400));
  } catch (e) { say('ran to the end', false, `${e.message.split('\n')[0]} ${errs.join(' | ').slice(0, 300)}`); await Promise.resolve(shot('failed')).catch(() => {}); }
  await c.close();
}
console.log(`${bad} failed`);
await b.close();
process.exit(bad ? 1 : 0);
