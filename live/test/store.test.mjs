// The ledger's rules, held against both ledgers, and then what only a store shared by many servers can get wrong.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { deployed } from '../deployed.mjs';
import { fakeProvider } from '../fake.mjs';
import { MemoryLedger } from '../ledger.mjs';
import { LIMITS } from '../limits.mjs';
import { liveServer, remembering } from '../server.mjs';
import { pool, PostgresLedger } from '../store.mjs';
import { postgres } from './postgres.mjs';

const NOON = Date.UTC(2026, 0, 5, 12), HOUR = 3_600_000, wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
let p;
before(async () => { p = await postgres(); });
after(() => p.stop());

const KINDS = {
  memory: async (limits, start) => { let now = start; const ledger = new MemoryLedger(limits, { now: () => now }); return { ledger, set: async (t) => { now = t; }, spent: async () => ledger.spent, open: async () => ledger.open, off: async () => { ledger.on = false; } }; },
  postgres: async (limits, start) => { const s = await p.store(limits, { now: start }); return { ...s, off: () => s.q('update live.service set is_on = false') }; },
};

for (const [kind, make] of Object.entries(KINDS)) {
  describe(`the rules, in ${kind}`, () => {
    const setup = async (limits = {}, start = NOON) => { const s = await make({ ...LIMITS, ...limits }, start); let n = 0; return { ...s, ask: async (visitor, mode = 'text', cost = 1000) => { const id = `s${++n}`, got = await s.ledger.reserve({ id, mode, visitor, cost }); return got.ok ? got.id : got.reason; } }; };

    test('one network: three typed at once, one voice, counted apart', async () => {
      const s = await setup(), all = await Promise.all(Array.from({ length: 4 }, () => s.ask('a')).concat(Array.from({ length: 2 }, () => s.ask('a', 'voice'))));
      assert.deepEqual([all.slice(0, 4), all.slice(4)].map((x) => x.filter((r) => r === 'already').length), [1, 1]);
      assert.equal(await s.open(), 4);
      await s.ledger.settle(all.find((r) => r !== 'already'), 0);
      assert.notEqual(await s.ask('a'), 'already', 'a place that came free');
    });

    test('so many a day for one network, then no more until tomorrow', async () => {
      const s = await setup();
      for (let i = 0; i < LIMITS.perVisitor.text; i++) await s.ledger.settle(await s.ask('a'), 0);
      assert.equal(await s.ask('a'), 'visitor');
      assert.match(await s.ask('a', 'voice'), /^s\d/, 'voice has its own count');
      assert.match(await s.ask('b'), /^s\d/);
      await s.set(NOON + 24 * HOUR);
      assert.match(await s.ask('a'), /^s\d/);
    });

    test('the site has only so many places, and a session that died gives its place back but not its money', async () => {
      const s = await setup({ atOnce: { voice: 1, text: 2 } });
      await s.ask('a'); await s.ask('b');
      assert.equal(await s.ask('c'), 'busy');
      assert.match(await s.ask('c', 'voice'), /^s\d/);
      await s.set(NOON + LIMITS.sessionMs.text + 59_000);
      assert.equal(await s.ask('c'), 'busy');
      await s.set(NOON + LIMITS.sessionMs.text + 60_000);
      assert.match(await s.ask('c'), /^s\d/);
      assert.equal(await s.spent(), 4000);
    });

    test('money: the worst case first, what is left comes back once, and steps through the day', async () => {
      const s = await setup({ day: 6000, portions: 6, atOnce: { voice: 100, text: 100 } }, Date.UTC(2026, 0, 5)), one = await s.ask('a');
      assert.equal(await s.ask('b'), 'budget');
      await s.ledger.settle(one, 400.2);
      assert.equal(await s.spent(), 401);
      await s.ledger.settle(one, 0);
      assert.equal(await s.spent(), 401, 'a second goodbye changes nothing');
      assert.equal(await s.ask('b', 'text', 600), 'budget');
      assert.match(await s.ask('b', 'text', 599), /^s\d/);
      await s.set(Date.UTC(2026, 0, 5, 4) - 1);
      assert.equal(await s.ask('c'), 'budget');
      await s.set(Date.UTC(2026, 0, 5, 4));
      const two = await s.ask('c'); assert.match(two, /^s\d/);
      await s.ledger.settle(two, undefined);
      assert.equal(await s.spent(), 2000, 'an unknown cost is the worst case');
      const three = Date.UTC(2026, 0, 5, 23, 59); await s.set(three);
      const late = await s.ask('d');
      await s.set(three + 120_000);
      await s.ledger.settle(late, 5000);
      assert.equal(await s.spent().then((n) => (kind === 'memory' ? n : n - 7000)), 0, 'it belongs to the day it began');
    });

    test('the switch, and a provider that sent us away', async () => {
      const s = await setup();
      assert.equal(await s.ledger.closed(), null);
      await s.ledger.shut(60_000); await s.ledger.shut(1000);
      assert.equal(await s.ledger.closed(), 'provider');
      assert.equal(await s.ask('a'), 'provider');
      await s.set(NOON + 60_000);
      assert.equal(await s.ledger.closed(), null);
      await s.ledger.shut(1000); await s.ledger.shut(12 * HOUR, 'resting'); await s.ledger.shut(1000);
      assert.deepEqual([await s.ledger.closed(), await s.ask('a')], ['resting', 'resting'], 'the longest one, and why');
      await s.set(NOON + 60_000 + 12 * HOUR);
      assert.equal(await s.ledger.closed(), null);
      await s.ledger.shut(1000);
      assert.equal(await s.ledger.closed(), 'provider', 'the old reason is gone');
      await s.off();
      assert.equal(await s.ledger.closed(), 'off');
      assert.equal(await s.ask('a'), 'off');
    });
  });
}

