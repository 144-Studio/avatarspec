// Live test: Anthropic Messages through OpenRouter's Anthropic-shaped route (<base>/messages), plain fetch with the
// SSE events the SDK would see. One fake tool, two requests at most. OpenRouter accepts the key as a Bearer token.
import { sse, requestInit, responseError, SHORT, WEATHER_TOOL, weatherResult } from '../lib/common.mjs';
import { createAnthropicMessagesAdapter } from '../../../../adapters/anthropic-messages.mjs';

export const name = 'anthropic-messages';
export const expected = ['thinking', 'working', 'thinking', 'speaking', 'idle'];

export async function run({ baseUrl, key, model, record, log }) {
  const claims = [];
  const adapter = createAnthropicMessagesAdapter((c) => claims.push(c), { endOfTurn: 'defer' });
  const messages = [{ role: 'user', content: SHORT.prompt }];
  const tools = [{ name: WEATHER_TOOL.name, description: WEATHER_TOOL.description, input_schema: WEATHER_TOOL.parameters }];
  for (let round = 0; round < 2; round++) {
    const res = await fetch(`${baseUrl}/messages`, requestInit(key, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, messages, tools, stream: true, max_tokens: SHORT.maxTokens }),
    }));
    if (!res.ok || !res.body) throw await responseError('messages', res);
    const blocks = [];
    let stop = null;
    for await (const { data } of sse(res.body)) {
      let ev; try { ev = JSON.parse(data); } catch { continue; }
      record.push(ev);
      adapter.feed(ev);
      if (ev.type === 'content_block_start') blocks[ev.index] = { ...ev.content_block, json: '' };
      if (ev.type === 'content_block_delta' && ev.delta?.type === 'input_json_delta' && blocks[ev.index]) blocks[ev.index].json += ev.delta.partial_json;
      if (ev.type === 'message_delta') stop = ev.delta?.stop_reason ?? stop;
    }
    const toolUses = blocks.filter((b) => b && b.type === 'tool_use');
    if (stop !== 'tool_use' || toolUses.length === 0) { claims.push({ state: 'idle' }); break; }
    messages.push({ role: 'assistant', content: toolUses.map((b) => { let input = {}; try { input = JSON.parse(b.json || '{}'); } catch {} return { type: 'tool_use', id: b.id, name: b.name, input }; }) });
    messages.push({ role: 'user', content: toolUses.map((b) => { let input = {}; try { input = JSON.parse(b.json || '{}'); } catch {} return { type: 'tool_result', tool_use_id: b.id, content: weatherResult(input) }; }) });
    claims.push({ state: 'thinking' });
    log(`${name}: tool use answered, second request`);
  }
  return claims;
}
