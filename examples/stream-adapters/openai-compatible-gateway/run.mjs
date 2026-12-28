#!/usr/bin/env node
// Plain OpenAI-compatible Chat Completions stream → Avatar Spec. No SDK: `fetch`, SSE lines, JSON chunks.
// Works unchanged against OpenAI, OpenRouter, the Vercel AI Gateway and the Cloudflare AI Gateway.
//
//   node run.mjs                                            replay fixtures/openai-chat-tool-call-openrouter-live.jsonl (recorded)
//   node run.mjs --fixture fixtures/openai-chat-tool-call.jsonl     the same shape, hand-written
//   node run.mjs --fixture fixtures/openrouter-mid-stream-error.jsonl
//   OPENAI_COMPAT_BASE_URL=https://api.openai.com/v1 OPENAI_COMPAT_API_KEY=… OPENAI_MODEL=… node run.mjs --live
//     base URLs: OpenAI https://api.openai.com/v1 · OpenRouter https://openrouter.ai/api/v1 ·
//     Vercel AI Gateway https://ai-gateway.vercel.sh/v1 · Cloudflare AI Gateway https://gateway.ai.cloudflare.com/v1/<account>/<gateway>/openai
//
// Live mode sends one request with a `get_weather` tool; if the model calls it, a fixed answer goes back and the
// model is called again. Then open the printed URL. Apache-2.0.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AvatarProducer } from '../../../adapters/producer.mjs';
import { startServer, replayFixture, bind, parseArgs, summarise } from '../lib/serve.mjs';
import { createOpenAIChatAdapter } from '../../../adapters/openai-chat.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = parseArgs(process.argv.slice(2));
const port = Number(args.port ?? 8474);
const AGENT = 'scout';

const producer = new AvatarProducer({ producer: 'urn:avatarspec:example:openai-compatible-gateway' });
producer.addAgent(AGENT, { name: 'Gateway', package: { id: 'urn:avatarspec:example:minimal-l0', level: 'L0' } });
const { broadcastSource, close } = await startServer({ producer, port, open: '/examples/stream-adapters/openai-compatible-gateway/' });

if (args.live === 'true') await live(); else await fixture();

async function fixture() {
  const file = path.resolve(here, args.fixture ?? 'fixtures/openai-chat-tool-call-openrouter-live.jsonl');
  console.log(`fixture mode: ${path.relative(here, file)} (loops; Ctrl-C to stop)`);
  await replayFixture({ text: await readFile(file, 'utf8'), producer, agentId: AGENT, createAdapter: createOpenAIChatAdapter, broadcastSource, intervalMs: Number(args.interval ?? 400) });
}

/** Read an SSE body and yield each `data:` payload (comment lines such as `: OPENROUTER PROCESSING` are skipped). */
async function* sseData(body) {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
      if (data) yield data;
    }
  }
}

async function live() {
  const base = process.env.OPENAI_COMPAT_BASE_URL, key = process.env.OPENAI_COMPAT_API_KEY, model = process.env.OPENAI_MODEL;
  if (!base || !key || !model) { console.error('live mode needs OPENAI_COMPAT_BASE_URL, OPENAI_COMPAT_API_KEY and OPENAI_MODEL'); process.exit(2); }
  const adapter = bind(producer, AGENT, createOpenAIChatAdapter);
  const tools = [{ type: 'function', function: { name: 'get_weather', description: 'Current weather for a city.', parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] } } }];
  const messages = [{ role: 'user', content: args.prompt ?? 'What is the weather in Reykjavik right now? Use the tool, then answer in one sentence.' }];

  for (let round = 0; round < 3; round++) {
    const res = await fetch(`${base.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages, tools, stream: true, stream_options: { include_usage: true } }),
    });
    if (!res.ok || !res.body) { console.error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`); adapter.feed({ error: { code: res.status, message: 'request failed' } }); break; }
    const calls = new Map(); // index -> { id, name, arguments }
    let text = '', finish = null;
    for await (const data of sseData(res.body)) {
      if (data === '[DONE]') break;
      let chunk; try { chunk = JSON.parse(data); } catch { continue; }
      broadcastSource(summarise(chunk));
      adapter.feedSse(data);
      const c = chunk.choices?.[0];
      if (!c) continue;
      if (c.delta?.content) text += c.delta.content;
      for (const t of c.delta?.tool_calls ?? []) {
        const cur = calls.get(t.index) ?? { id: t.id, name: '', arguments: '' };
        if (t.id) cur.id = t.id; if (t.function?.name) cur.name += t.function.name; if (t.function?.arguments) cur.arguments += t.function.arguments;
        calls.set(t.index, cur);
      }
      if (c.finish_reason) finish = c.finish_reason;
    }
    if (finish !== 'tool_calls' || calls.size === 0) { console.log(`answer: ${text}`); break; }
    const toolCalls = [...calls.values()].map((t) => ({ id: t.id, type: 'function', function: { name: t.name, arguments: t.arguments } }));
    messages.push({ role: 'assistant', content: null, tool_calls: toolCalls });
    for (const t of toolCalls) messages.push({ role: 'tool', tool_call_id: t.id, content: JSON.stringify({ city: JSON.parse(t.function.arguments || '{}').city ?? '?', tempF: 71, sky: 'clear' }) });
  }
  console.log('turn finished; the page keeps showing the final state. Ctrl-C to stop.');
}

process.on('SIGINT', async () => { producer.close(); await close(); process.exit(0); });
