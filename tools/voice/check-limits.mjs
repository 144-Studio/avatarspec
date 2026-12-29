// Tries sound that comes without mouth shapes, and what a hostile file or face could do to a page with <as-talk>, on a page with no content policy of its own.
//   node tools/voice/check-limits.mjs --playwright <playwright-core folder> [--browser <executable>]
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { options, playwright } from './cli.mjs';
import { LIMITS } from '../../voice/performance.js';
import { serve } from './serve.mjs';

const args = options(['playwright']);
const { chromium } = playwright(args);
const root = new URL('../../', import.meta.url), asked = [], speech = readFileSync(new URL('demo/voice/exchange/u2.flac', root));
const wav = (seconds, rate = 8000) => { const n = seconds * rate, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); return b; };
/** Face files past a limit: too many drawings, a blink style that makes every picture huge, and a picture that is large sixty-four times over. */
const face = (which) => {
  const { turn, ...data } = JSON.parse(readFileSync(new URL('demo/voice/faces/moods.json', root), 'utf8')), [first] = Object.values(data.mouths);
  if (which === '/parts.json') return JSON.stringify({ ...data, turn: { ...turn, parts: [...turn.parts, ...Array.from({ length: 1000 }, () => turn.parts[0])] } });
  if (which === '/heavy.json') return JSON.stringify({ ...data, turn: { ...turn, parts: turn.parts.map((p) => ({ ...p, art: p.art + ' '.repeat(50_000) })) } });
  if (which === '/own.json') return JSON.stringify({ ...data, turn: { ...turn, own: { class: 'a'.repeat(1_000_000) }, parts: Array.from({ length: 100 }, (_, i) => turn.parts[i] ?? turn.parts[0]) } });
  if (which === '/many.json' || which === '/seam.json') data.set = 'made-up'; // a known set is refused sooner, for the mouths these lack
  if (which === '/many.json') data.mouths = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`m${i}`, first]));
  else if (which === '/blinks.json') { data.lid = 'a'.repeat(100_000); data.pre += '<!--data-lid-->'.repeat(1000); }
  else if (which === '/seam.json') { data.lid = 'a'.repeat(1_000_000); data.pre += '<g data-'; data.mouths = Object.fromEntries(Array.from({ length: 48 }, (_, i) => [`m${i}`, `lid></g>${first.replaceAll(' data-lid', '')}`])); }
  else data.pre += ' '.repeat(100_000);
  return JSON.stringify(data);
};
const server = createServer((req, res) => {
  asked.push({ path: req.url, cookie: req.headers.cookie, referer: req.headers.referer });
  if (req.url === '/') res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><script type="module" src="/as-talk.js"></script><as-talk></as-talk>');
  else if (req.url === '/as-talk.js') res.writeHead(200, { 'content-type': 'text/javascript' }).end(readFileSync(new URL('voice/dist/as-talk.js', root)));
  else if (req.url === '/moods.json') res.writeHead(200).end(readFileSync(new URL('demo/voice/faces/moods.json', root)));
  else if (req.url === '/slow.ndjson') res.writeHead(200).end(JSON.stringify({ type: 'performance', format: 'avatarspec-performance/0.1-draft', cast: { a: { name: 'A', face: 'slow.json' } } }));
  else if (req.url === '/slow.json') setTimeout(() => res.writeHead(200).end(readFileSync(new URL('demo/voice/faces/moods.json', root))), 1500);
  else if (req.url === '/speech.flac') res.writeHead(200).end(speech);
  else if (req.url === '/away.wav') res.writeHead(302, { location: '/landed.wav' }).end();
  else if (req.url === '/short.wav') res.writeHead(200).end(wav(1));
  else if (/^\/long\d+\.wav$/.test(req.url)) res.writeHead(200).end(wav(800)); // 13 MB here, about 146 MB unpacked where sound plays at 48 kHz
  else if (req.url === '/dense.wav') res.writeHead(200).end(wav(100, 48000)); // 9 MB here, about 18 MB unpacked
  else if (req.url === '/many.json' || req.url === '/blinks.json' || req.url === '/seam.json' || req.url === '/large.json' || req.url === '/parts.json' || req.url === '/heavy.json' || req.url === '/own.json') res.writeHead(200).end(face(req.url));
  else if (req.url === '/endless.wav' || req.url === '/endless.json') { res.writeHead(200); const chunk = Buffer.alloc(2 ** 20, 32), more = () => { while (!res.destroyed && res.write(chunk)); }; res.on('drain', more); more(); }
  else if (req.url === '/silent.wav') return; // never answers
  else res.writeHead(404).end();
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch({ executablePath: args.browser, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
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
  const r = { error, played, note: talk.note.textContent, ms: Math.round(performance.now() - began), unpacked: talk.unpacked, rate: talk.context?.sampleRate };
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
r = await attempt(Array.from({ length: 12 }, (_, i) => `long${i + 1}.wav`), cast);
const fit = Math.floor(LIMITS.unpacked / (800 * r.rate * 4)); // a browser unpacks sound at the speed of the speakers: 3 fit at 48 kHz, 6 at the 24 kHz of some headsets
ok('sound that unpacks to too much is stopped', fit > 0 && fit < 12 && r.played === fit, `${r.played} of 12 unpacked at ${r.rate / 1000} kHz, where ${fit} fit`);

/** Loads and plays a file with one sound used `uses` times, and says how much of it was used and how long the page was busy. */
const reuse = (audio, uses, { save = false, faces = cast } = {}) => page.evaluate(async ({ audio, uses, save, url, faces }) => {
  const talk = document.querySelector('as-talk'), line = (at, type, agent, data) => JSON.stringify({ at, type, agent, data });
  const text = [JSON.stringify({ type: 'performance', format: 'avatarspec-performance/0.1-draft', cast: faces, durationMs: 200_000 }), ...Array.from({ length: uses }, (_, i) => line(0, 'voice.start', i ? `x${i}` : 'a', { utterance: `u${i}`, audio }))].join('\n');
  let worst = 0, last = performance.now(), on = true, error = null, saved = null;
  (async () => { while (on) { await new Promise(requestAnimationFrame); worst = Math.max(worst, performance.now() - last); last = performance.now(); } })();
  talk.note.textContent = '';
  talk.sources = [];
  try { await talk.load(text, url); await talk.play(); } catch (e) { error = e.message; }
  await new Promise((r) => { setTimeout(r, 1000); });
  const { note: { textContent: note }, playing } = talk, used = talk.sources.length;
  talk.pause();
  if (save) saved = (await talk.save()).length;
  talk.stop();
  on = false;
  return { worst: Math.round(worst), used, note, playing, error, saved };
}, { audio, uses, save, url, faces });
r = await reuse('speech.flac', 20_000);
ok('one sound used 20,000 times is played no more than 500 times, and the page answers', r.playing && r.used > 0 && r.used <= 500 && /didn’t play/.test(r.note) && r.worst < 1000, `${r.used} times, longest wait for a frame ${r.worst} ms`);
r = await reuse('long1.wav', 20);
ok('each use of a long sound counts towards what is unpacked', r.playing && r.used === fit && /didn’t play/.test(r.note), `${r.used} of 20, longest wait for a frame ${r.worst} ms`);
r = await reuse('dense.wav', 12, { save: true });
ok('a saved session is never too big to open again', r.used === 12 && r.saved > 2 ** 20 && r.saved <= 64 * 2 ** 20, `${Math.round(r.saved / 2 ** 20)} MB`);
for (const [name, faces] of [['too many drawings', { many: { name: 'A', face: 'many.json' } }], ['a blink that makes them huge', { blinks: { name: 'A', face: 'blinks.json' } }], ['a blink style that starts where two parts meet', { seam: { name: 'A', face: 'seam.json' } }], ['pictures that are too much together', Object.fromEntries(Array.from({ length: 64 }, (_, i) => [`g${i}`, { name: 'G', face: 'large.json' }]))],
  ['too many parts', { parts: { name: 'A', face: 'parts.json' } }], ['parts that are too much together', Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`h${i}`, { name: 'H', face: 'heavy.json' }]))], ['a long style copied onto every part', { own: { name: 'A', face: 'own.json' } }]]) {
  r = await reuse('short.wav', 1, { faces });
  ok(`a face with ${name} is refused`, /too many (drawings|pictures)/.test(r.error ?? '') && r.worst < 1000, `longest wait for a frame ${r.worst} ms`);
}

/** Presses play on a long sound with no cues, and ends it (`how`) while its shapes are being worked out. Then plays it again. */
const halfway = (how) => page.evaluate(async ({ how, url, cast }) => {
  const talk = document.querySelector('as-talk'), home = talk.parentNode, pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
  await talk.load([{ type: 'performance', format: 'avatarspec-performance/0.1-draft', cast, durationMs: 800_000 }, { at: 0, type: 'voice.start', agent: 'a', data: { utterance: 'u', audio: 'long1.wav' } }].map((l) => JSON.stringify(l)).join('\n'), url);
  const playing = talk.play();
  while (!talk.unpacked) await pause(5);
  await pause(100);
  const early = talk.playing, began = performance.now();
  if (how === 'stop') talk.stop(); else talk.remove();
  await playing;
  const ms = Math.round(performance.now() - began), started = talk.playing;
  talk.stop();
  if (how !== 'stop') { home.append(talk); return { early, ms, started }; }
  await talk.play();
  const again = talk.playing, cues = talk.script.frames.filter((f) => f.type === 'voice.cues').length;
  talk.stop();
  return { early, ms, started, again, cues };
}, { how, url, cast });
r = await halfway('stop');
ok('Stop while the shapes are worked out ends the work, and no sound starts', !r.early && !r.started && r.ms < 500, `${r.ms} ms, sound ${r.started ? 'started' : 'did not start'}`);
ok('and it plays with its shapes the next time', r.again && r.cues === 1);
r = await halfway('remove');
ok('taking the player off the page does the same', !r.early && !r.started && r.ms < 500, `${r.ms} ms, sound ${r.started ? 'started' : 'did not start'}`);
r = await page.evaluate(async ({ url, cast }) => {
  const talk = document.querySelector('as-talk');
  await talk.load([{ type: 'performance', format: 'avatarspec-performance/0.1-draft', cast }, { at: 0, type: 'voice.start', agent: 'a', data: { utterance: 'u', audio: 'speech.flac' } }].map((l) => JSON.stringify(l)).join('\n'), url);
  const playing = talk.play();
  talk.stop();
  await playing;
  return talk.playing;
}, { url, cast });
ok('Stop right after Play holds', r === false);

// A frame of an unknown type, with no data, beside a sound whose shapes have to be worked out.
r = await page.evaluate(async ({ url, cast }) => {
  const talk = document.querySelector('as-talk'), seen = [];
  for (const extra of [{}, { data: null }]) {
    await talk.load([{ type: 'performance', format: 'avatarspec-performance/0.1-draft', cast }, { at: 0, type: 'voice.start', agent: 'a', data: { utterance: 'u', audio: 'speech.flac' } }, { at: 1, type: 'x.note', ...extra }].map((l) => JSON.stringify(l)).join('\n'), url);
    seen.push(await talk.play().then(() => talk.playing && talk.heard.has('u'), (e) => e.message));
    talk.stop();
  }
  return seen;
}, { url, cast });
ok('a frame of an unknown type with no data does not stop a file from playing', r.every((x) => x === true), r.join());

// A browser whose sound never starts, and then does.
const mute = await browser.newPage();
await mute.addInitScript(() => { const { resume } = AudioContext.prototype; window.stuck = true; AudioContext.prototype.resume = function () { return window.stuck ? new Promise(() => {}) : resume.call(this); }; });
await mute.goto(url);
await mute.waitForFunction(() => customElements.get('as-talk'));
const first = await attempt(['short.wav'], cast, mute);
await mute.evaluate(() => { window.stuck = false; });
const second = await mute.evaluate(async () => { const talk = document.querySelector('as-talk'); await talk.play(); const r = { playing: talk.playing, note: talk.note.textContent }; talk.stop(); return r; });
ok('if the sound never starts the player says so, and the next press tries again', first.ms < 5000 && /Press Play to try again/.test(first.note) && second.playing && second.note === '', `${first.ms} ms, ${first.note}`);

r = await page.evaluate(async ({ url, cast }) => {
  const talk = document.querySelector('as-talk'), line = (at, type, agent, data) => JSON.stringify({ at, type, agent, data });
  await talk.load([JSON.stringify({ type: 'performance', format: 'avatarspec-performance/0.1-draft', cast, durationMs: 200_000 }), ...Array.from({ length: 500 }, (_, i) => line(0, 'voice.start', i ? `x${i}` : 'a', { utterance: `u${i}`, audio: 'short.wav' })), ...Array.from({ length: 98_000 }, () => line(1, 'state.changed', 'a', { state: 'idle' }))].join('\n'), url);
  talk.seek(100);
  let worst = 0, last = performance.now(), on = true;
  (async () => { while (on) { await new Promise(requestAnimationFrame); worst = Math.max(worst, performance.now() - last); last = performance.now(); } })();
  await talk.play();
  await new Promise((r) => { setTimeout(r, 200); });
  on = false;
  const r = { playing: talk.playing, worst: Math.round(worst), cues: talk.live.frames.filter((f) => f.type === 'voice.cues').length };
  talk.stop();
  return r;
}, { url, cast });
ok('playing on from the middle of a long file does not freeze the page', r.playing && r.cues === 500 && r.worst < 1000, `longest wait for a frame ${r.worst} ms`);

r = await attempt([], { inside: { name: 'I', face: `data:audio/x;base64,${readFileSync(new URL('demo/voice/faces/moods.json', root)).toString('base64')}` } });
ok('a face held inside the file is refused', /not allowed/.test(r.error ?? ''), r.error);

r = await page.evaluate(async (url) => {
  const talk = document.querySelector('as-talk'), open = (z) => talk.load(JSON.stringify({ type: 'performance', format: 'avatarspec-performance/0.1-draft', cast: { z } }) + '\n' + JSON.stringify({ at: 0, type: 'state.changed', agent: 'z', data: { state: 'idle' } }), url);
  const seen = [];
  for (const z of [{ name: 'Before', kind: 'person' }, { name: 'After', face: 'moods.json' }, { name: 'Later' }]) { await open(z); const f = talk.faces.get('z'); seen.push([f.name, !!f.face, !!f.person].join(' ')); }
  return seen;
}, url);
ok('a face that comes with a later file is shown, and stays', r.join() === 'Before false true,After true false,After true false', r.join(', '));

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
ok('a sound that is not the one named is left out, and the page says so', /didn’t play/.test(r.note) && r.cues === 0);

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
  const { turn, ...data } = await (await fetch('/moods.json')).json(), talk = document.querySelector('as-talk'), script = '<script>try{(opener??parent).ran=origin}catch{}<\/script>';
  window.ran = false;
  const whole = talk.addFace('bad', { ...data, rest: data.rest.replace('</svg>', `${script}</svg>`) }), cut = talk.addFace('worse', { ...data, turn: { ...turn, parts: turn.parts.map((p) => ({ ...p, art: p.art + script })) } });
  await Promise.all([whole.ready, cut.ready]);
  return { src: [...whole.images.values(), ...cut.parts.map((p) => p.img)].map((i) => i.src.slice(0, 19)), ran: window.ran };
});
ok('face pictures belong to no site', shown.src.length > 20 && shown.src.every((s) => s === 'data:image/svg+xml,') && shown.ran === false);

