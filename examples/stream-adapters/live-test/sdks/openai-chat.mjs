// Live test: OpenAI Chat Completions through OpenRouter, plain fetch. One fake tool, two requests at most.
import { sse, requestInit, responseError, SHORT, WEATHER_TOOL, weatherResult } from '../lib/common.mjs';
import { createOpenAIChatAdapter } from '../../../../adapters/openai-chat.mjs';

export const name = 'openai-chat';
export const expected = ['thinking', 'working', 'thinking', 'speaking', 'idle'];

export async function run({ baseUrl, key, model, record, log }) {
  const claims = [];
  const adapter = createOpenAIChatAdapter((c) => claims.push(c));
  const messages = [{ role: 'user', content: SHORT.prompt }];
  const tools = [{ type: 'function', function: WEATHER_TOOL }];
  for (let round = 0; round < 2; round++) {
    const res = await fetch(`${baseUrl}/chat/completions`, requestInit(key, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, messages, tools, stream: true, max_tokens: SHORT.maxTokens }),
    }));
    if (!res.ok || !res.body) throw await responseError('chat/completions', res);
    const calls = new Map();
    let finish = null;
    for await (const { data } of sse(res.body)) {
      if (data === '[DONE]') break;
      let chunk; try { chunk = JSON.parse(data); } catch { continue; }
      record.push(chunk);
      adapter.feed(chunk);
      const c = chunk.choices?.[0];
      if (!c) continue;
      for (const t of c.delta?.tool_calls ?? []) {
        const cur = calls.get(t.index) ?? { id: t.id, name: '', arguments: '' };
        if (t.id) cur.id = t.id; if (t.function?.name) cur.name += t.function.name; if (t.function?.arguments) cur.arguments += t.function.arguments;
        calls.set(t.index, cur);
      }
      if (c.finish_reason) finish = c.finish_reason;
    }
    if (finish !== 'tool_calls' || calls.size === 0) break;
    const toolCalls = [...calls.values()].map((t) => ({ id: t.id, type: 'function', function: { name: t.name, arguments: t.arguments } }));
    messages.push({ role: 'assistant', content: null, tool_calls: toolCalls });
    for (const t of toolCalls) { let a = {}; try { a = JSON.parse(t.function.arguments || '{}'); } catch {} messages.push({ role: 'tool', tool_call_id: t.id, content: weatherResult(a) }); }
    log(`${name}: tool call answered, second request`);
  }
  return claims;
}
