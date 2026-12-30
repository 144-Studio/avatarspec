// node --test examples/stream-adapters/test/producer.test.mjs
// The producer's frames validate against schema/0.1 and obey STREAM.md §4–§5: contiguous seq, one state.changed per
// agent per 250 ms, renewal without re-emit, snapshot first, UUIDv7 ids.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { AvatarProducer, PUBLIC_MEMBERS, uuidv7, cleanText } from '../../../adapters/producer.mjs';

const schemaDir = new URL('../../../schema/0.1/', import.meta.url);
const load = async (f) => JSON.parse(await readFile(new URL(f, schemaDir), 'utf8'));

test('frames validate and follow the ordering, coalescing and renewal rules', async () => {
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  addFormats(ajv);
  const [expression, stateChanged, snapshot] = await Promise.all([load('expression.json'), load('state-changed.json'), load('snapshot.json')]);
  for (const s of [expression, stateChanged, snapshot]) if (s.$id && !ajv.getSchema(s.$id)) ajv.addSchema(s);
  const vState = ajv.compile(stateChanged);
  const vSnap = ajv.compile(snapshot);

  let now = 1_700_000_000_000;
  const producer = new AvatarProducer({ now: () => now, coalesceMs: 250 });
  const frames = [];
  producer.subscribe((f) => frames.push(f));
  producer.addAgent('scout', { name: 'Scout', package: { id: 'urn:avatarspec:generator:dicebear-moods-states', level: 'L1' } });

  const before = frames.length;
  producer.claim('scout', { state: 'idle' });
  assert.equal(frames.length, before, 'same state again renews, never re-emits');

  producer.claim('scout', { state: 'thinking' });
  producer.claim('scout', { state: 'working', detail: 'Bash' });
  assert.equal(frames.filter((f) => f.type === 'org.avatarspec.state.changed').length, 1, 'second change inside the window waits');
  await new Promise((r) => setTimeout(r, 300));
  now += 300;
  const changed = frames.filter((f) => f.type === 'org.avatarspec.state.changed');
  assert.equal(changed.length, 2);
  assert.equal(changed[1].data.state, 'working');
  assert.equal(changed[1].data.detail, 'Bash');

  now += 1000; producer.claim('scout', { state: 'needs-you', attention: 'approval' });
  now += 1000; producer.claim('scout', { state: 'error', cause: 'refused' });
  now += 1000; producer.setMood('scout', { mood: 'glad', reason: 'tests pass' });
  now += 1000; producer.fire('scout', 'greet', 'archivist');
  now += 1000; producer.heartbeat();

  frames.forEach((f, i) => assert.equal(f.seq, i + 1, 'seq is contiguous from 1'));
  for (const f of frames.filter((f) => f.type === 'org.avatarspec.state.changed')) assert.ok(vState(f), JSON.stringify(vState.errors));
  const snap = producer.snapshotFrame();
  assert.ok(vSnap(snap), JSON.stringify(vSnap.errors));
  assert.equal(snap.data.agents[0].expression.state, 'error');
  assert.equal(snap.seq, frames.at(-1).seq, 'the snapshot carries the current seq');
  producer.close();
});

test('a mood set or cleared while a state change waits is in the frame that follows', async () => {
  const producer = new AvatarProducer({ coalesceMs: 20 });
  const frames = [];
  producer.subscribe((f) => frames.push(f));
  const moodOf = () => frames.filter((f) => f.type === 'org.avatarspec.state.changed').at(-1).data.mood;
  const settle = () => new Promise((r) => setTimeout(r, 60));
  producer.addAgent('scout');
  producer.claim('scout', { state: 'thinking' });
  producer.claim('scout', { state: 'working' });
  producer.setMood('scout', { mood: 'glad', reason: 'tests pass' });
  await settle();
  assert.equal(moodOf(), 'glad');
  assert.equal(producer.snapshotFrame().data.agents[0].expression.mood, 'glad');
  producer.claim('scout', { state: 'thinking' });
  producer.claim('scout', { state: 'idle' });
  producer.clearMood('scout');
  await settle();
  assert.equal(moodOf(), null);
  assert.equal(producer.snapshotFrame().data.agents[0].expression.mood, null);
  producer.close();
});

test('public profile strips detail and reason', () => {
  const producer = new AvatarProducer({ publicProfile: true });
  const frames = [];
  producer.subscribe((f) => frames.push(f));
  producer.addAgent('scout');
  producer.claim('scout', { state: 'working', detail: 'Bash' });
  producer.setMood('scout', { mood: 'glad', reason: 'private' });
  assert.equal(frames.find((f) => f.type === 'org.avatarspec.state.changed').data.detail, undefined);
  assert.equal(frames.find((f) => f.type === 'org.avatarspec.mood.set').data.reason, undefined);
  producer.close();
});

test('the public profile is an explicit list, and unread reaches no subscriber', () => {
  const expression = {
    state: 'idle', attention: null, cause: null, mood: null, event: null, since: '2026-12-30T00:00:00Z', ttl: 5, source: 'runtime',
    detail: 'd', reason: 'r', unread: true, surprise: 1,
  };
  for (const publicProfile of [true, false]) {
    const producer = new AvatarProducer({ publicProfile });
    const frames = [];
    producer.subscribe((f) => frames.push(f));
    producer.addAgent('scout', { expression });
    const added = frames.find((f) => f.type === 'org.avatarspec.agent.added').data.expression;
    for (const e of [added, producer.snapshotFrame().data.agents[0].expression]) {
      assert.equal('unread' in e, false);
      if (publicProfile) assert.deepEqual(Object.keys(e), PUBLIC_MEMBERS);
      else assert.equal(e.detail, 'd');
    }
    producer.claim('scout', { state: 'working', detail: 'Bash', unread: true, surprise: 1 });
    const changed = frames.find((f) => f.type === 'org.avatarspec.state.changed').data;
    assert.equal('unread' in changed, false);
    assert.equal('surprise' in changed, false);
    assert.equal('detail' in changed, !publicProfile);
    producer.close();
  }
});

test('the expression schema takes unread as true or false only', async () => {
  const ajv = new Ajv2020({ strict: false });
  addFormats(ajv);
  const valid = ajv.compile(await load('expression.json'));
  const idle = { state: 'idle', since: '2026-12-30T00:00:00Z', source: 'runtime' };
  assert.deepEqual([idle, { ...idle, unread: true }, { ...idle, unread: false }].map((e) => valid(e)), [true, true, true]);
  assert.deepEqual(['yes', null, 1].map((unread) => valid({ ...idle, unread })), [false, false, false]);
});

test('uuidv7 shape; detail hygiene', () => {
  assert.match(uuidv7(), /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(cleanText('a\u0000b‮c', 50), 'abc');
  assert.equal(cleanText('x'.repeat(80), 50).length, 50);
});
