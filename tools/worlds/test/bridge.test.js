// The bridge, driven by a small program standing in for an outside mind.

import assert from 'node:assert/strict';
import { request } from 'node:http';
import { test } from 'node:test';
import { startBridge } from '../bridge.mjs';
import * as lever from '../scripts/lever-live.mjs';
import { around, bridged, cleanIntent } from '../../../demo/worlds/runtime/minds.js';
import { openPerformance } from '../../../demo/worlds/runtime/performance.js';
import { createWorld } from '../../../demo/worlds/runtime/world.js';
import { COURTYARD, LEVER } from '../../../demo/worlds/stages/block/place.js';

const client = (bridge, id, key = bridge.keys.get(id)) => {
  const headers = { Authorization: `Bearer ${key}` };
  return {
    read: async (wait = 0) => (await fetch(`${bridge.url}/mind/${id}?wait=${wait}`, { headers })).json(),
    post: (body, extra = {}) => fetch(`${bridge.url}/mind/${id}`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', ...extra }, body: typeof body === 'string' ? body : JSON.stringify(body) }),
  };
};
const raw = (bridge, headers) => new Promise((done, fail) => { request(`${bridge.url}/mind/nova`, { headers }, (r) => { r.resume(); done(r.statusCode); }).on('error', fail).end(); });

test('an outside mind walks its body over, waves, and the recording holds it', async () => {
  const bridge = await startBridge({ minds: ['nova'], seconds: 9 });
  const nova = client(bridge, 'nova');
  const heard = [];
  const until = async (match) => { for (let i = 0; i < 40; i += 1) { const { messages } = await nova.read(3); heard.push(...messages); const hit = heard.find(match); if (hit) return hit; } throw new Error('never heard it'); };
  const offer = await until((m) => m.type === 'act.offer');
  assert.ok(offer.data.some((o) => o.id === 'go-to:agent:echo'));
  assert.equal((await nova.post({ id: 'w1', offer: 'go-to:spot:middle' })).status, 202);
  await until((m) => m.type === 'act.result' && m.data.id === 'w1' && m.data.status === 'done');
  await nova.post({ id: 'g1', verb: 'gesture', target: 'wave' });
  await until((m) => m.type === 'act.result' && m.data.id === 'g1' && m.data.status === 'done');
  assert.ok(heard.some((m) => m.type === 'act.percept' && m.data.kind === 'near' && m.data.agent === 'echo' && m.data.source === 'engine'));
  const show = openPerformance(await bridge.done);
  const end = show.poseAt('nova', show.duration);
  assert.ok(Math.hypot(end.x, end.z - 0.7) < 0.2, 'nova stands in the middle');
  assert.ok(show.events.some((e) => e.type === 'scene.gesture' && e.agent === 'nova' && e.data.name === 'wave'));
});

test('strangers, browsers and other bodies are kept out', async () => {
  const bridge = await startBridge({ minds: ['nova', 'echo'], seconds: 30 });
  const good = { Authorization: `Bearer ${bridge.keys.get('nova')}` };
  assert.equal(await raw(bridge, good), 200);
  assert.equal(await raw(bridge, {}), 401);
  assert.equal(await raw(bridge, { Authorization: `Bearer ${bridge.keys.get('echo')}` }), 401);
  assert.equal(await raw(bridge, { ...good, Host: 'evil.example' }), 403);
  assert.equal(await raw(bridge, { ...good, Origin: 'http://127.0.0.1:8144' }), 403);
  const nova = client(bridge, 'nova');
  assert.equal((await nova.post({ verb: 'stop' }, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await nova.post('{')).status, 400);
  assert.equal((await nova.post({ hello: 1 })).status, 400);
  assert.equal(await nova.post({ verb: 'stop', pad: 'x'.repeat(9000) }).then((r) => r.status, () => 413), 413);
  bridge.stop();
  await bridge.done;
});

test('a mind is told who came over to it, where everybody is, and what a gesture was about', () => {
  const world = createWorld(COURTYARD);
  world.addBody('nova', { x: 2.75, z: -1.6 });
  world.addBody('echo', { x: -1, z: 0.8 });
  const heard = [];
  const mind = bridged({ send: (m) => heard.push(m) });
  world.intend('echo', { id: 'e1', verb: 'go-to', target: 'agent:nova' });
  for (let i = 0; i < 720; i += 1) { mind.tick(world, 'nova'); world.step(); }
  world.intend('echo', { id: 'e2', verb: 'gesture', target: 'point' });
  mind.tick(world, 'nova');
  mind.tick(world, 'nova');
  const percepts = heard.filter((m) => m.type === 'act.percept').map((m) => m.data);
  assert.ok(percepts.some((p) => p.kind === 'near' && p.agent === 'echo' && p.came));
  assert.ok(percepts.some((p) => p.kind === 'gesture' && p.name === 'point' && p.toward === 'agent:nova'));
  const { self, others } = around(world, 'nova');
  assert.equal(self.at, 'spot:machine');
  assert.ok(others[0].agent === 'echo' && others[0].at === 'spot:machine' && others[0].metres < 1.4 && !others[0].walking);
});

test('a cancelled gesture ends once, and whoever makes it walks on', () => {
  const events = [];
  const world = createWorld(COURTYARD, { onEvent: (e) => events.push(e) });
  world.addBody('a', { x: 0, z: 0 });
  world.intend('a', { id: 'walk', verb: 'go-to', target: { x: 1.5, z: 0 } });
  world.intend('a', { id: 'wave', verb: 'gesture', target: 'wave' });
  for (let i = 0; i < 10; i += 1) world.step();
  world.intend('a', { cancel: 'wave' });
  for (let i = 0; i < 600; i += 1) world.step();
  const told = (id) => events.filter((e) => e.type === 'act.result' && e.data.id === id).map((e) => e.data.status);
  assert.deepEqual(told('wave'), ['running', 'cancelled']);
  assert.deepEqual(told('walk'), ['running', 'done']);
});

test('odd input never reaches a body', () => {
  assert.equal(cleanIntent({ verb: 'go-to', target: { x: 'NaN', z: 1 } }), null);
  assert.equal(cleanIntent({ verb: '../x' }), null);
  assert.equal(cleanIntent([]), null);
  assert.deepEqual(cleanIntent({ verb: 'go-to', target: 'agent:echo', args: { speed: 99, distance: Infinity, evil: 1 } }), { verb: 'go-to', target: 'agent:echo', args: { speed: 1.3 } });
  const events = [];
  const world = createWorld(COURTYARD, { onEvent: (e) => events.push(e) });
  world.addBody('a', { x: 0, z: 0 });
  for (const target of ['spot:constructor', 'spot:__proto__', 'obj:toString', { x: NaN, z: 0 }]) world.intend('a', { verb: 'go-to', target });
  world.intend('a', { verb: 'gesture', target: 'constructor' });
  for (let i = 0; i < 30; i += 1) world.step();
  const results = events.filter((e) => e.type === 'act.result');
  assert.equal(results.length, 5);
  assert.ok(results.every((e) => e.data.status === 'refused'));
  const { x, z, yaw } = world.bodies.get('a');
  assert.ok([x, z, yaw].every(Number.isFinite));
});

test('two minds on open connections talk, hold the handle and turn it together', async () => {
  const spoken = [];
  const speak = async (id, text) => { spoken.push(id); return { audio: 'x.flac', ms: 600, cues: [{ t: 0, d: 300, viseme: 'aa', weight: 1 }, { t: 0, d: 300, word: text }] }; };
  const bridge = await startBridge({ minds: ['nova', 'moss'], seconds: 14, place: LEVER, script: lever, speak });
  const heard = { nova: [], moss: [] };
  const follow = async (id) => {
    const res = await fetch(`${bridge.url}/mind/${id}/stream`, { headers: { Authorization: `Bearer ${bridge.keys.get(id)}` } });
    let rest = '';
    for await (const part of res.body.pipeThrough(new TextDecoderStream())) { const lines = (rest + part).split('\n'); rest = lines.pop(); heard[id].push(...lines.filter(Boolean).map((l) => JSON.parse(l))); }
  };
  const streams = Promise.allSettled([follow('nova'), follow('moss')]);
  const until = async (id, match) => { for (let i = 0; i < 400; i += 1) { if (heard[id].some((h) => h.message && match(h.message))) return; await new Promise((ok) => { setTimeout(ok, 25); }); } throw new Error('never heard it'); };
  const [nova, moss] = [client(bridge, 'nova'), client(bridge, 'moss')];
  assert.equal((await fetch(`${bridge.url}/mind/nova/stream`)).status, 401);
  await nova.post({ id: 'h', verb: 'use', target: 'obj:machine', args: { wait: 12 } });
  await nova.post({ id: 's', verb: 'say', target: 'agent:moss', args: { text: 'Take the other side' } });
  await until('moss', (m) => m.data.kind === 'heard' && m.data.text === 'Take the other side');
  await moss.post({ id: 'g', verb: 'go-to', target: 'obj:machine' });
  await until('moss', (m) => m.type === 'act.result' && m.data.id === 'g' && m.data.status === 'done');
  assert.ok(heard.moss.at(-1).here.others.some((o) => o.agent === 'nova' && o.at === 'obj:machine' && o.holding));
  await moss.post({ id: 'u', verb: 'use', target: 'obj:machine' });
  await until('nova', (m) => m.data.name === 'wound');
  bridge.stop();
  const show = openPerformance(await bridge.done);
  await streams;
  assert.deepEqual(spoken, ['nova']);
  assert.equal([...show.voice.utterances.values()][0].audio, 'x.flac');
});