// A live voice that begins while a file is still loading: it is kept, and the file plays after it.
const early = await browser.newPage();
await early.goto(url);
await early.waitForFunction(() => customElements.get('as-talk'));
r = await early.evaluate(async (url) => {
  const talk = document.querySelector('as-talk'), c = new AudioContext(), tone = new OscillatorNode(c), into = new MediaStreamAudioDestinationNode(c), pause = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
  tone.connect(into);
  tone.start();
  const file = [{ type: 'performance', format: 'avatarspec-performance/0.1-draft', cast: { a: { name: 'A', face: 'slow.json' } } }, { at: 0, type: 'voice.start', agent: 'a', data: { utterance: 'u', text: 'From the file.' } }, { at: 900, type: 'voice.end', agent: 'a', data: { utterance: 'u', reason: 'completed' } }];
  const loading = talk.load(file.map((l) => JSON.stringify(l)).join('\n'), url);
  await pause(300);
  const voice = await talk.listen('a', into.stream, { text: 'Live.' }), soon = !talk.script?.utterances.has('u');
  await loading;
  const at = talk.time;
  await pause(500);
  const kept = talk.live.utterances.has(voice.utterance) && talk.hearing !== null, runs = talk.time > at + 300;
  voice.end();
  const saved = await talk.save();
  await talk.play();
  await pause(400);
  const r = { soon, kept, runs, saved: saved.includes('"Live."') && saved.includes('"name":"A"'), then: talk.playing && talk.live.utterances.has('u') && !talk.live.utterances.has(voice.utterance) };
  talk.stop();
  return r;
}, url);
ok('a live voice that begins while a file loads is kept, and the file plays after it', Object.values(r).every(Boolean), JSON.stringify(r));

