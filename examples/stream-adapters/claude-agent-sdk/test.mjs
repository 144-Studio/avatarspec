// node --test examples/stream-adapters/claude-agent-sdk/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFixture, runFixture } from '../test/helpers.mjs';

const fx = (name) => loadFixture(new URL(`./fixtures/${name}`, import.meta.url));

test('recorded SDK 0.3.304 stream: starts idle, shows working and speaking, ends idle, no error', async () => {
  const { states } = runFixture('claude-agent-sdk', await fx('claude-agent-sdk-helper-burst-0.3.304.jsonl'));
  assert.equal(states[0], 'idle');
  assert.ok(states.includes('working'));
  assert.ok(states.includes('speaking'));
  assert.equal(states.at(-1), 'idle');
  assert.ok(!states.some((s) => s.startsWith('error')));
});

test('recorded run through OpenRouter: the tool call and the answer; no permission prompt, the tool was pre-allowed', async () => {
  const { states, claims } = runFixture('claude-agent-sdk', await fx('claude-agent-sdk-weather-openrouter-live.jsonl'));
  assert.deepEqual(states, ['thinking', 'idle', 'thinking', 'working', 'thinking', 'speaking', 'idle']);
  assert.ok(claims.some((c) => c.state === 'working' && c.detail === 'mcp__fake__get_weather'), 'the tool name surfaces as detail');
  assert.ok(!states.some((s) => s.startsWith('needs-you') || s.startsWith('error')));
});

test('permission prompt (hand-written fixture): needs-you/approval between working and the tool run', async () => {
  const { states, claims } = runFixture('claude-agent-sdk', await fx('claude-agent-sdk-permission.jsonl'));
  assert.deepEqual(states, ['idle', 'thinking', 'working', 'needs-you/approval', 'working', 'thinking', 'speaking', 'idle']);
  assert.ok(claims.some((c) => c.state === 'working' && c.detail === 'Bash'), 'tool name surfaces as detail');
});

test('session_state_changed requires_action alone is enough for needs-you; auth and rate limit map too', () => {
  const r = runFixture('claude-agent-sdk', [
    { type: 'system', subtype: 'init' },
    { type: 'system', subtype: 'session_state_changed', state: 'running' },
    { type: 'system', subtype: 'session_state_changed', state: 'requires_action' },
    { type: 'system', subtype: 'session_state_changed', state: 'running' },
    { type: 'auth_status', isAuthenticating: true, output: [] },
    { type: 'auth_status', isAuthenticating: false, output: [] },
    { type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'five_hour' } },
    { type: 'result', subtype: 'error_max_turns', is_error: true, errors: [] },
  ]);
  assert.deepEqual(r.states, ['idle', 'thinking', 'needs-you/approval', 'thinking', 'needs-you/auth', 'idle', 'offline/limit', 'error/stuck']);
});

test('subagent traffic is ignored by default', () => {
  const r = runFixture('claude-agent-sdk', [
    { type: 'system', subtype: 'init' },
    { type: 'assistant', parent_tool_use_id: 'toolu_parent', message: { content: [{ type: 'text', text: 'helper says hi' }] } },
    { type: 'tool_progress', parent_tool_use_id: 'toolu_parent', tool_name: 'Read' },
  ]);
  assert.deepEqual(r.states, ['idle']);
});
