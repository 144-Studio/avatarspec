// node --test examples/stream-adapters/openai-responses/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFixture, runFixture } from '../test/helpers.mjs';

const fx = (name) => loadFixture(new URL(`./fixtures/${name}`, import.meta.url));

test('reasoning → web search → speaking → idle', async () => {
  const { states, claims } = runFixture('openai-responses', await fx('openai-responses-web-search.jsonl'));
  assert.deepEqual(states, ['thinking', 'working', 'thinking', 'speaking', 'idle']);
  assert.ok(claims.some((c) => c.detail === 'Searching the web'));
});

test('hosted MCP approval: needs-you held through response.completed, then the call runs and the answer streams', async () => {
  const { states, claims } = runFixture('openai-responses', await fx('openai-responses-mcp-approval.jsonl'));
  assert.deepEqual(states, ['thinking', 'working', 'thinking', 'needs-you/approval', 'thinking', 'working', 'thinking', 'speaking', 'idle']);
  assert.ok(claims.some((c) => c.state === 'needs-you' && c.detail === 'delete_rows'));
});

test('failed, incomplete and error events', () => {
  assert.deepEqual(runFixture('openai-responses', [{ type: 'response.created', response: {} }, { type: 'response.failed', response: { status: 'failed' } }]).states, ['thinking', 'error/failed']);
  assert.deepEqual(runFixture('openai-responses', [{ type: 'response.created', response: {} }, { type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' } } }]).states, ['thinking', 'error/failed']);
  assert.deepEqual(runFixture('openai-responses', [{ type: 'response.created', response: {} }, { type: 'response.incomplete', response: { incomplete_details: { reason: 'steered' } } }]).states, ['thinking', 'idle']);
  assert.deepEqual(runFixture('openai-responses', [{ type: 'error', code: 'server_error', message: 'x' }]).states, ['error/failed']);
});

test('recorded through OpenRouter: function call → working; the second response → speaking → idle', async () => {
  const { states, claims } = runFixture('openai-responses', await fx('openai-responses-function-call-openrouter-live.jsonl'));
  assert.deepEqual(states, ['thinking', 'working', 'thinking', 'speaking', 'idle']);
  assert.ok(claims.some((c) => c.state === 'working' && c.detail === 'get_weather'));
});
