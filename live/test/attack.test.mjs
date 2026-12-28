// Tries to break the limits through the real door: sockets to a real server, with a stand-in provider.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { WebSocket } from 'ws';
import { LIMITS } from '../limits.mjs';
import { MemoryLedger } from '../ledger.mjs';
import { fakeProvider } from '../fake.mjs';
import { liveServer, network, vercelAddress, visitorId } from '../server.mjs';

const PAGE = 'https://page.example', SECRET = 'a test secret that is long enough';
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const until = async (f, what, ms = 4000) => { for (const end = Date.now() + ms; !f();) { if (Date.now() > end) assert.fail(`never: ${what}`); await wait(5); } };

async function start(t, { limits = {}, provider = fakeProvider(), ...rest } = {}) {
  const all = { ...LIMITS, modes: ['text', 'voice'], ...limits }, ledger = rest.ledger ?? new MemoryLedger(all), logs = [];
  const server = liveServer({ limits: all, ledger, provider, origins: [PAGE], secret: SECRET, address: (req) => req.headers['x-test-address'] ?? '192.0.2.1', log: (l) => logs.push(l), ...rest });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  t.after(() => server.stop());
  const { port } = server.address();
  const connect = (address = '192.0.2.1', { origin = PAGE, path = '/talk' } = {}) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, { origin, headers: { 'x-test-address': address } });
    const c = { ws, got: [], sound: 0, late: 0, cut: null, refused: null, say: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)) };
    ws.on('message', (d, binary) => {
      if (binary) { c.sound += (d.length - 4) / 2; if (d.readUInt32LE(0) === c.cut) c.late++; return; }
      const m = JSON.parse(d); c.got.push(m); if (m.type === 'cut') c.cut = m.n;
    });
    ws.on('error', (e) => { c.refused = /(\d{3})/.exec(e.message)?.[1] ?? e.message; });
    c.opened = new Promise((ok) => { ws.on('open', ok); ws.on('close', ok); });
    c.find = (type) => c.got.find((m) => m.type === type);
    c.bye = async (ms) => { await until(() => c.find('bye') || c.refused, 'an ending', ms); return c.find('bye')?.reason ?? c.refused; };
    c.begin = async (mode = 'voice') => { await c.opened; if (!c.refused) c.say({ type: 'start', mode }); await until(() => c.find('ready') || c.find('bye') || c.refused, 'an answer to start'); return c; };
    return c;
  };
  return { ledger, provider, logs, connect, port };
}

const mic = (ms, loud = true) => { const b = Buffer.alloc((LIMITS.soundRate * ms / 1000) * 2); if (loud) for (let i = 0; i < b.length; i += 2) b.writeInt16LE(Math.round(6000 * Math.sin(i / 20)), i); return b; };
/** Holds the button and talks, at the speed a microphone makes sound. */
const hold = async (c, ms) => { c.say({ type: 'talk', on: true }); for (let i = 0; i < ms; i += 20) { c.ws.send(mic(20)); await wait(20); } c.say({ type: 'talk', on: false }); };
const ask = (c, text = 'hello?') => c.say({ type: 'type', text });
const says = (c) => c.got.filter((m) => m.type === 'say').length;

