#!/usr/bin/env node
// Vercel AI SDK UI message stream → Avatar Spec. Fixture mode by default; live mode with --live.
//
//   node run.mjs                                   replay fixtures/vercel-ui-stream-approval-openrouter-live.jsonl (recorded)
//   node run.mjs --fixture fixtures/vercel-ui-stream-approval.jsonl   hand-written, with a reasoning part and an approval reason
//   OPENAI_API_KEY=… OPENAI_MODEL=… node run.mjs --live   run streamText with a tool that needs approval
//   AI_GATEWAY_API_KEY=… node run.mjs --live --gateway     the same through the Vercel AI Gateway provider
//
// Live mode needs `npm install --ignore-scripts ai @ai-sdk/openai zod` (AI SDK 7). It consumes the UI message
// stream server-side (the same parts a browser gets from toUIMessageStreamResponse), answers the approval in this
// terminal, and resubmits; that pause is `needs-you`. Then open the printed URL. Apache-2.0.

import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AvatarProducer } from '../../../adapters/producer.mjs';
import { startServer, replayFixture, bind, parseArgs, summarise } from '../lib/serve.mjs';
import { createVercelUiStreamAdapter } from '../../../adapters/vercel-ui-stream.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = parseArgs(process.argv.slice(2));
const port = Number(args.port ?? 8473);
const AGENT = 'scout';

const producer = new AvatarProducer({ producer: 'urn:avatarspec:example:vercel-ai-chat' });
producer.addAgent(AGENT, { name: 'Assistant', package: { id: 'urn:avatarspec:generator:dicebear-open-peeps-states', level: 'L1' } });
const { broadcastSource, close } = await startServer({ producer, port, open: '/examples/stream-adapters/vercel-ai-chat/' });

if (args.live === 'true') await live(); else await fixture();

async function fixture() {
  const file = path.resolve(here, args.fixture ?? 'fixtures/vercel-ui-stream-approval-openrouter-live.jsonl');
  console.log(`fixture mode: ${path.relative(here, file)} (loops; Ctrl-C to stop)`);
  await replayFixture({ text: await readFile(file, 'utf8'), producer, agentId: AGENT, createAdapter: createVercelUiStreamAdapter, broadcastSource, intervalMs: Number(args.interval ?? 400) });
}

async function live() {
  const useGateway = args.gateway === 'true';
  if (useGateway ? !process.env.AI_GATEWAY_API_KEY : !(process.env.OPENAI_API_KEY && process.env.OPENAI_MODEL)) {
    console.error(useGateway ? 'live --gateway needs AI_GATEWAY_API_KEY (and optionally OPENAI_MODEL as a gateway model id)' : 'live mode needs OPENAI_API_KEY and OPENAI_MODEL');
    process.exit(2);
  }
  let ai, provider, z;
  try {
    ai = await import('ai');
    z = (await import('zod')).z;
    provider = useGateway ? null : (await import('@ai-sdk/openai')).openai;
  } catch { console.error('live mode needs: npm install --ignore-scripts ai @ai-sdk/openai zod'); process.exit(2); }
  const { streamText, tool, readUIMessageStream } = ai;
  const model = useGateway ? (process.env.OPENAI_MODEL ?? 'openai/gpt-5') : provider(process.env.OPENAI_MODEL); // a string model id goes through the AI Gateway
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const adapter = bind(producer, AGENT, createVercelUiStreamAdapter);

  const deleteBranch = tool({
    description: 'Delete a git branch.',
    inputSchema: z.object({ name: z.string() }),
    execute: async ({ name }) => ({ deleted: name }),
  });
  const messages = [{ role: 'user', parts: [{ type: 'text', text: args.prompt ?? 'Delete the branch old/experiment and confirm in one sentence.' }] }];

  for (;;) {
    const result = streamText({
      model,
      tools: { deleteBranch },
      toolApproval: { deleteBranch: 'user-approval' },
      messages: await ai.convertToModelMessages(messages),
    });
    // One branch of the UI message stream feeds the adapter part by part; the other rebuilds the assistant
    // UIMessage so it can be resubmitted with the approval answers (what useChat does in a browser).
    const [forAdapter, forMessage] = result.toUIMessageStream().tee();
    const pending = [];
    let last;
    const rebuilt = (async () => { for await (const msg of readUIMessageStream({ stream: forMessage })) last = msg; })();
    for await (const part of forAdapter) {
      broadcastSource(summarise(part));
      adapter.feed(part);
      if (part.type === 'tool-approval-request') pending.push(part);
    }
    await rebuilt;
    if (pending.length === 0) break;
    const assistant = last ?? { role: 'assistant', parts: [] };
    for (const req of pending) {
      const answer = (await rl.question(`approve tool call ${req.toolCallId}? [y/N] `)).trim().toLowerCase();
      const approved = answer === 'y' || answer === 'yes';
      // Mirror useChat().addToolApprovalResponse(): the tool part gains its approval response.
      for (const p of assistant.parts) if (p.approval?.id === req.approvalId || p.toolCallId === req.toolCallId) p.approval = { id: req.approvalId, approved };
      adapter.feed({ type: 'tool-approval-response', approvalId: req.approvalId, approved });
    }
    messages.push(assistant);
  }
  rl.close();
  console.log('turn finished; the page keeps showing the final state. Ctrl-C to stop.');
}

process.on('SIGINT', async () => { producer.close(); await close(); process.exit(0); });
