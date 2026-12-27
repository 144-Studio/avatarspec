// Lets minds outside this program drive bodies in the courtyard, on this computer only, and saves what happened as a
// performance file. For local use; it is not part of the site.
//
//   node tools/worlds/bridge.mjs --minds nova,moss [--scene lever] [--seconds 60] [--port 8145] [--headtts <checkout>]
//
// The clock starts once every mind has asked for news, so a slow starter misses nothing. Each body has its own key, which
// dies with the program; the keys are in .temp/bridge.json, for tools/worlds/mind.mjs to read. A mind can also speak HTTP:
//   GET  /mind/nova?wait=20   who is where, what it may do now, what it noticed, how its actions went (waits for news, up to 25 s)
//   GET  /mind/nova/stream    the same, one connection that stays open: a line of JSON for every piece of news
//   POST /mind/nova           {"offer":"go-to:spot:tree"} or {"verb":"look-at","target":"agent:echo"}
// both with the header  Authorization: Bearer <key>  and, to post,  Content-Type: application/json
// With --headtts, a local HeadTTS checkout, what a mind says is spoken and recorded; without it, it is only written.
// Everyone else follows the scene's script. A mind that goes quiet stops nothing: its body keeps standing, blinking
// and looking. Watch the result at /demo/worlds/?show=live once it has been saved.

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { around, bridged, cleanIntent, scripted } from '../../demo/worlds/runtime/minds.js';
import { createRecorder } from '../../demo/worlds/runtime/performance.js';
import { STEP, createWorld } from '../../demo/worlds/runtime/world.js';
import { COURTYARD, LEVER } from '../../demo/worlds/stages/block/place.js';
import * as walk from './scripts/courtyard-walk.mjs';
import * as lever from './scripts/lever-live.mjs';
import { startVoice } from './speech.mjs';

const LIMIT = 4096; // bytes in one request
const KEEP = 200; // unread messages per mind; the oldest go first

/** One mind's mailbox: the world writes to it, the mind reads it over HTTP. */
function mailbox(clock) {
  const channel = { queue: [], waiting: null, onmessage: null, stream: null };
  channel.send = (message) => {
    channel.queue.push({ ...message, time: clock() }); // when it happened, not when it was read
    if (channel.stream) { for (const m of channel.queue.splice(0)) channel.stream(m); return; }
    if (channel.queue.length > KEEP) channel.queue.shift();
    channel.waiting?.();
  };
  channel.read = (ms) => new Promise((done) => {
    channel.waiting?.(); // a newer reader takes over from an older one
    const finish = () => { clearTimeout(timer); channel.waiting = null; done(channel.queue.splice(0)); };
    const timer = setTimeout(finish, channel.queue.length ? 0 : ms);
    channel.waiting = finish;
  });
  return channel;
}

