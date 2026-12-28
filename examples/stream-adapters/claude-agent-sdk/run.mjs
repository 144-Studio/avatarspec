#!/usr/bin/env node
// Claude Agent SDK → Avatar Spec. Fixture mode by default; live mode with --live.
//
//   node run.mjs                      replay fixtures/claude-agent-sdk-weather-openrouter-live.jsonl (a recording; no key, no network)
//   node run.mjs --fixture fixtures/claude-agent-sdk-permission.jsonl   hand-written: the permission prompt (needs-you)
//   node run.mjs --fixture fixtures/claude-agent-sdk-helper-burst-0.3.304.jsonl
//   ANTHROPIC_API_KEY=… node run.mjs --live   run a real query() and follow it; permission prompts answered here
//
// Live mode needs `npm install --ignore-scripts @anthropic-ai/claude-agent-sdk` in this folder and the Claude Code
// CLI the SDK spawns. It asks for every tool permission in this terminal; that moment is `needs-you`.
// Then open the printed URL. Apache-2.0.

import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AvatarProducer } from '../../../adapters/producer.mjs';
import { startServer, replayFixture, bind, parseArgs, summarise } from '../lib/serve.mjs';
import { createClaudeAgentSdkAdapter } from '../../../adapters/claude-agent-sdk.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = parseArgs(process.argv.slice(2));
const port = Number(args.port ?? 8471);
const AGENT = 'scout';

const producer = new AvatarProducer({ producer: 'urn:avatarspec:example:claude-agent-sdk' });
producer.addAgent(AGENT, { name: 'Scout', package: { id: 'urn:avatarspec:generator:dicebear-moods-states', level: 'L1' } });
const { broadcastSource, close } = await startServer({ producer, port, open: '/examples/stream-adapters/claude-agent-sdk/' });

if (args.live === 'true') await live(); else await fixture();

async function fixture() {
  const file = path.resolve(here, args.fixture ?? 'fixtures/claude-agent-sdk-weather-openrouter-live.jsonl');
  console.log(`fixture mode: ${path.relative(here, file)} (loops; Ctrl-C to stop)`);
  await replayFixture({ text: await readFile(file, 'utf8'), producer, agentId: AGENT, createAdapter: createClaudeAgentSdkAdapter, broadcastSource, intervalMs: Number(args.interval ?? 400) });
}

async function live() {
  if (!process.env.ANTHROPIC_API_KEY) { console.error('live mode needs ANTHROPIC_API_KEY in the environment'); process.exit(2); }
  let sdk;
  try { sdk = await import('@anthropic-ai/claude-agent-sdk'); } catch { console.error('live mode needs: npm install --ignore-scripts @anthropic-ai/claude-agent-sdk'); process.exit(2); }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const adapter = bind(producer, AGENT, createClaudeAgentSdkAdapter);
  const prompt = args.prompt ?? 'List the files in the current folder, then say in one sentence what this project is.';
  console.log(`live mode: query("${prompt}")`);
  const q = sdk.query({
    prompt,
    options: {
      includePartialMessages: true,
      permissionMode: 'default',
      env: { ...process.env, CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1' },
      canUseTool: async (toolName, input) => {
        adapter.onPermissionRequest(toolName); // needs-you · approval
        const answer = (await rl.question(`allow ${toolName} ${JSON.stringify(input).slice(0, 80)}? [y/N] `)).trim().toLowerCase();
        const allowed = answer === 'y' || answer === 'yes';
        adapter.onPermissionResolved(allowed);
        return allowed ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 'The person declined.' };
      },
    },
  });
  for await (const m of q) {
    broadcastSource(summarise(m));
    adapter.feed(m);
    if (m.type === 'result') console.log(`result: ${m.subtype}${m.is_error ? ' (error)' : ''}`);
  }
  rl.close();
  console.log('turn finished; the page keeps showing the final state. Ctrl-C to stop.');
}

process.on('SIGINT', async () => { producer.close(); await close(); process.exit(0); });