// Each test has its own server, and most of its time is waiting: they run side by side.
describe('the live service', { concurrency: 8 }, () => {
test('a talk: it hears you, answers with timings, and stops when you cut in', async (t) => {
  const s = await start(t), c = await s.connect().begin();
  await wait(400);
  assert.equal(says(c), 0, 'it speaks only when asked');
  await hold(c, 400);
  await until(() => c.sound > 12_000, 'half a second of sound');
  assert.equal(c.find('say').timing, true);
  assert.ok(c.find('cues').cues.some((q) => q.viseme));
  c.say({ type: 'talk', on: true });
  await until(() => c.find('cut'), 'a cut');
  c.say({ type: 'heard', n: 1, ms: 420, done: false });
  await wait(400);
  c.say({ type: 'talk', on: false });
  await until(() => says(c) === 2, 'a second answer');
  assert.deepEqual(s.provider.lastCut, { id: 'fake-1', heard: 420 });
  assert.equal(c.late, 0, 'sound for the cut answer arrived after the cut');
  c.say({ type: 'stop' });
  assert.equal(await c.bye(), 'stopped');
  assert.equal(s.provider.lines, 0);
});

test('a provider that keeps talking after a cut is not passed on', async (t) => {
  const s = await start(t, { provider: fakeProvider({ fault: 'late-sound' }) }), c = await s.connect().begin();
  ask(c);
  await until(() => c.sound > 5000, 'sound');
  c.say({ type: 'talk', on: true });
  await until(() => c.find('cut'), 'a cut');
  await wait(300);
  assert.equal(c.late, 0);
});

test('other pages, other addresses and plain requests are turned away', async (t) => {
  const s = await start(t);
  for (const [options, code] of [[{ origin: 'https://evil.example' }, '403'], [{ origin: undefined }, '403'], [{ origin: `${PAGE}.evil.example` }, '403'], [{ origin: 'null' }, '403'], [{ path: '/talk?x=1' }, '404'], [{ path: '/' }, '404']]) {
    const c = s.connect('192.0.2.1', options);
    if (options.origin === undefined && 'origin' in options) { c.ws.terminate(); const code2 = await new Promise((ok) => { const r = request({ port: s.port, path: '/talk', headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': 13, 'sec-websocket-key': 'AAAAAAAAAAAAAAAAAAAAAA==' } }, (res) => ok(String(res.statusCode))); r.end(); }); assert.equal(code2, code); continue; }
    await c.opened;
    assert.equal(c.refused, code, JSON.stringify(options));
  }
  assert.equal(s.ledger.open, 0);
});

test('a visitor gets two talks a day, however they come back', async (t) => {
  const s = await start(t);
  for (let i = 0; i < 2; i++) {
    const c = await s.connect('2001:db8:1:2::1').begin(); assert.ok(c.find('ready'));
    assert.equal(await (await s.connect('2001:db8:1:2::2').begin()).bye(), 'already', 'one at a time');
    c.say({ type: 'stop' }); await c.bye(); await until(() => s.ledger.open === 0, 'the place to come free');
  }
  assert.equal(await (await s.connect('2001:db8:1:2:ffff::9').begin()).bye(), 'visitor'); // another address in the same home
  assert.ok((await s.connect('2001:db8:1:3::1').begin()).find('ready'));
});

test('one network: a fourth typed session and a second voice session are refused, even all at one moment', async (t) => {
  const s = await start(t), open = (mode, n) => Array.from({ length: n }, () => s.connect('192.0.2.9').begin(mode)), all = await Promise.all([...open('text', 4), ...open('voice', 2)]);
  const reasons = all.map((c) => c.find('bye')?.reason ?? 'in');
  assert.deepEqual([reasons.slice(0, 4).sort(), reasons.slice(4).sort()], [['already', 'in', 'in', 'in'], ['already', 'in']]);
});

test('starting many at once from many places never passes the site-wide number', async (t) => {
  const s = await start(t), all = await Promise.all(Array.from({ length: 40 }, (_, i) => s.connect(`198.51.100.${i}`).begin()));
  assert.equal(all.filter((c) => c.find('ready')).length, LIMITS.atOnce.voice);
  assert.equal(all.filter((c) => c.find('bye')?.reason === 'busy').length, 40 - LIMITS.atOnce.voice);
  assert.equal(s.provider.lines, LIMITS.atOnce.voice);
});

test('the day never costs more than its limit, however many try', async (t) => {
  const limits = { day: 500_000, portions: 1, atOnce: { voice: 1000, text: 10 }, perVisitor: { voice: 1000, text: 5 } };
  const s = await start(t, { limits }), all = await Promise.all(Array.from({ length: 60 }, (_, i) => s.connect(`203.0.113.${i}`).begin()));
  const worst = s.provider.worstCase('voice', LIMITS), fits = Math.floor(500_000 / worst);
  assert.equal(all.filter((c) => c.find('ready')).length, fits);
  assert.ok(all.filter((c) => c.find('bye')).every((c) => c.find('bye').reason === 'budget'));
  assert.ok(s.ledger.spent <= 500_000);
});

test('money that was not used goes back, and quick visits cannot use up the day', async (t) => {
  const s = await start(t, { limits: { perVisitor: { voice: 1000, text: 5 } } });
  for (let i = 0; i < 30; i++) { const c = await s.connect().begin(); c.ws.close(); await until(() => s.ledger.open === 0, 'the session to end'); }
  assert.equal(s.ledger.spent, 0, 'nobody asked anything');
});

test('leaving while the provider is still opening leaves nothing behind', async (t) => {
  const provider = fakeProvider(), open = provider.open.bind(provider);
  provider.open = async (o) => { await wait(150); return open(o); };
  const s = await start(t, { provider }), c = s.connect();
  await c.opened;
  c.say({ type: 'start', mode: 'voice' });
  await wait(40);
  c.ws.terminate();
  await wait(300);
  assert.equal(provider.lines, 0);
  assert.equal(s.ledger.open, 0);
});

test('the server ends a session on its own clock, and when nobody speaks', async (t) => {
  const s = await start(t, { limits: { sessionMs: { voice: 600, text: 600 }, windDownMs: 300 }, provider: fakeProvider({ fault: 'never-stops' }) });
  const c = await s.connect().begin();
  ask(c);
  assert.equal(await c.bye(), 'time');
  assert.ok(c.find('say') && c.find('ending'), 'it warns first');
  const last = await s.connect('192.0.2.5').begin();
  await until(() => last.find('ending'), 'a warning');
  ask(last);
  assert.equal(await last.bye(), 'time');
  assert.equal(last.find('state'), undefined, 'no new question near the end');
  const q = await start(t, { limits: { firstMs: { voice: 100, text: 100 } } });
  assert.equal(await (await q.connect().begin('text')).bye(), 'quiet');
  assert.equal(s.provider.lines + q.provider.lines, 0);
});

test('an answer still playing in the browser is not silence', async (t) => {
  const s = await start(t, { limits: { quietMs: { voice: 300, text: 300 } }, provider: fakeProvider({ speed: 20, thinkMs: 20 }) }), c = await s.connect().begin();
  ask(c);
  await until(() => c.find('said'), 'the whole answer sent');
  await wait(800);
  assert.equal(c.find('bye'), undefined);
  c.say({ type: 'talk', on: true }); c.say({ type: 'talk', on: false }); // a tap stops it, and now it is silence
  assert.equal(await c.bye(), 'quiet');
});

test('an endless answer is cut off at the longest answer', async (t) => {
  const s = await start(t, { limits: { answerMs: 1000 }, provider: fakeProvider({ fault: 'never-stops', speed: 20 }) }), c = await s.connect().begin();
  ask(c);
  await until(() => c.find('said'), 'an end');
  await wait(200);
  assert.equal(c.sound, LIMITS.soundRate);
});

test('messages a page would never send end the session', async (t) => {
  const s = await start(t, { limits: { atOnce: { voice: 100, text: 100 }, perVisitor: { voice: 100, text: 100 } }, connections: 100 });
  const bad = {
    'not JSON': '{', 'a list': '[]', 'null': 'null', 'no such type': { type: 'instructions', text: 'x' }, 'a second start': { type: 'start', mode: 'voice' },
    'a model name': { type: 'session.update', session: { model: 'dear' } }, 'text that is not text': { type: 'type', text: { a: 1 } }, 'long text': { type: 'type', text: 'x'.repeat(301) },
    'empty text': { type: 'type', text: '  ' }, 'talk without yes or no': { type: 'talk', on: 1 }, 'heard a negative time': { type: 'heard', n: 1, ms: -1 }, 'heard no number': { type: 'heard', n: '1', ms: 1 },
  };
  let from = 0;
  const place = () => `198.51.100.${++from}`;
  for (const [name, m] of Object.entries(bad)) { const c = await s.connect(place()).begin(); c.say(m); assert.equal(await c.bye(), 'misuse', name); }
  for (const mode of ['admin', '__proto__', null, ['voice']]) { const c = s.connect(); await c.opened; c.say({ type: 'start', mode }); assert.equal(await c.bye(), 'misuse', String(mode)); }
  const empty = await s.connect(place()).begin(); empty.say({ type: 'talk', on: true }); empty.ws.send(Buffer.alloc(0)); assert.equal(await empty.bye(), 'misuse');
  const tiny = await s.connect(place()).begin(); tiny.say({ type: 'talk', on: true }); for (let i = 0; i <= LIMITS.sounds; i++) tiny.ws.send(Buffer.alloc(2)); assert.equal(await tiny.bye(), 'misuse');
  const early = s.connect(); await early.opened; early.ws.send(mic(20)); assert.equal(await early.bye(), 'misuse');
  const odd = await s.connect(place()).begin(); odd.ws.send(Buffer.alloc(3)); assert.equal(await odd.bye(), 'misuse');
  const text = await s.connect(place()).begin('text'); text.ws.send(mic(20)); assert.equal(await text.bye(), 'misuse');
  const held = await s.connect(place()).begin('text'); held.say({ type: 'talk', on: true }); assert.equal(await held.bye(), 'misuse');
  const big = await s.connect(place()).begin(); big.ws.send(Buffer.alloc(LIMITS.message + 2)); await until(() => big.ws.readyState === 3, 'a close');
  await until(() => s.provider.lines === 0, 'every line closed');
});

test('floods: sound faster than a microphone, too many messages, too many questions', async (t) => {
  const s = await start(t, { limits: { perVisitor: { voice: 100, text: 100 } } });
  const fast = await s.connect().begin();
  fast.say({ type: 'talk', on: true });
  for (let i = 0; i < 60; i++) fast.ws.send(mic(100)); // six seconds at once, in few enough messages
  assert.equal(await fast.bye(), 'misuse');
  const chatty = await s.connect('192.0.2.2').begin();
  for (let i = 0; i < 50; i++) chatty.say({ type: 'heard', n: 99, ms: 1 });
  assert.equal(await chatty.bye(), 'misuse');
  for (const mode of ['text', 'voice']) {
    const typist = await s.connect('192.0.2.3').begin(mode);
    for (let i = 0; i < LIMITS.answers[mode] + 1; i++) { ask(typist, `question ${i}`); await wait(60); }
    assert.equal(await typist.bye(), 'answers');
    await until(() => s.ledger.open === 0 || mode === 'voice', 'the place to come free');
  }
});

test('connections that never start, and too many from one place', async (t) => {
  const s = await start(t, { limits: { startMs: 600 } }), many = Array.from({ length: 12 }, () => s.connect());
  await Promise.all(many.map((c) => c.opened));
  assert.equal(many.filter((c) => c.refused === '429').length, 6);
  for (const c of many.filter((x) => !x.refused)) assert.equal(await c.bye(), 'slow');
  await until(() => many.every((c) => c.ws.readyState === 3), 'all closed');
  const again = s.connect(); await again.opened; assert.equal(again.refused, null, 'the places came free');
});

test('the off switch ends running talks and refuses new ones', async (t) => {
  const s = await start(t, { limits: { checkMs: 50 } }), c = await s.connect().begin();
  s.ledger.on = false;
  assert.equal(await c.bye(1000), 'off');
  assert.equal(await (await s.connect('192.0.2.9').begin()).bye(), 'off');
  const res = await fetch(`http://127.0.0.1:${s.port}/status`, { headers: { origin: 'https://evil.example' } });
  assert.deepEqual([res.headers.get('access-control-allow-origin'), res.headers.get('vary')], [PAGE, null], 'the same for every caller');
  assert.equal((await res.json()).open, false);
});

test('money that runs out in the middle of an answer ends it and closes the service', async (t) => {
  const s = await start(t, { provider: fakeProvider({ fault: 'money-runs-out' }) }), c = await s.connect().begin();
  assert.ok(c.find('ready'));
  ask(c);
  assert.equal(await c.bye(), 'provider');
  assert.ok(c.sound > 0);
  assert.equal(await (await s.connect('192.0.2.7').begin()).bye(), 'provider');
  assert.equal(s.provider.lines, 0);
});

test('the day is spent: the talk ends, nobody else gets in, and the page is told it is resting', async (t) => {
  const s = await start(t, { provider: fakeProvider({ fault: 'day-is-spent' }) }), c = await s.connect().begin(), shut = s.ledger.shut.bind(s.ledger), slept = [];
  s.ledger.shut = (...a) => { slept.push(a); return shut(...a); };
  ask(c);
  assert.equal(await c.bye(), 'resting');
  assert.equal(await (await s.connect('192.0.2.7').begin()).bye(), 'resting');
  assert.deepEqual(slept, [[86_400_000, 'resting']], 'a day at most, whatever a provider says');
  await s.ledger.shut();
  assert.equal(await s.ledger.closed(), 'resting', 'a shorter one changes nothing');
  assert.equal(s.provider.lines, 0);
});

test('a provider that refuses, breaks, stalls or talks nonsense', async (t) => {
  for (const fault of ['refuse', 'no-money']) { const s = await start(t, { provider: fakeProvider({ fault }) }); assert.equal(await (await s.connect().begin()).bye(), 'provider'); assert.equal(await s.ledger.closed(), 'provider'); assert.equal(s.ledger.spent, 0); }
  const dies = await start(t, { provider: fakeProvider({ fault: 'dies' }) });
  const d = await dies.connect().begin();
  ask(d);
  assert.equal(await d.bye(), 'provider');
  assert.equal(await dies.ledger.closed(), null, 'one dropped line does not close the service');
  for (const fault of ['stalls', 'nonsense']) { const s = await start(t, { provider: fakeProvider({ fault, speed: 20 }) }), c = await s.connect().begin(); ask(c); await until(() => c.find('said'), `the end of the answer (${fault})`, 5000); assert.equal(c.find('bye'), undefined); }
});

test('asking and leaving at once is paid for', async (t) => {
  const s = await start(t, { limits: { atOnce: { voice: 100, text: 100 }, answers: { voice: 20, text: 12 } } });
  await Promise.all(Array.from({ length: 40 }, async (_, i) => { const c = await s.connect(`198.51.100.${i}`).begin('text'); for (let k = 0; k <= i % 3; k++) ask(c); c.ws.close(); }));
  await until(() => s.provider.lines === 0 && s.ledger.open === 0, 'everybody gone');
  assert.ok(s.provider.work > 0 && s.ledger.spent >= s.provider.work, `${s.provider.work} of work, ${s.ledger.spent} counted`);
});

test('a ledger that hangs is a ledger that is gone', async (t) => {
  const never = () => new Promise(() => {}), limits = { storeMs: 100, checkMs: 50 };
  const s = await start(t, { limits, ledger: { reserve: never, closed: never, settle: never, shut: never } });
  assert.equal(await (await s.connect().begin('text')).bye(1000), 'unavailable');
  assert.equal((await (await fetch(`http://127.0.0.1:${s.port}/status`)).json()).open, false);
  const r = await start(t, { limits }), c = await r.connect().begin('text');
  ask(c);
  r.ledger.closed = never;
  assert.equal(await c.bye(1000), 'unavailable', 'a running talk ends too');
  const slow = fakeProvider();
  slow.open = never;
  assert.equal(await (await (await start(t, { limits: { openMs: 100 }, provider: slow })).connect().begin('text')).bye(1000), 'slow');
});

test('one visitor cannot close the service: a refused question, or a provider with no room', async (t) => {
  const s = await start(t, { provider: fakeProvider({ fault: 'moderated' }) }), c = await s.connect().begin('text');
  ask(c, 'something rude');
  await until(() => c.find('declined'), 'a refusal');
  await wait(50);
  assert.equal(c.find('bye'), undefined, 'the talk goes on');
  assert.equal(await s.ledger.closed(), null);
  const full = await start(t, { provider: fakeProvider({ fault: 'full' }) });
  assert.equal(await (await full.connect().begin('text')).bye(), 'busy');
  assert.equal(await full.ledger.closed(), null);
});

test('an address must be exactly one address, from the one header we believe', async (t) => {
  assert.equal(vercelAddress({ headers: { 'x-forwarded-for': '192.0.2.1', 'x-real-ip': '192.0.2.1' } }), undefined);
  const s = await start(t);
  for (const bad of ['me', '192.0.2.1, 192.0.2.2', '192.0.2', ' ']) { const c = s.connect(bad); await c.opened; assert.equal(c.refused, '403', bad); }
});

test('silent typed sessions cannot keep others out', async (t) => {
  const s = await start(t, { limits: { firstMs: { voice: 800, text: 800 } } }), hogs = await Promise.all(Array.from({ length: LIMITS.atOnce.text }, (_, i) => s.connect(`203.0.113.${i}`).begin('text')));
  assert.equal(await (await s.connect().begin('text')).bye(), 'busy');
  for (const c of hogs) assert.equal(await c.bye(3000), 'quiet');
  assert.ok((await s.connect().begin('text')).find('ready'));
});

test('a voice session must begin a question soon, and taps buy no time', async (t) => {
  const s = await start(t, { limits: { firstMs: { voice: 500, text: 500 } } }), silent = await s.connect('192.0.2.7').begin(), tapper = await s.connect('192.0.2.8').begin(), real = await s.connect('192.0.2.9').begin();
  const asking = hold(real, 900); // begun in time, finished after it
  const taps = setInterval(() => { if (tapper.ws.readyState === WebSocket.OPEN) { tapper.say({ type: 'talk', on: true }); tapper.say({ type: 'talk', on: false }); } }, 150);
  t.after(() => clearInterval(taps));
  assert.equal(await silent.bye(2000), 'quiet');
  assert.equal(await tapper.bye(2000), 'quiet');
  await asking;
  await until(() => real.sound > 0, 'an answer');
  assert.equal(real.find('bye'), undefined);
});

test('no ledger, no session', async (t) => {
  const broken = { reserve: async () => { throw new Error('gone'); }, closed: async () => null, settle: async () => {}, shut: async () => {} };
  let opened = 0;
  const provider = fakeProvider(), open = provider.open.bind(provider);
  provider.open = (o) => { opened++; return open(o); };
  const s = await start(t, { ledger: broken, provider });
  assert.equal(await (await s.connect().begin()).bye(), 'unavailable');
  assert.equal(opened, 0);
});

test('logs hold no words, sound or addresses', async (t) => {
  const s = await start(t), c = await s.connect('198.51.100.77').begin('text');
  ask(c, 'my private question');
  await wait(50);
  c.say({ type: 'stop' });
  await c.bye();
  assert.deepEqual(Object.keys(s.logs[0]).sort(), ['answers', 'asked', 'cost', 'mode', 'reason', 'seconds']);
  assert.doesNotMatch(JSON.stringify(s.logs), /private|198\.51/);
});

test('visitor names', () => {
  assert.equal(network('::ffff:192.0.2.1'), '192.0.2.1');
  assert.equal(network('2001:db8:1:2:3:4:5:6'), network('2001:0db8:1:2::ff'));
  assert.notEqual(network('2001:db8:1:3::1'), network('2001:db8:1:2::1'));
  assert.notEqual(visitorId('192.0.2.1', SECRET, '2026-01-01'), visitorId('192.0.2.1', SECRET, '2026-01-02'));
});

test('a session that never reports back keeps its cost and gives its place back', async () => {
  let now = Date.UTC(2026, 0, 1, 12);
  const ledger = new MemoryLedger({ ...LIMITS, atOnce: { voice: 1, text: 1 } }, { now: () => now }), ask = (visitor) => ledger.reserve({ mode: 'voice', visitor, cost: 1000 });
  assert.ok((await ask('a')).ok);
  assert.equal((await ask('b')).reason, 'busy');
  now += LIMITS.sessionMs.voice + 60_001;
  assert.ok((await ask('b')).ok);
  assert.equal(ledger.spent, 2000);
});

test('the money comes free through the day, and what was not used carries on', async () => {
  let now = Date.UTC(2026, 0, 1), who = 0;
  const limits = { ...LIMITS, day: 6000, portions: 6, atOnce: { voice: 100, text: 100 } }, ledger = new MemoryLedger(limits, { now: () => now });
  const fits = async () => { let n = 0; while ((await ledger.reserve({ mode: 'text', visitor: `v${++who}`, cost: 500 })).ok) n++; return n; };
  assert.equal(await fits(), 2, 'a sixth of the day');
  now += 3.9 * 3_600_000; assert.equal(await fits(), 0);
  now += 8.2 * 3_600_000; assert.equal(await fits(), 6, 'four sixths, less what is spent');
  now += 11 * 3_600_000; assert.equal(await fits(), 4);
  now += 3_600_000; assert.equal(await fits(), 2, 'a new day');
});

test('asking and cutting in as fast as possible never passes what was reserved', async (t) => {
  const s = await start(t, { provider: fakeProvider({ thinkMs: 0 }) }), c = await s.connect().begin('text');
  for (let i = 0; !c.find('bye') && i < 30; i++) { ask(c); await wait(60); }
  assert.equal(await c.bye(), 'answers');
  await until(() => s.ledger.open === 0, 'the session to settle');
  assert.equal(s.provider.answers, LIMITS.answers.text);
  assert.ok(s.ledger.spent <= s.provider.worstCase('text', LIMITS), `${s.ledger.spent}`);
});

test('holding, letting go and cutting in as fast as it goes: what a voice talk can cost', async (t) => {
  const s = await start(t, { provider: fakeProvider({ thinkMs: 0, speed: 50 }) }), c = await s.connect().begin();
  for (let i = 0; !c.find('bye') && i < 60; i++) { c.say({ type: 'talk', on: true }); await wait(LIMITS.tapMs + 10); c.say({ type: 'talk', on: false }); await wait(20); }
  assert.equal(await c.bye(), 'answers');
  await until(() => s.ledger.open === 0, 'the session to settle');
  const worst = s.provider.worstCase('voice', LIMITS);
  t.diagnostic(`${s.provider.answers} answers cost $${(s.ledger.spent / 1e6).toFixed(3)}; reserved $${(worst / 1e6).toFixed(3)}`);
  assert.equal(s.provider.answers, LIMITS.answers.voice);
  assert.ok(s.ledger.spent <= worst);
});

test('a script that holds every voice place leaves typing open, and must keep finding new addresses', async (t) => {
  const s = await start(t, { limits: { firstMs: { voice: 600, text: 5000 } } });
  let addresses = 0;
  for (let round = 0; round < 4; round++) {
    const hogs = await Promise.all([0, 1, 2].map((i) => s.connect(`203.0.113.${Math.floor(round / 2) * 3 + i}`).begin()));
    addresses = (Math.floor(round / 2) + 1) * 3;
    assert.ok(hogs.every((c) => c.find('ready')));
    const real = `198.51.100.${round}`;
    assert.equal(await (await s.connect(real).begin()).bye(), 'busy');
    assert.ok((await s.connect(real).begin('text')).find('ready'), 'typing still works');
    for (const c of hogs) assert.equal(await c.bye(), 'quiet', 'and a silent one is put out');
  }
  assert.equal(await (await s.connect('203.0.113.0').begin()).bye(), 'visitor', 'each address is good for two');
  assert.equal(addresses, 6);
  assert.equal(s.provider.answers, 0);
});

test('a script that spends as much as it can gets one step of the money, not the day', async () => {
  let now = Date.UTC(2026, 0, 1);
  const ledger = new MemoryLedger(LIMITS, { now: () => now }), cost = fakeProvider().worstCase('text', LIMITS), step = LIMITS.day / LIMITS.portions;
  let who = 0;
  const burn = async () => { for (;;) { const got = await ledger.reserve({ mode: 'text', visitor: `a${Math.floor(who / LIMITS.perVisitor.text)}`, cost }); if (!got.ok) return got.reason; who++; await ledger.settle(got.id, cost); } };
  assert.equal(await burn(), 'budget');
  assert.ok(ledger.spent <= step);
  now += 4 * 3_600_000;
  assert.ok((await ledger.reserve({ mode: 'text', visitor: 'real', cost })).ok, 'four hours later the next step is free');
});

test('a provider that ignores a stop is cut off at what was reserved', async (t) => {
  const s = await start(t, { provider: fakeProvider({ fault: 'deaf', speed: 100, thinkMs: 0 }), limits: { answers: { voice: 2, text: 2 } } }), c = await s.connect().begin('text');
  ask(c);
  await until(() => c.find('say'), 'an answer');
  ask(c);
  assert.equal(await c.bye(8000), 'budget');
  await until(() => s.ledger.open === 0, 'the session to settle');
  assert.ok(s.ledger.spent < s.provider.worstCase('text', { ...LIMITS, answers: { text: 2 } }) + 5000);
});

test('answers nobody asked for are not passed on', async (t) => {
  const s = await start(t, { provider: fakeProvider({ fault: 'chatty', speed: 50 }) }), c = await s.connect().begin('text');
  ask(c);
  await until(() => c.find('said'), 'the answer');
  await wait(400);
  assert.equal(says(c), 1);
});

test('a tap stops the answer without asking anything, and a button held for ever lets go', async (t) => {
  const s = await start(t, { limits: { holdMs: 400 } }), c = await s.connect().begin();
  ask(c);
  await until(() => c.sound > 5000, 'sound');
  c.say({ type: 'talk', on: true });
  await wait(50);
  c.say({ type: 'talk', on: false });
  await until(() => c.find('cut'), 'a cut');
  await wait(500);
  assert.equal(says(c), 1);
  c.say({ type: 'talk', on: true });
  await until(() => says(c) === 2, 'an answer though the button never came up');
});

test('somebody typing can cut in too', async (t) => {
  const s = await start(t), c = await s.connect().begin('text');
  c.say({ type: 'cut' }); // nothing to stop
  ask(c);
  await until(() => c.sound > 5000, 'sound');
  c.say({ type: 'cut' });
  c.say({ type: 'heard', n: 1, ms: 200, done: false });
  await until(() => c.find('cut'), 'a cut');
  await wait(200);
  assert.deepEqual([s.provider.lastCut.heard, says(c), c.late], [200, 1, 0]);
});

test('voice can be left out altogether', async (t) => {
  const s = await start(t, { limits: { modes: LIMITS.modes } }); // as it ships
  assert.equal(await (await s.connect().begin('voice')).bye(), 'misuse');
  assert.ok((await s.connect('192.0.2.8').begin('text')).find('ready'));
});

});
