#!/usr/bin/env node
// The hook command. Claude Code runs it for each configured hook event with one JSON object on stdin. It maps the
// event to Avatar Spec claims and POSTs them to the demo producer's /claims route. It never blocks Claude Code:
// it prints nothing, exits 0 whatever happens, and gives the POST two seconds.
//
// Environment: AVATARSPEC_CLAIMS_URL (default http://127.0.0.1:8478/claims), AVATARSPEC_AGENT (default "scout").
// Apache-2.0.

import { createClaudeCodeHooksAdapter } from '../../../adapters/claude-code-hooks.mjs';

const url = process.env.AVATARSPEC_CLAIMS_URL ?? 'http://127.0.0.1:8478/claims';
const agent = process.env.AVATARSPEC_AGENT ?? 'scout';

let input = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) { input += chunk; if (input.length > 1_000_000) break; }

let hook;
try { hook = JSON.parse(input); } catch { process.exit(0); }

const claims = [];
createClaudeCodeHooksAdapter((c) => claims.push({ agent, source: 'runtime', ...c })).feed(hook);
if (claims.length === 0) process.exit(0);

try {
  await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(claims), signal: AbortSignal.timeout(2000) });
} catch { /* the producer is not running; the hook must still succeed */ }
process.exit(0);
