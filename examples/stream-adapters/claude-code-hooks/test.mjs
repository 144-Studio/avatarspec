// node --test examples/stream-adapters/claude-code-hooks/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { loadFixture, runFixture } from '../test/helpers.mjs';
import { AvatarProducer } from '../../../adapters/producer.mjs';
import { startServer } from '../lib/serve.mjs';

const run = promisify(execFile);
const fx = (name) => loadFixture(new URL(`./fixtures/${name}`, import.meta.url));
const HOOK = fileURLToPath(new URL('./hook.mjs', import.meta.url));

test('a session: idle → thinking → working (Read) → thinking → needs-you/approval → working (Bash) → thinking → idle', async () => {
  const { states, claims } = runFixture('claude-code-hooks', await fx('claude-code-hooks-session.jsonl'));
  assert.deepEqual(states, ['idle', 'thinking', 'working', 'thinking', 'needs-you/approval', 'working', 'thinking', 'idle']);
  assert.ok(claims.some((c) => c.state === 'needs-you' && c.detail === 'Bash'));
});

test('notifications and the rarer events', () => {
  const r = runFixture('claude-code-hooks', [
    { hook_event_name: 'Notification', notification_type: 'permission_prompt' },
    { hook_event_name: 'Notification', notification_type: 'elicitation_url_dialog' },
    { hook_event_name: 'Notification', notification_type: 'quota_auto_resume_fired' },
    { hook_event_name: 'Notification', notification_type: 'auth_success' },
    { hook_event_name: 'SubagentStart' }, { hook_event_name: 'SubagentStop' },
    { hook_event_name: 'PreCompact', trigger: 'auto' }, { hook_event_name: 'PostCompact' },
    { hook_event_name: 'Interrupt' }, { hook_event_name: 'FileChanged' },
  ]);
  assert.deepEqual(r.states, ['needs-you/approval', 'needs-you/auth', 'offline/limit', 'working', 'thinking', 'working', 'thinking', 'idle']);
});

test('hook.mjs posts to /claims and the producer applies it; bad claims are refused', async () => {
  const port = 8560 + Math.floor(Math.random() * 100);
  const producer = new AvatarProducer();
  producer.addAgent('scout');
  const { close } = await startServer({ producer, port });
  const base = `http://127.0.0.1:${port}`;
  try {
    const env = { ...process.env, AVATARSPEC_CLAIMS_URL: `${base}/claims`, AVATARSPEC_AGENT: 'scout' };
    const child = run(process.execPath, [HOOK], { env });
    child.child.stdin.end(JSON.stringify({ hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'npm test' } }));
    const { stdout } = await child;
    assert.equal(stdout, '', 'the hook prints nothing');
    const snap = await (await fetch(`${base}/stream/snapshot`)).json();
    assert.equal(snap.data.agents[0].expression.state, 'needs-you');
    assert.equal(snap.data.agents[0].expression.attention, 'approval');
    assert.equal(snap.data.agents[0].expression.detail, 'Bash');

    // A hook with no state (ConfigChange) posts nothing and still exits 0.
    const quiet = run(process.execPath, [HOOK], { env });
    quiet.child.stdin.end(JSON.stringify({ hook_event_name: 'ConfigChange' }));
    await quiet;

    const post = (body) => fetch(`${base}/claims`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
    assert.equal((await post([{ agent: 'scout', state: 'idle', source: 'runtime' }])).status, 202);
    assert.equal((await post([{ agent: 'scout', state: 'flying', source: 'runtime' }])).status, 400);
    assert.equal((await post([{ agent: 'scout', state: 'idle' }])).status, 400, 'source is required');
    assert.equal((await post([{ agent: 'scout', mood: 'glad', source: 'agent' }])).status, 400, 'a mood needs a reason');
    assert.equal((await post([{ agent: 'scout', state: 'idle', attention: 'approval', source: 'runtime' }])).status, 400, 'attention only with needs-you');
    assert.equal((await post([{ agent: '../x', state: 'idle', source: 'runtime' }])).status, 400);
    assert.equal((await post('{')).status, 400);
    assert.equal((await post([])).status, 400);
    assert.equal((await post([{ agent: 'scout', event: 'greet', target: 'archivist', source: 'runtime' }])).status, 202);
    // What a web page could send: a no-cors POST carries Origin and a text content-type. Both are refused.
    const fromPage = await fetch(`${base}/claims`, { method: 'POST', headers: { 'content-type': 'text/plain', origin: 'http://evil.example' }, body: JSON.stringify([{ agent: 'scout', state: 'error', cause: 'failed', source: 'runtime' }]) });
    assert.equal(fromPage.status, 403, 'a request with an Origin header is refused');
    const textBody = await fetch(`${base}/claims`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify([{ agent: 'scout', state: 'error', cause: 'failed', source: 'runtime' }]) });
    assert.equal(textBody.status, 415, 'a non-JSON content-type is refused');
    assert.equal((await fetch(`${base}/claims`, { method: 'OPTIONS' })).status, 404, 'no preflight approval exists');
    await new Promise((r) => setTimeout(r, 300)); // the idle claim waits out the producer's 250 ms coalescing window
    const after = await (await fetch(`${base}/stream/snapshot`)).json();
    assert.equal(after.data.agents[0].expression.state, 'idle');
  } finally {
    producer.close();
    await close();
  }
});
