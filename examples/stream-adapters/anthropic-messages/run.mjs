#!/usr/bin/env node
// Anthropic Messages API stream → Avatar Spec. Fixture mode by default; live mode with --live.
//
//   node run.mjs                                   replay fixtures/anthropic-messages-tool-use-openrouter-live.jsonl (recorded)
//   node run.mjs --fixture fixtures/anthropic-messages-refusal.jsonl   hand-written: thinking, web search, a refusal
//   ANTHROPIC_API_KEY=… node run.mjs --live        stream one real message (thinking + web search + text)
//   ANTHROPIC_BASE_URL=https://ai-gateway.vercel.sh node run.mjs --live   the same through a gateway's Anthropic route
//
// Live mode needs `npm install --ignore-scripts @anthropic-ai/sdk`. Then open the printed URL. Apache-2.0.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AvatarProducer } from '../../../adapters/producer.mjs';
import { startServer, replayFixture, bind, parseArgs, summarise } from '../lib/serve.mjs';
import { createAnthropicMessagesAdapter } from '../../../adapters/anthropic-messages.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = parseArgs(process.argv.slice(2));
const port = Number(args.port ?? 8475);
const AGENT = 'scout';

const producer = new AvatarProducer({ producer: 'urn:avatarspec:example:anthropic-messages' });
producer.addAgent(AGENT, { name: 'Archivist', package: { id: 'urn:avatarspec:sample:moods-states', level: 'L1' } });
const { broadcastSource, close } = await startServer({ producer, port, open: '/examples/stream-adapters/anthropic-messages/' });

if (args.live === 'true') await live(); else await fixture();

async function fixture() {
  const file = path.resolve(here, args.fixture ?? 'fixtures/anthropic-messages-tool-use-openrouter-live.jsonl');
  console.log(`fixture mode: ${path.relative(here, file)} (loops; Ctrl-C to stop)`);
  await replayFixture({ text: await readFile(file, 'utf8'), producer, agentId: AGENT, createAdapter: createAnthropicMessagesAdapter, broadcastSource, intervalMs: Number(args.interval ?? 400) });
}

async function live() {
  if (!process.env.ANTHROPIC_API_KEY) { console.error('live mode needs ANTHROPIC_API_KEY in the environment'); process.exit(2); }
  let Anthropic;
  try { Anthropic = (await import('@anthropic-ai/sdk')).default; } catch { console.error('live mode needs: npm install --ignore-scripts @anthropic-ai/sdk'); process.exit(2); }
  const client = new Anthropic(); // reads ANTHROPIC_API_KEY and ANTHROPIC_BASE_URL from the environment
  const adapter = bind(producer, AGENT, createAnthropicMessagesAdapter);
  const model = process.env.ANTHROPIC_MODEL ?? 'claude-sonnet-4-5';
  const stream = client.messages.stream({
    model,
    max_tokens: 1024,
    thinking: { type: 'enabled', budget_tokens: 1024 },
    tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 1 }],
    messages: [{ role: 'user', content: args.prompt ?? 'In one sentence: what are the opening hours of the Rijksmuseum in Amsterdam? Search the web first.' }],
  });
  for await (const ev of stream) { broadcastSource(summarise(ev)); adapter.feed(ev); }
  const final = await stream.finalMessage();
  console.log(`stop_reason: ${final.stop_reason}`);
  console.log('message finished; the page keeps showing the final state. Ctrl-C to stop.');
}

process.on('SIGINT', async () => { producer.close(); await close(); process.exit(0); });
