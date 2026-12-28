#!/usr/bin/env node
// Claude Code hooks → Avatar Spec. Fixture mode by default; live mode with --live.
//
//   node run.mjs            replay fixtures/claude-code-hooks-session.jsonl (hook inputs) through the adapter in-process
//   node run.mjs --live     serve the producer and wait for hook.mjs to POST claims from a real Claude Code session
//
// Live mode needs no key and no install of its own: the Claude Code CLI runs hook.mjs on each event. It prints the
// settings block to add to the project's .claude/settings.json; a `claude` session started in that project then
// drives the avatar. Every permission prompt is `needs-you`. Apache-2.0.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AvatarProducer } from '../../../adapters/producer.mjs';
import { startServer, replayFixture, parseArgs } from '../lib/serve.mjs';
import { createClaudeCodeHooksAdapter } from '../../../adapters/claude-code-hooks.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = parseArgs(process.argv.slice(2));
const port = Number(args.port ?? 8478);
const AGENT = process.env.AVATARSPEC_AGENT ?? 'scout';

const producer = new AvatarProducer({ producer: 'urn:avatarspec:example:claude-code-hooks' });
producer.addAgent(AGENT, { name: 'Scout', package: { id: 'urn:avatarspec:generator:dicebear-moods-states', level: 'L1' } });
const { broadcastSource, close } = await startServer({ producer, port, open: '/examples/stream-adapters/claude-code-hooks/' });

if (args.live === 'true') live(); else await fixture();

async function fixture() {
  const file = path.resolve(here, args.fixture ?? 'fixtures/claude-code-hooks-session.jsonl');
  console.log(`fixture mode: ${path.relative(here, file)} (loops; Ctrl-C to stop)`);
  await replayFixture({ text: await readFile(file, 'utf8'), producer, agentId: AGENT, createAdapter: createClaudeCodeHooksAdapter, broadcastSource, intervalMs: Number(args.interval ?? 500) });
}

function live() {
  const hook = path.join(here, 'hook.mjs');
  const events = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest', 'PermissionDenied', 'Notification', 'Elicitation', 'ElicitationResult', 'SubagentStart', 'SubagentStop', 'PreCompact', 'PostCompact', 'Stop', 'Interrupt', 'SessionEnd'];
  const settings = { hooks: Object.fromEntries(events.map((e) => [e, [{ hooks: [{ type: 'command', command: `node "${hook}"`, timeout: 5 }] }]])) };
  console.log(`live mode: waiting for claims at POST http://127.0.0.1:${port}/claims\n\nAdd this to the project's .claude/settings.json (merge with any hooks you already have), then start \`claude\` in that project:\n`);
  console.log(JSON.stringify(settings, null, 2));
  console.log(`\nOptional: AVATARSPEC_CLAIMS_URL=http://127.0.0.1:${port}/claims AVATARSPEC_AGENT=${AGENT} in the session's environment. Ctrl-C to stop.`);
}

process.on('SIGINT', async () => { producer.close(); await close(); process.exit(0); });
