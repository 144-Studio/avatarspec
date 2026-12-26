// Tries sound that comes without mouth shapes, and what a hostile file or face could do to a page with <as-talk>, on a page with no content policy of its own.
//   node tools/voice/check-limits.mjs --playwright <playwright-core folder>
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve } from './serve.mjs';

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const { chromium } = createRequire(import.meta.url)(resolve(args.playwright));
const root = new URL('../../', import.meta.url), asked = [], speech = readFileSync(new URL('demo/voice/exchange/u2.flac', root));
const wav = (seconds) => { const n = seconds * 8000, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); return b; };
const server = createServer((req, res) => {
  asked.push({ path: req.url, cookie: req.headers.cookie, referer: req.headers.referer });
  if (req.url === '/') res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><script type="module" src="/as-talk.js"></script><as-talk></as-talk>');
  else if (req.url === '/as-talk.js') res.writeHead(200, { 'content-type': 'text/javascript' }).end(readFileSync(new URL('voice/dist/as-talk.js', root)));
  else if (req.url === '/moods.json') res.writeHead(200).end(readFileSync(new URL('demo/voice/faces/moods.json', root)));
  else if (req.url === '/speech.flac') res.writeHead(200).end(speech);
  else if (req.url === '/away.wav') res.writeHead(302, { location: '/landed.wav' }).end();
  else if (req.url === '/short.wav') res.writeHead(200).end(wav(1));
  else if (/^\/long\d+\.wav$/.test(req.url)) res.writeHead(200).end(wav(800)); // 13 MB here, about 146 MB unpacked
  else if (req.url === '/endless.wav' || req.url === '/endless.json') { res.writeHead(200); const chunk = Buffer.alloc(2 ** 20, 32), more = () => { while (!res.destroyed && res.write(chunk)); }; res.on('drain', more); more(); }
  else if (req.url === '/silent.wav') return; // never answers
  else res.writeHead(404).end();
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const page = await browser.newPage();
let failed = 0;
const ok = (name, pass, seen = '') => { console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${seen === '' ? '' : `: ${seen}`}`); if (!pass) failed++; };
await page.goto(url);
await page.waitForFunction(() => customElements.get('as-talk'));
await page.evaluate(() => { document.cookie = 'who=me'; });

/** Loads a file naming these sounds and faces, presses play, and says what happened. */
const attempt = (sounds, cast, on = page) => on.evaluate(async ({ sounds, cast, url }) => {
  const talk = document.querySelector('as-talk'), began = performance.now();
  const lines = [{ type: 'performance', format: 'avatarspec-performance/0.1-draft', cast }];
  sounds.forEach((audio, i) => lines.push({ at: i, type: 'voice.start', agent: 'a', data: { utterance: `u${i}`, audio } }));
  let error = null;
  talk.note.textContent = '';
  try { await talk.load(lines.map((l) => JSON.stringify(l)).join('\n'), url); await talk.play(); } catch (e) { error = e.message; }
  const played = (await Promise.allSettled([...talk.sounds.values()])).filter((s) => s.status === 'fulfilled').length;
  const r = { error, played, note: talk.note.textContent, ms: Math.round(performance.now() - began), unpacked: talk.unpacked };
  talk.stop();
  return r;
}, { sounds, cast, url });
const cast = { a: { name: 'A', face: 'moods.json' } };

const other = await browser.newPage(); // this one takes 30 seconds, so it waits beside the rest
await other.goto(url);
await other.waitForFunction(() => customElements.get('as-talk'));
const waited = attempt(['short.wav', 'silent.wav'], cast, other);

let r = await attempt(['short.wav'], cast);
const sent = asked.filter((a) => /short|moods/.test(a.path));
ok('an ordinary sound and face load', r.played === 1 && !r.error);
ok('they are asked for with no cookies and no referrer', sent.length >= 2 && sent.every((a) => !a.cookie && !a.referer));
r = await attempt(['away.wav'], cast);
ok('a redirect is not followed', r.played === 0 && !asked.some((a) => a.path === '/landed.wav'));
r = await attempt(['endless.wav'], cast);
ok('an endless sound is cut off', r.played === 0 && r.ms < 10_000, `${r.ms} ms`);
r = await attempt([], { b: { name: 'B', face: 'endless.json' } });
ok('an endless face is cut off', /too big/.test(r.error ?? '') && r.ms < 10_000, `${r.ms} ms`);
r = await attempt([], Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`f${i}`, { name: 'F' , face: 'moods.json' }])));
ok('65 faces are refused', /too many faces/.test(r.error ?? ''));
asked.length = 0;
r = await attempt(Array.from({ length: 600 }, (_, i) => `short${i}.wav`), cast);
const names = new Set(asked.filter((a) => /short/.test(a.path)).map((a) => a.path)).size;
ok('no more than 500 sounds are asked for', names === 500, names);
r = await attempt([1, 2, 3, 4, 5, 6].map((n) => `long${n}.wav`), cast);
ok('sound that unpacks to too much is stopped', r.played > 0 && r.played < 5, `${r.played} of 6 unpacked, ${Math.round(r.unpacked / 2 ** 20)} MB`);

/** Plays the real speech with no cues, named by this hash, and says which mouths were seen. */
const speak = (sha256) => page.evaluate(async ({ sha256, url, cast }) => {
  const talk = document.querySelector('as-talk'), lines = [{ type: 'performance', format: 'avatarspec-performance/0.1-draft', cast }, { at: 0, type: 'voice.start', agent: 'a', data: { utterance: 'u', audio: 'speech.flac', sha256 } }, { at: 5900, type: 'voice.end', agent: 'a', data: { utterance: 'u', reason: 'completed' } }];
  talk.note.textContent = '';
  await talk.load(lines.map((l) => JSON.stringify(l)).join('\n'), url);
  const began = performance.now();
  await talk.play();
  const ms = Math.round(performance.now() - began), seen = new Set();
  while (talk.playing && talk.time < 5800) { await new Promise(requestAnimationFrame); seen.add(talk.faces.get('a').shown.replace(' blink', '')); }
  const saved = await talk.save(), r = { ms, seen: [...seen], note: talk.note.textContent, cues: saved.split('\n').filter((l) => l.includes('"voice.cues"')).length };
  talk.stop();
  return r;
}, { sha256, url, cast });
r = await speak(createHash('sha256').update(speech).digest('hex'));
ok('a sound with no cues still moves the mouth', r.seen.length >= 4 && r.cues === 1, `${r.seen.join(' ')}; ready after ${r.ms} ms`);
r = await speak('0'.repeat(64));
ok('a sound that is not the one named is left out, and the page says so', /could not be played/.test(r.note) && r.cues === 0);

// As many frames as the limits allow, each with one cue, the last cue first: the slowest file we know of.
r = await page.evaluate(async ({ url, cast }) => {
  const talk = document.querySelector('as-talk'), shapes = ['aa', 'PP', 'oh', 'sil'], n = 99_990, line = (at, type, data) => JSON.stringify({ at, type, agent: 'a', data });
  const text = [JSON.stringify({ type: 'performance', format: 'avatarspec-performance/0.1-draft', cast, durationMs: n }), line(0, 'voice.start', { utterance: 'u' }), ...Array.from({ length: n }, (_, i) => line(i, 'voice.cues', { utterance: 'u', cues: [{ t: n - i, viseme: shapes[i % 4] }] }))].join('\n');
  let worst = 0, last = performance.now(), on = true;
  (async () => { while (on) { await new Promise(requestAnimationFrame); worst = Math.max(worst, performance.now() - last); last = performance.now(); } })();
  await talk.load(text, url);
  talk.seek(n / 2);
  await talk.play();
  await new Promise((r) => { setTimeout(r, 2000); });
  const went = talk.time > n / 2 + 1000;
  talk.stop();
  on = false;
  return { worst: Math.round(worst), went, stopped: !talk.playing };
}, { url, cast });
ok('the longest, slowest file does not freeze the page', r.went && r.stopped && r.worst < 1000, `longest wait for a frame ${r.worst} ms`);

// A face whose picture carries a script: shown in the page it must do nothing, and its address must not run as the site.
const shown = await page.evaluate(async () => {
  const data = await (await fetch('/moods.json')).json(), talk = document.querySelector('as-talk');
  window.ran = false;
  const face = talk.addFace('bad', { ...data, rest: data.rest.replace('</svg>', '<script>try{(opener??parent).ran=origin}catch{}<\/script></svg>') });
  await face.ready;
  return { src: [...face.images.values()].map((i) => i.src.slice(0, 19)), ran: window.ran };
});
ok('face pictures belong to no site', shown.src.every((s) => s === 'data:image/svg+xml,') && shown.ran === false);

r = await waited;
ok('a server that never answers is given up on, and the rest plays', r.played === 1 && /could not be played/.test(r.note) && r.ms > 25_000 && r.ms < 40_000, `${Math.round(r.ms / 1000)} s`);

await browser.close();
server.closeAllConnections();
server.close();

const local = await serve(), bad = await fetch(`${local.url}/%zz`), good = await fetch(`${local.url}/README.md`);
ok('the local server answers a broken address and carries on', bad.status === 400 && good.status === 200);
local.close();
if (failed) { console.log(`${failed} failed`); process.exitCode = 1; }
