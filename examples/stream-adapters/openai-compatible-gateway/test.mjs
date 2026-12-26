// node --test examples/stream-adapters/openai-compatible-gateway/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFixture, runFixture } from '../test/helpers.mjs';
import { createOpenAIChatAdapter } from '../../../adapters/openai-chat.mjs';
import { createOpenAIResponsesAdapter } from '../../../adapters/openai-responses.mjs';

const fx = (name) => loadFixture(new URL(`./fixtures/${name}`, import.meta.url));

test('chat completions: tool call → working, answer → speaking, stop → idle; usage-only chunk is harmless', async () => {
  const { states, claims } = runFixture('openai-chat', await fx('openai-chat-tool-call.jsonl'));
  assert.deepEqual(states, ['thinking', 'working', 'thinking', 'speaking', 'idle']);
  assert.ok(claims.some((c) => c.detail === 'get_weather'));
});

test('OpenRouter extras: reasoning delta → thinking; mid-stream error chunk → error/failed', async () => {
  const { states } = runFixture('openai-chat', await fx('openrouter-mid-stream-error.jsonl'));
  assert.deepEqual(states, ['thinking', 'speaking', 'error/failed']);
});

test('feedSse skips [DONE] and comment payloads, parses JSON', () => {
  const claims = [];
  const a = createOpenAIChatAdapter((c) => claims.push(c));
  a.feedSse('[DONE]');
  a.feedSse('');
  a.feedSse('{"choices":[{"index":0,"delta":{"content":"hi"},"finish_reason":null}]}');
  a.feedSse('{"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}');
  assert.deepEqual(claims.map((c) => c.state), ['thinking', 'speaking', 'idle']);
});

test('responses API through the same gateway: reasoning → web search → speaking → idle', async () => {
  const events = await fx('openai-responses-web-search.jsonl');
  const claims = [];
  const a = createOpenAIResponsesAdapter((c) => claims.push(c));
  for (const ev of events) if (!('__wait' in ev)) a.feed(ev);
  const states = claims.map((c) => c.state).filter((s, i, arr) => s !== arr[i - 1]);
  assert.deepEqual(states, ['thinking', 'working', 'thinking', 'speaking', 'idle']);
  assert.ok(claims.some((c) => c.detail === 'Searching the web'));
});

test('a finish chunk repeated with usage and a non-empty choices array is not a new turn', () => {
  // OpenRouter sends the usage chunk this way; OpenAI sends `choices: []`. Both must be silent.
  const repeated = runFixture('openai-chat', [
    { choices: [{ index: 0, delta: { role: 'assistant', content: 'hi' }, finish_reason: null }] },
    { choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: 'stop' }] },
    { choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } },
  ]).states;
  assert.deepEqual(repeated, ['thinking', 'speaking', 'idle']);
  const afterTool = runFixture('openai-chat', [
    { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'get_weather', arguments: '{}' } }] }, finish_reason: null }] },
    { choices: [{ index: 0, delta: { content: '' }, finish_reason: 'tool_calls' }] },
    { choices: [{ index: 0, delta: { content: '' }, finish_reason: 'tool_calls' }], usage: { total_tokens: 2 } },
    { choices: [{ index: 0, delta: { content: 'It is clear.' }, finish_reason: null }] },
    { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
  ]).states;
  assert.deepEqual(afterTool, ['thinking', 'working', 'thinking', 'speaking', 'idle']);
  // A single finish chunk that itself carries usage is still the finish.
  const single = runFixture('openai-chat', [
    { choices: [{ index: 0, delta: { content: 'hi' }, finish_reason: null }] },
    { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { total_tokens: 2 } },
  ]).states;
  assert.deepEqual(single, ['thinking', 'speaking', 'idle']);
});

test('the same chunk as the first and only one of a reply is a real finish', () => {
  // A filter that stops the reply before any text must still show, and a bare stop must still end the turn.
  const filteredOnly = runFixture('openai-chat', [
    { choices: [{ index: 0, delta: {}, finish_reason: 'content_filter' }], usage: { total_tokens: 2 } },
  ]).states;
  assert.deepEqual(filteredOnly, ['thinking', 'error/failed']);
  const stopOnly = runFixture('openai-chat', [
    { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { total_tokens: 2 } },
  ]).states;
  assert.deepEqual(stopOnly, ['thinking', 'idle']);
  // After an ignored repeat, the next reply's filtered first chunk still maps.
  const repeatThenFiltered = runFixture('openai-chat', [
    { choices: [{ index: 0, delta: { content: 'hi' }, finish_reason: null }] },
    { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
    { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { total_tokens: 2 } },
    { choices: [{ index: 0, delta: {}, finish_reason: 'content_filter' }], usage: { total_tokens: 2 } },
  ]).states;
  assert.deepEqual(repeatThenFiltered, ['thinking', 'speaking', 'idle', 'thinking', 'error/failed']);
});

test('recorded through OpenRouter: the same states as the hand-written fixture', async () => {
  const { states, claims } = runFixture('openai-chat', await fx('openai-chat-tool-call-openrouter-live.jsonl'));
  assert.deepEqual(states, ['thinking', 'working', 'thinking', 'speaking', 'idle']);
  assert.ok(claims.some((c) => c.detail === 'get_weather'));
});