// Room for the faces while a page's file loads, and none left behind when it fails.
r = await early.evaluate(async () => {
  const talk = document.createElement('as-talk'), height = () => Math.round(talk.stage.getBoundingClientRect().height);
  document.body.append(talk);
  talk.setAttribute('src', '/slow.ndjson');
  const before = height();
  await talk.ready;
  const after = height();
  talk.remove();
  const broken = document.createElement('as-talk');
  document.body.append(broken);
  broken.setAttribute('src', '/nowhere.ndjson');
  await broken.ready.catch(() => {});
  await new Promise(requestAnimationFrame);
  return { before, after, broken: Math.round(broken.stage.getBoundingClientRect().height), note: broken.note.textContent };
});
ok('the page does not jump when the faces arrive', r.before > 100 && Math.abs(r.after - r.before) <= 4, `${r.before} px, then ${r.after} px`);
ok('a file that is not there leaves no gap, and the page says so', r.broken === 0 && r.note === 'This conversation didn’t load.', r.note);

r = await waited;
ok('a server that never answers is given up on, and the rest plays', r.played === 1 && /didn’t play/.test(r.note) && r.ms > 25_000 && r.ms < 40_000, `${Math.round(r.ms / 1000)} s`);

await browser.close();
server.closeAllConnections();
server.close();

const local = await serve(), bad = await fetch(`${local.url}/%zz`), good = await fetch(`${local.url}/README.md`);
ok('the local server answers a broken address and carries on', bad.status === 400 && good.status === 200);
local.close();
if (failed) { console.log(`${failed} failed`); process.exitCode = 1; }