export async function startBridge({ minds: driven, seconds = 60, port = 0, place = COURTYARD, script = walk, speak = null } = {}) {
  for (const id of driven) if (!script.CAST.some((c) => c.id === id)) throw new Error(`nobody is called ${id}; choose from ${script.CAST.map((c) => c.id).join(', ')}`);
  const recorder = createRecorder({ header: { id: 'live', place: place.id, durationMs: seconds * 1000, made: 'recorded', cast: Object.fromEntries(script.CAST.map(({ id: agent, name, form }) => [agent, { name, ...(form ? { form } : {}) }])) } });
  const said = new Map(Object.values(script.VOICES || {}).map((v) => [`${v.agent} ${v.text}`, v])); // how each line sounds, once it has been spoken
  const world = createWorld(place, { onEvent: recorder.event, voice: (agent, text) => said.get(`${agent} ${text}`) || null });
  const now = () => Number(world.time.toFixed(1));
  for (const { id, ...at } of script.CAST) world.addBody(id, at);
  recorder.event({ at: 0, type: 'scene.note', data: { text: `Decided live: ${driven.map((id) => world.bodies.get(id).name).join(', ')}. Everyone else follows a script.` } });
  recorder.sample(world);

  const boxes = new Map(driven.map((id) => [id, mailbox(now)]));
  const keys = new Map(driven.map((id) => [id, randomBytes(24).toString('base64url')]));
  const minds = new Map(script.CAST.map(({ id }) => [id, boxes.has(id) ? bridged(boxes.get(id)) : scripted(script.MINDS[id])]));

  const speaking = new Set(); // whose next line is being made
  const quiet = new Set(driven); // minds that have not asked for news yet
  let begin;
  const everyoneHere = new Promise((ok) => { begin = ok; });
  const allowed = (req, id) => {
    const key = keys.get(id);
    const given = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer /, ''));
    return Boolean(key) && given.length === key.length && timingSafeEqual(given, Buffer.from(key));
  };
  const server = createServer((req, res) => {
    const answer = (status, body) => { if (!res.writableEnded) res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).end(JSON.stringify(body)); };
    const here = server.address()?.port;
    // A web page can reach this computer's ports. No page is a mind: refuse other names for this address, and any browser.
    if (![`127.0.0.1:${here}`, `localhost:${here}`].includes(req.headers.host) || req.headers.origin) return answer(403, { error: 'local programs only' });
    const url = new URL(req.url, 'http://127.0.0.1');
    const id = /^\/mind\/([a-z0-9_-]{1,40})$/.exec(url.pathname.replace(/\/stream$/, ''))?.[1];
    if (!id || !allowed(req, id)) return answer(401, { error: 'wrong body or key' });
    if (req.method === 'GET') {
      if (quiet.delete(id) && !quiet.size) begin();
      const box = boxes.get(id);
      if (url.pathname.endsWith('/stream')) {
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        const write = (message) => res.write(`${JSON.stringify({ time: now(), here: around(world, id), message })}\n`);
        box.stream = write;
        write(null);
        for (const m of box.queue.splice(0)) write(m);
        res.on('close', () => { if (box.stream === write) box.stream = null; });
        return undefined;
      }
      const wait = Math.min(Math.max(Number(url.searchParams.get('wait')) || 0, 0), 25);
      return void boxes.get(id).read(wait * 1000).then((messages) => answer(200, { time: now(), here: around(world, id), messages }));
    }
    if (req.method !== 'POST') return answer(405, { error: 'GET or POST' });
    if (!/^application\/json\b/.test(req.headers['content-type'] || '')) return answer(415, { error: 'send application/json' });
    let text = '';
    req.setEncoding('utf8');
    req.on('data', (part) => {
      text += part;
      if (text.length > LIMIT) { answer(413, { error: 'too long' }); req.destroy(); }
    });
    req.on('end', () => {
      let data;
      try { data = JSON.parse(text); } catch { return answer(400, { error: 'not JSON' }); }
      const intent = cleanIntent(data);
      const send = () => boxes.get(id).onmessage({ type: 'act.intent', data });
      if (speak && intent?.verb === 'say' && intent.args?.text) { // the voice takes a moment, and meanwhile they think
        const text = intent.args.text.trim();
        if (speaking.has(id)) return answer(409, { error: 'one thing at a time: the last line is still being made' });
        speaking.add(id);
        if (world.bodies.get(id).state === 'idle') world.setState(id, 'thinking');
        speak(id, text).then((sound) => said.set(`${id} ${text}`, sound), (error) => console.error(`no voice for ${id}: ${error.message}`)).then(async () => {
          for (let i = 0; i < 100 && [...world.bodies.values()].some((b) => b.speech); i += 1) await new Promise((ok) => { setTimeout(ok, 50); }); // and lets others finish
          speaking.delete(id);
          if (world.bodies.get(id).state === 'thinking') world.setState(id, 'idle');
          send();
        });
        return answer(202, { ok: true });
      }
      const taken = send();
      return taken ? answer(202, { ok: true }) : answer(400, { error: 'not an intent this world understands, or too many at once' });
    });
  });
  await new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', ok); });

  // The world runs on the wall clock, in fixed steps, and never tries to catch up more than a quarter of a second.
  let last;
  let owed = 0;
  let stop;
  let timer;
  const finished = new Promise((done) => { stop = done; });
  const run = () => {
    const now = performance.now();
    owed = Math.min(owed + (now - last) / 1000, 0.25);
    last = now;
    while (owed >= STEP) {
      owed -= STEP;
      for (const [id, mind] of minds) mind.tick(world, id);
      world.step();
      recorder.sample(world);
      if (world.time >= seconds) { stop(); return; }
    }
  };
  let over = false;
  everyoneHere.then(() => { if (over) return; for (const box of boxes.values()) box.stream?.({ type: 'world.open', time: 0, data: {} }); last = performance.now(); timer = setInterval(run, 8); });
  const done = finished.then(() => {
    over = true;
    clearInterval(timer);
    for (const box of boxes.values()) box.waiting?.();
    server.close();
    server.closeAllConnections(); // the open streams too
    return recorder.toString();
  });
  return { url: `http://127.0.0.1:${server.address().port}`, keys, world, done, stop };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
  const here = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'demo', 'worlds', 'performances');
  const scene = arg('scene', 'lever') === 'lever' ? { place: LEVER, script: lever } : { place: COURTYARD, script: walk };
  const engine = arg('headtts') ? await startVoice({ headtts: arg('headtts'), out: here, name: 'live' }) : null;
  const voices = { nova: 'af_heart', moss: 'am_michael', scout: 'am_puck' };
  const bridge = await startBridge({ ...scene, speak: engine && ((id, text) => engine.speak(voices[id] || 'am_puck', text)), minds: arg('minds', 'nova').split(','), seconds: Math.min(Math.max(Number(arg('seconds', '60')) || 60, 5), 600), port: Number(arg('port', '8145')) });
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const card = join(root, '.temp', 'bridge.json');
  mkdirSync(dirname(card), { recursive: true });
  rmSync(card, { force: true });
  writeFileSync(card, JSON.stringify({ url: bridge.url, keys: Object.fromEntries(bridge.keys) }), { mode: 0o600 });
  console.log(`waiting for ${[...bridge.keys.keys()].join(' and ')} at ${bridge.url}`);
  process.once('SIGINT', bridge.stop);
  const late = setTimeout(() => { if (!bridge.world.time) { console.error('nobody came'); bridge.stop(); } }, 180000);
  const text = await bridge.done;
  await engine?.stop();
  clearTimeout(late);
  rmSync(card, { force: true });
  if (!bridge.world.time) process.exit(1);
  const file = join(root, 'demo', 'worlds', 'performances', 'live.ndjson');
  writeFileSync(file, text);
  console.log(`saved ${(text.length / 1024).toFixed(0)} kB; watch it at /demo/worlds/?show=live`);
}