describe('a store that many servers share', { concurrency: 4 }, () => {
  test('sixty starts at one moment, through six servers: never one place, visit or cent too many', async () => {
    const limits = { ...LIMITS, day: 20_000, portions: 1, atOnce: { voice: 3, text: 10 } }, s = await p.store(limits, { now: NOON }), servers = Array.from({ length: 6 }, () => s.another());
    const go = async (mode, cost, who) => (await Promise.all(Array.from({ length: 60 }, (_, i) => servers[i % 6].reserve({ mode, visitor: who(i), cost })))).filter((r) => r.ok).map((r) => r.id);
    const typed = await go('text', 100, (i) => `v${i}`), voice = await go('voice', 100, (i) => `v${i}`);
    assert.deepEqual([typed.length, voice.length], [10, 3]);
    assert.equal(await s.spent(), 1300);
    await Promise.all([...typed, ...voice].flatMap((id) => [servers[0].settle(id, 50), servers[1].settle(id, 50)])); // each said twice
    assert.equal(await s.spent(), 650);
    assert.equal((await go('text', 100, () => 'one network')).length, 3);
    const poor = await p.store({ ...limits, atOnce: { voice: 100, text: 100 } }, { now: NOON });
    assert.equal((await Promise.all(Array.from({ length: 60 }, (_, i) => poor.ledger.reserve({ mode: 'text', visitor: `v${i}`, cost: 900 })))).filter((r) => r.ok).length, 22);
    assert.equal(await poor.spent(), 19_800);
  });

  test('at midnight, when half the servers are already in the next day, places still count once', async () => {
    for (let round = 0; round < 5; round++) {
      const s = await p.store({ ...LIMITS, day: 1e12, portions: 1 }, { now: NOON }), servers = Array.from({ length: 8 }, () => s.another({ max: 1 }));
      await s.q("create or replace function live.clock() returns timestamptz language sql volatile as $$ select '2026-01-06T00:00:00Z'::timestamptz - (pg_backend_pid() % 2) * interval '1 ms' $$");
      const got = await Promise.all(Array.from({ length: 96 }, (_, i) => servers[i % 8].reserve({ mode: 'text', visitor: `v${i}`, cost: 1 })));
      assert.equal(got.filter((r) => r.ok).length, LIMITS.atOnce.text);
    }
  });

  test('starts, goodbyes and dead sessions all at once never block one another for good', async () => {
    const s = await p.store({ ...LIMITS, sessionMs: { voice: 1, text: 1 }, day: 1e12, portions: 1, atOnce: { voice: 1e6, text: 1e6 } }), servers = Array.from({ length: 6 }, () => s.another());
    await s.q("update live.service set shut_until = '-infinity'");
    const got = await Promise.allSettled(Array.from({ length: 240 }, async (_, i) => { const l = servers[i % 6], r = await l.reserve({ mode: 'text', visitor: `v${i}`, cost: 10 }); await l.closed(); await l.settle(r.id, 1); }));
    assert.deepEqual(got.filter((r) => r.status === 'rejected').map((r) => r.reason.message), []);
    assert.equal(await s.spent(), 240);
  });

  test('asking twice with one id reserves once', async () => {
    const s = await p.store(LIMITS, { now: NOON });
    for (let i = 0; i < 2; i++) assert.deepEqual(await s.ledger.reserve({ id: 'same', mode: 'voice', visitor: 'a', cost: 7 }), { ok: true, id: 'same' });
    assert.deepEqual([await s.spent(), await s.open()], [7, 1]);
  });

  test('by hand: set up, on, off, and on again ends a rest', async () => {
    const env = { ...process.env, DATABASE_URL: `postgres://test@localhost/postgres?host=${encodeURIComponent(p.db.options.host)}` }, run = (what) => execFileSync(process.execPath, [fileURLToPath(new URL('../store.mjs', import.meta.url)), what], { env, encoding: 'utf8' }).trim(), closed = async () => (await p.db.query('select live.closed() as it')).rows[0].it;
    assert.equal(run('setup'), 'The service is off.');
    assert.equal(run('on'), 'The service is on.');
    await p.db.query("select live.shut(3600000, 'resting')");
    assert.equal(await closed(), 'resting');
    run('off'); assert.equal(await closed(), 'off');
    run('on'); assert.equal(await closed(), null);
  });

  test('a new store is switched off, and a limit that is missing stops everything', async () => {
    const s = await p.store(LIMITS, { on: false });
    assert.equal(await s.ledger.closed(), 'off');
    assert.equal((await s.ledger.reserve({ mode: 'text', visitor: 'a', cost: 1 })).reason, 'off');
    for (const gone of ['together', 'perVisitor', 'atOnce', 'sessionMs']) await assert.rejects((await p.store({ ...LIMITS, [gone]: {} })).ledger.reserve({ mode: 'text', visitor: 'a', cost: 1 }), /every limit/);
    for (const gone of ['day', 'portions']) await assert.rejects((await p.store({ ...LIMITS, [gone]: undefined })).ledger.reserve({ mode: 'text', visitor: 'a', cost: 1 }), /every limit/);
    for (const cost of [0, -1, NaN, 0.5, undefined]) await assert.rejects(s.ledger.reserve({ mode: 'text', visitor: 'a', cost }));
  });

  test('visitors are forgotten: no name is kept as it came, and nothing about them after two days', async () => {
    const s = await p.store(LIMITS, { now: NOON });
    await s.ledger.reserve({ mode: 'text', visitor: 'the-name', cost: 1000 });
    const all = async () => JSON.stringify([(await s.q('select * from live.visits')).rows, (await s.q('select * from live.sessions')).rows, (await s.q('select * from live.days')).rows]);
    assert.doesNotMatch(await all(), /the-name/);
    const { visitor } = (await s.q('select visitor from live.visits')).rows[0];
    await s.set(NOON + 36 * HOUR); await s.ledger.closed(); // midnight has passed twice
    const left = await all();
    assert.doesNotMatch(left, new RegExp(visitor));
    assert.equal((await s.q('select count(*) as n from live.days where salt is not null')).rows[0].n, '0');
    assert.equal(await s.spent(), 1000, 'the money is remembered');
  });

  test('refusals are counted by day and by reason', async () => {
    const s = await p.store(LIMITS, { now: NOON });
    for (let i = 0; i < 5; i++) await s.ledger.reserve({ mode: 'text', visitor: 'a', cost: 1 });
    await Promise.all([s.ledger.refused({ 403: 4, 429: 1 }), s.ledger.refused({ 403: 3 })]);
    assert.deepEqual((await s.q('select refused from live.days')).rows, [{ refused: { already: 2, 403: 7, 429: 1 } }]);
  });

  const talk = async (t, ledger, limits = {}) => {
    const all = { ...LIMITS, ...limits }, server = liveServer({ limits: all, ledger, provider: fakeProvider(), origins: ['https://page.example'], secret: 'a test secret that is long enough', address: () => '192.0.2.1' });
    await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
    t.after(() => server.stop());
    return () => new Promise((ok, no) => {
      const ws = new WebSocket(`ws://127.0.0.1:${server.address().port}/talk`, { origin: 'https://page.example' }), began = Date.now();
      ws.on('open', () => ws.send('{"type":"start","mode":"text"}')); ws.on('error', no);
      ws.on('message', (d, binary) => { if (binary) return; const m = JSON.parse(d); if (m.type === 'ready') { ws.bye = new Promise((r) => { ws.on('message', (x, b) => { if (!b && JSON.parse(x).type === 'bye') r(JSON.parse(x).reason); }); }); ok({ ws, reason: 'ready' }); } if (m.type === 'bye') ok({ ws, reason: m.reason, ms: Date.now() - began }); });
    });
  };

  test('through the real door: a talk is reserved and settled, and the switch ends it', async (t) => {
    const s = await p.store(LIMITS), start = await talk(t, s.ledger, { checkMs: 100 }), { ws, reason } = await start();
    assert.equal(reason, 'ready');
    assert.equal(await s.spent(), fakeProvider().worstCase('text', LIMITS));
    ws.send('{"type":"type","text":"hello?"}');
    await wait(300);
    await s.q('update live.service set is_on = false');
    assert.equal(await ws.bye, 'off');
    for (let i = 0; await s.open() && i < 40; i++) await wait(25);
    assert.equal(await s.open(), 0);
    assert.ok(await s.spent() > 0 && await s.spent() < fakeProvider().worstCase('text', LIMITS));
    assert.equal((await start()).reason, 'off');
  });

  test('a store that is stuck: nobody gets in, and nothing waits longer than its time', async (t) => {
    const s = await p.store(LIMITS), start = await talk(t, s.ledger), held = await p.db.connect();
    try {
      await held.query('begin');
      await held.query((await s.q("select 'lock table live.service in access exclusive mode' as it")).rows[0].it);
      const alone = assert.rejects(s.ledger.reserve({ mode: 'text', visitor: 'nobody settles this one', cost: 1 })), got = await start();
      await alone;
      assert.equal(got.reason, 'unavailable');
      assert.ok(got.ms < LIMITS.storeMs + 700, `${got.ms} ms`);
    } finally { await held.query('rollback'); held.release(); }
    await wait(300);
    assert.deepEqual([await s.spent(), await s.open()], [0, 0], 'a start that was given up on doesn’t happen later');
    assert.equal((await start()).reason, 'ready');
  });

  test('a start that lands after we gave up on it holds no place and costs nothing', async (t) => {
    const s = await p.store(LIMITS), start = await talk(t, s.ledger, { storeMs: 200 }), held = await p.db.connect();
    try {
      await held.query('begin');
      await held.query((await s.q("select 'select * from live.service for update' as it")).rows[0].it);
      assert.equal((await start()).reason, 'unavailable');
      await wait(300);
    } finally { await held.query('commit'); held.release(); } // now the start gets the lock it was waiting for
    let landed = 0;
    for (let i = 0; i < 40 && !landed; i++) { await wait(25); landed = Number((await s.q('select coalesce(sum(n), 0) as n from live.visits')).rows[0].n); }
    assert.equal(landed, 1, 'it did land');
    for (let i = 0; await s.open() && i < 40; i++) await wait(25);
    assert.deepEqual([await s.open(), await s.spent()], [0, 0]);
  });

  test('no store at all: nobody gets in', async (t) => {
    const s = await p.store(LIMITS), start = await talk(t, s.another({ host: '/nowhere' }));
    assert.equal((await start()).reason, 'unavailable');
  });
});

