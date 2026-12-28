#!/usr/bin/env node
// OpenAI Agents SDK (JavaScript) → Avatar Spec. Fixture mode by default; live mode with --live.
//
//   node run.mjs                                   replay fixtures/openai-agents-approval-openrouter-live.jsonl (recorded)
//   node run.mjs --fixture fixtures/openai-agents-handoff-approval.jsonl   hand-written, with a handoff
//   OPENAI_API_KEY=… OPENAI_MODEL=… node run.mjs --live   run a real streamed agent run with a handoff and an approval
//
// Live mode needs `npm install --ignore-scripts @openai/agents zod` in this folder. The tool that needs approval
// pauses the run (`stream.interruptions`); the approval is answered in this terminal, which is `needs-you`.
// Then open the printed URL. Apache-2.0.

import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AvatarProducer } from '../../../adapters/producer.mjs';
import { startServer, replayFixture, bind, parseArgs, summarise } from '../lib/serve.mjs';
import { createOpenAIAgentsAdapter } from '../../../adapters/openai-agents.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = parseArgs(process.argv.slice(2));
const port = Number(args.port ?? 8472);
const AGENT = 'scout';

const producer = new AvatarProducer({ producer: 'urn:avatarspec:example:openai-agents' });
producer.addAgent(AGENT, { name: 'Deployer', package: { id: 'urn:avatarspec:generator:dicebear-lorelei-states', level: 'L1' } });
const { broadcastSource, close } = await startServer({ producer, port, open: '/examples/stream-adapters/openai-agents/' });

if (args.live === 'true') await live(); else await fixture();

async function fixture() {
  const file = path.resolve(here, args.fixture ?? 'fixtures/openai-agents-approval-openrouter-live.jsonl');
  console.log(`fixture mode: ${path.relative(here, file)} (loops; Ctrl-C to stop)`);
  await replayFixture({ text: await readFile(file, 'utf8'), producer, agentId: AGENT, createAdapter: createOpenAIAgentsAdapter, broadcastSource, intervalMs: Number(args.interval ?? 450) });
}

async function live() {
  if (!process.env.OPENAI_API_KEY || !process.env.OPENAI_MODEL) { console.error('live mode needs OPENAI_API_KEY and OPENAI_MODEL in the environment'); process.exit(2); }
  let agents, z;
  try { agents = await import('@openai/agents'); z = (await import('zod')).z; } catch { console.error('live mode needs: npm install --ignore-scripts @openai/agents zod'); process.exit(2); }
  const { Agent, run, tool } = agents;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const adapter = bind(producer, AGENT, createOpenAIAgentsAdapter);

  const deploy = tool({
    name: 'deploy_production',
    description: 'Deploy a service to production.',
    parameters: z.object({ service: z.string() }),
    needsApproval: true,
    execute: async ({ service }) => `deployed ${service} (pretend)`,
  });
  const deployer = new Agent({ name: 'Deployer', model: process.env.OPENAI_MODEL, instructions: 'You deploy services when asked. Use the deploy tool, then confirm in one sentence.', tools: [deploy] });
  const triage = new Agent({ name: 'Triage', model: process.env.OPENAI_MODEL, instructions: 'Hand deployment requests to the Deployer agent.', handoffs: [deployer] });

  let stream = await run(triage, args.prompt ?? 'Please deploy the web service to production.', { stream: true });
  for (;;) {
    for await (const ev of stream) { broadcastSource(summarise(ev)); adapter.feed(ev); }
    await stream.completed;
    const interruptions = stream.interruptions ?? [];
    adapter.onCompleted(interruptions);
    if (interruptions.length === 0) break;
    for (const item of interruptions) {
      const answer = (await rl.question(`approve ${item.rawItem?.name ?? 'tool'} ${JSON.stringify(item.rawItem?.arguments ?? '')}? [y/N] `)).trim().toLowerCase();
      const ok = answer === 'y' || answer === 'yes';
      if (ok) stream.state.approve(item); else stream.state.reject(item);
      adapter.onResumed(ok);
    }
    stream = await run(triage, stream.state, { stream: true });
  }
  rl.close();
  console.log(`final output: ${stream.finalOutput}`);
  console.log('run finished; the page keeps showing the final state. Ctrl-C to stop.');
}

process.on('SIGINT', async () => { producer.close(); await close(); process.exit(0); });
