// node --test examples/stream-adapters/anthropic-messages/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFixture, runFixture } from '../test/helpers.mjs';
import { createAnthropicMessagesAdapter } from '../../../adapters/anthropic-messages.mjs';

const fx = (name) => loadFixture(new URL(`./fixtures/${name}`, import.meta.url));

test('thinking → working (web_search) → thinking → speaking → idle; refusal → error/refused', async () => {
  const { states, claims } = runFixture('anthropic-messages', await fx('anthropic-messages-refusal.jsonl'));
  assert.deepEqual(states, ['thinking', 'working', 'thinking', 'speaking', 'idle', 'thinking', 'speaking', 'error/refused']);
  assert.ok(claims.some((c) => c.detail === 'Searching the web'));
});

test('stop reasons: tool_use leaves working; pause_turn → thinking; max_tokens → error unless deferred', () => {
  const seq = (stop, opts) => {
    const claims = [];
    const a = createAnthropicMessagesAdapter((c) => claims.push(c), opts);
    a.feed({ type: 'message_start', message: {} });
    a.feed({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', name: 'Bash' } });
    a.feed({ type: 'message_delta', delta: { stop_reason: stop } });
    a.feed({ type: 'message_stop' });
    return claims.map((c) => c.state + (c.cause ? '/' + c.cause : ''));
  };
  assert.deepEqual(seq('tool_use'), ['thinking', 'working', 'working']);
  assert.deepEqual(seq('pause_turn'), ['thinking', 'working', 'thinking']);
  assert.deepEqual(seq('max_tokens'), ['thinking', 'working', 'error/failed']);
  assert.deepEqual(seq('max_tokens', { endOfTurn: 'defer' }), ['thinking', 'working', 'thinking']);
  assert.deepEqual(seq('end_turn', { endOfTurn: 'defer' }), ['thinking', 'working']);
});

test('ping and unknown events produce nothing; an SSE error event → error', () => {
  const claims = [];
  const a = createAnthropicMessagesAdapter((c) => claims.push(c));
  a.feed({ type: 'ping' });
  a.feed({ type: 'something_new' });
  a.feed({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } });
  assert.deepEqual(claims.map((c) => c.state), ['error']);
});

test('recorded through OpenRouter: tool_use → working; the second call → speaking → idle', async () => {
  const { states, claims } = runFixture('anthropic-messages', await fx('anthropic-messages-tool-use-openrouter-live.jsonl'));
  assert.deepEqual(states, ['thinking', 'working', 'thinking', 'speaking', 'idle']);
  assert.ok(claims.some((c) => c.state === 'working' && c.detail === 'get_weather'));
});

test('a server tool without a label shows its own name', () => {
  for (const name of ['new_tool', 'constructor']) {
    const claims = [];
    createAnthropicMessagesAdapter((c) => claims.push(c)).feed({ type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', name } });
    assert.equal(claims.at(-1).detail, name);
  }
});