describe('a hosted store that has used up its month', () => {
  /** What a host does then: it takes the call, and refuses it with 53000. */
  const spentUp = async (t) => { let calls = 0; const s = createServer((c) => { calls++; c.on('error', () => {}); c.once('data', () => { const body = Buffer.from('SFATAL\0C53000\0Mcompute time quota exceeded\0\0'), head = Buffer.alloc(5); head.write('E'); head.writeUInt32BE(body.length + 4, 1); c.end(Buffer.concat([head, body])); }); }); await new Promise((ok) => { s.listen(0, '127.0.0.1', ok); }); t.after(() => s.close()); return { port: s.address().port, get calls() { return calls; } }; };
  const door = async (t, ledger, limits = {}) => { const server = liveServer({ limits: { ...LIMITS, ...limits }, ledger, provider: fakeProvider(), origins: ['https://page.example'], secret: 'x'.repeat(32), address: () => '192.0.2.1' }); await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); }); t.after(() => server.stop()); return `127.0.0.1:${server.address().port}`; };
  const visit = (at) => new Promise((ok, no) => { const ws = new WebSocket(`ws://${at}/talk`, { origin: 'https://page.example' }), v = { ws, got: [], bye: null }; v.ended = new Promise((r) => { ws.on('message', (d, binary) => { if (binary) return; const m = JSON.parse(d); v.got.push(m.type); if (m.type === 'bye') { v.bye = m.reason; r(m.reason); } if (m.type === 'ready' || m.type === 'bye') ok(v); }); }); ws.on('open', () => ws.send('{"type":"start","mode":"text"}')); ws.on('error', no); });

  test('nobody gets in, and the page is told to offer the recording', async (t) => {
    const host = await spentUp(t), db = pool(`postgres://nobody@127.0.0.1:${host.port}/none`, LIMITS); t.after(() => db.end());
    const ledger = new PostgresLedger(LIMITS, db), at = await door(t, ledger);
    await assert.rejects(ledger.closed(), { code: '53000' });
    for (let i = 0; i < 3; i++) { const v = await visit(at); assert.deepEqual([v.bye, v.got], ['unavailable', ['bye']]); }
    const res = await fetch(`http://${at}/status`);
    assert.equal((await res.json()).open, false);
    assert.match(res.headers.get('cache-control'), /s-maxage=[0-5]$/, 'it looks again soon');
    assert.ok(host.calls >= 5);
  });

  test('a store that stops in the middle of a talk ends the talk, and the next is refused', async (t) => {
    const own = await postgres(); let stopped = false; t.after(() => stopped || own.stop());
    const s = await own.store(LIMITS), at = await door(t, s.ledger), v = await visit(at);
    assert.equal(v.bye, null);
    v.ws.send('{"type":"type","text":"hello?"}');
    const began = Date.now(); stopped = true; await own.stop();
    assert.equal(await v.ended, 'unavailable');
    assert.ok(Date.now() - began < LIMITS.checkMs + LIMITS.storeMs + 1500, `${Date.now() - began} ms`);
    assert.equal((await visit(at)).bye, 'unavailable');
  });

  test('a no that will stay one is not asked for again', async () => {
    let t = NOON + HOUR, asked = 0, answer; const refused = [], limits = { ...LIMITS, portions: 6 }, l = remembering({ reserve: async ({ id }) => { asked++; return answer ? { ok: false, reason: answer } : { ok: true, id }; } }, limits, { now: () => t, most: 2, refused: (r) => refused.push(r) });
    const ask = async (visitor, mode = 'text') => { const got = await l.reserve({ id: 'x', mode, visitor, cost: 1 }); return got.ok ? 'in' : got.reason; }, asks = async (f) => { const before = asked; await f(); return asked - before; };
    answer = 'visitor'; assert.equal(await ask('a'), 'visitor'); answer = null;
    assert.equal(await asks(async () => { for (let i = 0; i < 50; i++) assert.equal(await ask('a'), 'visitor'); }), 0, 'all day');
    assert.equal(refused.length, 50, 'but counted');
    assert.deepEqual([await ask('b'), await ask('a', 'voice')], ['in', 'in'], 'nobody else, and nothing else');
    t += 24 * HOUR; assert.equal(await ask('a'), 'in', 'tomorrow is another day');
    answer = 'visitor'; for (const v of ['a', 'b', 'c']) await ask(v); answer = null;
    assert.deepEqual([await ask('a'), await ask('b'), await ask('c')], ['in', 'visitor', 'visitor'], 'it remembers only so many');
    for (const reason of ['off', 'provider', 'resting', 'budget']) {
      answer = reason; await ask('d'); answer = null;
      t += limits.noMs - 1; assert.equal(await asks(async () => assert.equal(await ask('e'), reason)), 0);
      t += 1; assert.equal(await ask('e'), 'in');
    }
    for (const reason of ['already', 'busy']) { answer = reason; await ask('d'); answer = null; assert.equal(await ask('d'), 'in', reason); }
    t = NOON + 52 * HOUR - 1000; answer = 'budget'; await ask('d'); answer = null; t += 999; assert.equal(await ask('d'), 'budget'); t += 1; assert.equal(await ask('d'), 'in', 'new money is not kept from anybody');
    assert.ok(LIMITS.noMs > 300_000, 'longer than a host waits before it lets the store sleep');
  });

  test('asking whether it is open, and being turned away, does not keep the store awake', async (t) => {
    let looks = 0, told = 0, starts = 0, closed = null; const at = await door(t, { reserve: async () => { starts++; return { ok: false, reason: 'visitor' }; }, closed: async () => { looks++; return closed; }, refused: async () => { told++; } }, { statusMs: { open: 400, closed: 200, unavailable: 0 }, refusedMs: 400 });
    const many = async (ms) => { let last; for (const end = Date.now() + ms; Date.now() < end; await wait(10)) { const res = await fetch(`http://${at}/status`); last = [(await res.json()).open, Number(/s-maxage=(\d+)/.exec(res.headers.get('cache-control'))[1])]; await new Promise((ok) => { new WebSocket(`ws://${at}/talk`, { origin: 'https://evil.example' }).on('error', ok); }); } return last; };
    const [open, age] = await many(900);
    assert.equal(open, true); assert.ok(age <= 1);
    assert.ok(looks <= 3 && told <= 3 && told > 0, `${looks} looks, ${told} counts`);
    for (let i = 0; i < 4; i++) assert.equal((await visit(at)).bye, 'visitor');
    assert.equal(starts, 1, 'somebody who had their talks');
    closed = 'resting'; await wait(450); assert.equal((await (await fetch(`http://${at}/status`)).json()).resting, true); closed = 'off'; await wait(250); assert.equal((await (await fetch(`http://${at}/status`)).json()).resting, false); looks = 0;
    assert.equal((await many(300))[0], false); assert.ok(looks <= 2);
    const { schedule } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')).crons[0], [minute, hour] = schedule.split(' ').map(Number);
    assert.ok(LIMITS.statusMs.open >= 1_800_000 && LIMITS.refusedMs >= 1_800_000, 'longer than a host waits before it lets the store sleep, many times over');
    assert.ok(hour === 0 && minute * 60_000 > LIMITS.statusMs.open, 'the daily visit comes after every copy from yesterday is gone, so yesterday is tidied');
  });
});

