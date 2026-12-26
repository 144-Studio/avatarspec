// Live test: OpenAI Responses API through OpenRouter's /responses route, plain fetch. One fake function tool,
// two requests at most (the second carries the whole conversation plus the function call output).
import { sse, requestInit, responseError, SHORT, WEATHER_TOOL, weatherResult } from '../lib/common.mjs';
import { createOpenAIResponsesAdapter } from '../../../../adapters/openai-responses.mjs';

export const name = 'openai-responses';
export const expected = ['thinking', 'working', 'thinking', 'speaking', 'idle'];

export async function run({ baseUrl, key, model, record, log }) {
  const claims = [];
  const adapter = createOpenAIResponsesAdapter((c) => claims.push(c));
  let input = [{ role: 'user', content: SHORT.prompt }];
  const tools = [{ type: 'function', name: WEATHER_TOOL.name, description: WEATHER_TOOL.description, parameters: WEATHER_TOOL.parameters }];
  for (let round = 0; round < 2; round++) {
    const res = await fetch(`${baseUrl}/responses`, requestInit(key, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, input, tools, stream: true, max_output_tokens: SHORT.maxTokens }),
    }));
    if (!res.ok || !res.body) throw await responseError('responses', res);
    const pending = [];
    for await (const { data } of sse(res.body)) {
      if (data === '[DONE]') break;
      let ev; try { ev = JSON.parse(data); } catch { continue; }
      record.push(ev);
      adapter.feed(ev);
      if (ev.type === 'response.output_item.done' && ev.item?.type === 'function_call') pending.push(ev.item);
    }
    if (pending.length === 0) break;
    input = [
      ...input,
      ...pending.map((item) => ({ type: 'function_call', call_id: item.call_id, name: item.name, arguments: item.arguments ?? '{}' })),
      ...pending.map((item) => { let a = {}; try { a = JSON.parse(item.arguments || '{}'); } catch {} return { type: 'function_call_output', call_id: item.call_id, output: weatherResult(a) }; }),
    ];
    log(`${name}: function call answered, second request`);
  }
  return claims;
}
