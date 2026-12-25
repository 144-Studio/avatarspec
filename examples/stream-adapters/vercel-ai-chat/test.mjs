// node --test examples/stream-adapters/vercel-ai-chat/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFixture, runFixture } from '../test/helpers.mjs';

const fx = (name) => loadFixture(new URL(`./fixtures/${name}`, import.meta.url));

test('tool approval holds needs-you past finish; approval → working → thinking → speaking → idle', async () => {
  const { states, claims } = runFixture('vercel-ui-stream', await fx('vercel-ui-stream-approval.jsonl'));
  assert.deepEqual(states, ['thinking', 'working', 'needs-you/approval', 'working', 'thinking', 'speaking', 'idle']);
  assert.ok(claims.some((c) => c.state === 'needs-you' && c.detail === 'Deleting a branch'), 'the approval reason surfaces as detail');
});

test('finishReason length → error/failed; abort → idle; denied approval → thinking', () => {
  assert.deepEqual(runFixture('vercel-ui-stream', [{ type: 'start' }, { type: 'text-delta', id: 't', delta: 'x' }, { type: 'finish', finishReason: 'length' }]).states, ['thinking', 'speaking', 'error/failed']);
  assert.deepEqual(runFixture('vercel-ui-stream', [{ type: 'start' }, { type: 'abort' }]).states, ['thinking', 'idle']);
  assert.deepEqual(runFixture('vercel-ui-stream', [
    { type: 'start' }, { type: 'tool-input-available', toolCallId: 'c', toolName: 'rm' }, { type: 'tool-approval-request', approvalId: 'a', toolCallId: 'c' },
    { type: 'finish', finishReason: 'interrupted' }, { type: 'tool-approval-response', approvalId: 'a', approved: false }, { type: 'start' }, { type: 'tool-output-denied', toolCallId: 'c' },
    { type: 'text-delta', id: 't', delta: 'ok' }, { type: 'finish', finishReason: 'stop' },
  ]).states, ['thinking', 'working', 'needs-you/approval', 'thinking', 'speaking', 'idle']);
});

test('data-*, source-*, file and custom parts produce no claim', () => {
  const { claims } = runFixture('vercel-ui-stream', [{ type: 'data-avatarspec', data: {} }, { type: 'source-url', sourceId: 's', url: 'https://example.com' }, { type: 'file', url: 'x', mediaType: 'text/plain' }, { type: 'custom', kind: 'x.y' }]);
  assert.equal(claims.length, 0);
});

test('recorded through OpenRouter: approval ends the turn, needs-you stands, the resubmit runs the tool and answers', async () => {
  const { states, claims } = runFixture('vercel-ui-stream', await fx('vercel-ui-stream-approval-openrouter-live.jsonl'));
  assert.deepEqual(states, ['thinking', 'working', 'needs-you/approval', 'working', 'thinking', 'speaking', 'idle']);
  assert.ok(claims.some((c) => c.state === 'working' && c.detail === 'get_weather'));
});