test('the deployed service refuses to start with a setting missing or a stand-in for visitors', async () => {
  const all = { DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none', VISITOR_SECRET: 'x'.repeat(32), LIVE_PROVIDER: 'stand-in', DOLLARS_A_DAY: '23.45', VERCEL_ENV: 'preview' };
  for (const name of ['DATABASE_URL', 'VISITOR_SECRET', 'LIVE_PROVIDER', 'DOLLARS_A_DAY']) assert.throws(() => deployed({ ...all, [name]: undefined }), new RegExp(name));
  assert.throws(() => deployed({ ...all, VISITOR_SECRET: 'short' }), /32/);
  for (const bad of ['', ' ', '0', '0.00', '-1', '$7', '7,50', '7.505', '1e2', '0x7', 'Infinity', 'NaN', 'seven', '100.01', '101', '23450000', ' 7', '7\n']) assert.throws(() => deployed({ ...all, DOLLARS_A_DAY: bad }), /DOLLARS_A_DAY/, `the day's money is ${JSON.stringify(bad)}`);
  const least = fakeProvider().worstCase('text', LIMITS) * LIMITS.portions / 1e6; // one talk in each step of the day
  assert.throws(() => deployed({ ...all, DOLLARS_A_DAY: (least - 0.01).toFixed(2) }), /too little/);
  for (const good of [(least + 0.01).toFixed(2), '7', '100']) { const s = deployed({ ...all, DOLLARS_A_DAY: good }, { log: () => {} }); await s.stop(); }
  assert.throws(() => deployed({ ...all, VERCEL_ENV: 'production' }), /stand-in/);
  assert.throws(() => deployed({ ...all, LIVE_PROVIDER: 'constructor' }), /no voice service/);
  assert.throws(() => liveServer({ limits: LIMITS, ledger: {}, provider: {}, origins: [], secret: 'x'.repeat(32) }), /address/);
  const server = deployed(all, { log: () => {} });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  const at = `127.0.0.1:${server.address().port}`, tries = [];
  try {
    for (const headers of [{}, { 'x-forwarded-for': '192.0.2.1' }, { 'x-real-ip': '192.0.2.1' }, { 'x-vercel-forwarded-for': '192.0.2.1, 192.0.2.2' }, { 'x-vercel-forwarded-for': '192.0.2.1' }]) tries.push(await new Promise((ok) => { const ws = new WebSocket(`ws://${at}/talk`, { origin: 'https://avatarspec.org', headers }); ws.on('open', () => { ws.terminate(); ok('in'); }); ws.on('error', (e) => ok(/\d{3}/.exec(e.message)[0])); }));
    assert.deepEqual(tries, ['403', '403', '403', '403', 'in'], 'only the header Vercel sets says who is calling');
    const res = await fetch(`http://${at}/status`, { headers: { origin: 'https://evil.example' } });
    assert.deepEqual([res.headers.get('access-control-allow-origin'), res.headers.get('vary'), (await res.json()).open], ['https://avatarspec.org', null, false]);
  } finally { await server.stop(); }
});
