#!/usr/bin/env node
// OpenAI Responses API stream → Avatar Spec. Fixture mode by default; live mode with --live.
//
//   node run.mjs                                                   replay fixtures/openai-responses-function-call-openrouter-live.jsonl (recorded)
//   node run.mjs --fixture fixtures/openai-responses-web-search.jsonl   hand-written: reasoning, web search, answer
//   node run.mjs --fixture fixtures/openai-responses-mcp-approval.jsonl   a hosted-MCP approval request (needs-you)
//   OPENAI_API_KEY=… OPENAI_MODEL=… node run.mjs --live            stream one real response with the web_search tool
//   OPENAI_BASE_URL=https://ai-gateway.vercel.sh/v1 … node run.mjs --live   the same through a gateway's /responses route
//
// Live mode needs `npm install --ignore-scripts openai`. Then open the printed URL. Apache-2.0.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AvatarProducer } from '../../../adapters/producer.mjs';
import { startServer, replayFixture, bind, parseArgs, summarise } from '../lib/serve.mjs';
import { createOpenAIResponsesAdapter } from '../../../adapters/openai-responses.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = parseArgs(process.argv.slice(2));
const port = Number(args.port ?? 8477);
const AGENT = 'scout';

const producer = new AvatarProducer({ producer: 'urn:avatarspec:example:openai-responses' });
producer.addAgent(AGENT, { name: 'Researcher', package: { id: 'urn:avatarspec:generator:dicebear-lorelei-states', level: 'L1' } });
const { broadcastSource, close } = await startServer({ producer, port, open: '/examples/stream-adapters/openai-responses/' });

if (args.live === 'true') await live(); else await fixture();

async function fixture() {
  const file = path.resolve(here, args.fixture ?? 'fixtures/openai-responses-function-call-openrouter-live.jsonl');
  console.log(`fixture mode: ${path.relative(here, file)} (loops; Ctrl-C to stop)`);
  await replayFixture({ text: await readFile(file, 'utf8'), producer, agentId: AGENT, createAdapter: createOpenAIResponsesAdapter, broadcastSource, intervalMs: Number(args.interval ?? 400) });
}

async function live() {
  if (!process.env.OPENAI_API_KEY || !process.env.OPENAI_MODEL) { console.error('live mode needs OPENAI_API_KEY and OPENAI_MODEL in the environment (OPENAI_BASE_URL optional)'); process.exit(2); }
  let OpenAI;
  try { OpenAI = (await import('openai')).default; } catch { console.error('live mode needs: npm install --ignore-scripts openai'); process.exit(2); }
  const client = new OpenAI(); // reads OPENAI_API_KEY and OPENAI_BASE_URL from the environment
  const adapter = bind(producer, AGENT, createOpenAIResponsesAdapter);
  const stream = await client.responses.create({
    model: process.env.OPENAI_MODEL,
    stream: true,
    tools: [{ type: 'web_search' }],
    input: args.prompt ?? 'In one sentence: when does the Rijksmuseum in Amsterdam open on Saturdays? Search the web first.',
  });
  for await (const ev of stream) { broadcastSource(summarise(ev)); adapter.feed(ev); }
  console.log('response finished; the page keeps showing the final state. Ctrl-C to stop.');
}

process.on('SIGINT', async () => { producer.close(); await close(); process.exit(0); });
