// node --test examples/stream-adapters/openai-agents/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFixture, runFixture } from '../test/helpers.mjs';
import { createOpenAIAgentsAdapter } from '../../../adapters/openai-agents.mjs';

const fx = (name) => loadFixture(new URL(`./fixtures/${name}`, import.meta.url));

test('handoff → greet; approval → needs-you; resume → working; done → idle', async () => {
  const { states, claims } = runFixture('openai-agents', await fx('openai-agents-handoff-approval.jsonl'));
  assert.ok(claims.some((c) => c.event === 'greet' && c.target === 'Deployer'));
  assert.deepEqual(states, ['thinking', 'working', 'thinking', 'working', 'needs-you/approval', 'working', 'thinking', 'speaking', 'idle']);
  assert.ok(claims.some((c) => c.state === 'working' && c.detail === 'deploy_production'));
});

test('Python shape: no approval event; onCompleted(interruptions) raises needs-you; rejection → thinking', () => {
  const claims = [];
  const a = createOpenAIAgentsAdapter((c) => claims.push(c));
  a.feed({ type: 'raw_response_event', data: { type: 'response.created', response: { status: 'in_progress', output: [] } } });
  a.feed({ type: 'run_item_stream_event', name: 'tool_called', item: { raw_item: { type: 'function_call', name: 'deploy_production' } } });
  a.onCompleted([{}]);
  a.onResumed(false);
  a.onCompleted([]);
  assert.deepEqual(claims.map((c) => c.state), ['thinking', 'working', 'needs-you', 'thinking', 'idle']);
});

test('thrown errors map to causes', () => {
  const causes = [];
  const a = createOpenAIAgentsAdapter((c) => causes.push(c.cause));
  a.onError({ name: 'MaxTurnsExceededError' });
  a.onError({ name: 'InputGuardrailTripwireTriggered' });
  a.onError({ name: 'ModelTimeoutError' });
  a.onError({ name: 'ToolCallError' });
  assert.deepEqual(causes, ['stuck', 'refused', 'timed-out', 'failed']);
});

test('recorded through OpenRouter: approval → needs-you; resume → working; answer → speaking → idle', async () => {
  const { states, claims } = runFixture('openai-agents', await fx('openai-agents-approval-openrouter-live.jsonl'));
  assert.deepEqual(states, ['thinking', 'working', 'needs-you/approval', 'working', 'thinking', 'speaking', 'idle']);
  assert.ok(claims.some((c) => c.state === 'needs-you' && c.detail === 'get_weather'));
});
