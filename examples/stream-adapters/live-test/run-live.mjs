#!/usr/bin/env node
// One command that live-tests every stream adapter through OpenRouter, under a spend guard, and saves scrubbed
// recordings. The key comes from OPENROUTER_API_KEY only; it is never printed, logged or written.
//
//   OPENROUTER_API_KEY=… node run-live.mjs --deps <install folder> [--only openai-chat,anthropic-messages]
//       --max-total <usd> [--out <folder>] [--max-run 1] [--base-url https://openrouter.ai/api/v1]
//       [--model-openai <id>] [--model-anthropic <id>]
//
// Rules: --base-url is the OpenRouter base or a loopback address, nothing else; --max-total (the key's usage ceiling)
// is required and the caps are finite, positive and no higher than the built-in ceilings, or the run refuses to start; no retries; every log line, error, report and
// recording goes through redact(); a file that would still hold the key is not written; recordings and reports go
// to --out (default <repo>/.temp/live-recordings, outside the tree that is committed). The Claude Agent SDK part
// spawns the Claude Code CLI and is skipped unless --allow-claude-cli is given (see README: not on a shared Mac).
// Dry run without a key or network: start fake-openrouter.mjs and pass --base-url http://127.0.0.1:8599/api/v1 --max-total 10.
// Apache-2.0.

import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { apiKey, redact, spendGuard, recorder, distinctStates, checkBaseUrl, parseCap, CAP_MAX, writeClean } from './lib/common.mjs';
import { parseArgs } from '../lib/serve.mjs';
import * as openaiChat from './sdks/openai-chat.mjs';
import * as openaiResponses from './sdks/openai-responses.mjs';
import * as anthropicMessages from './sdks/anthropic-messages.mjs';
import * as vercelAi from './sdks/vercel-ai.mjs';
import * as openaiAgents from './sdks/openai-agents.mjs';
import * as claudeAgentSdk from './sdks/claude-agent-sdk.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const log = (s) => console.log(`[live] ${redact(s)}`);
const fail = (code, msg) => { console.error(`[live] ${redact(msg)}`); process.exit(code); };

let args, baseUrl, maxRun, maxTotal, key;
try {
  args = parseArgs(process.argv.slice(2));
  for (const flag of ['max-run', 'max-total', 'base-url', 'out', 'deps', 'only', 'model-openai', 'model-anthropic', 'scratch']) {
    if (args[flag] === 'true') throw new Error(`--${flag} needs a value`);
  }
  baseUrl = checkBaseUrl(args['base-url'] ?? 'https://openrouter.ai/api/v1');
  maxRun = parseCap('max-run', args['max-run'], CAP_MAX.run);
  maxTotal = parseCap('max-total', args['max-total'], CAP_MAX.total);
  key = apiKey();
} catch (err) { fail(2, err.message); }

const outDir = path.resolve(args.out ?? path.join(repoRoot, '.temp', 'live-recordings'));
const scratchDir = path.resolve(args.scratch ?? path.join(repoRoot, '.temp', 'live-scratch'));
// Cheapest tool-capable models listed on OpenRouter at the time of writing; both accept tools, tool_choice and stream.
const models = { openai: args['model-openai'] ?? 'openai/gpt-4.1-nano', anthropic: args['model-anthropic'] ?? 'anthropic/claude-haiku-5.5' };
const only = args.only ? new Set(args.only.split(',').map((s) => s.trim())) : null;
const allowClaudeCli = args['allow-claude-cli'] === 'true';

const SDKS = [
  { mod: openaiChat, model: models.openai },
  { mod: openaiResponses, model: models.openai },
  { mod: anthropicMessages, model: models.anthropic },
  { mod: vercelAi, model: models.openai },
  { mod: openaiAgents, model: models.openai },
  { mod: claudeAgentSdk, model: models.anthropic },
].filter(({ mod }) => !only || only.has(mod.name));

// SDK packages live outside the repository, in the folder given by --deps (installed from live-test/deps/ with
// `npm ci --ignore-scripts`); the repository itself installs nothing.
const depsRequire = args.deps ? createRequire(pathToFileURL(path.join(path.resolve(args.deps), 'package.json')).href) : null;
async function importFrom(pkg) {
  if (!depsRequire) throw new Error(`${pkg} needs --deps <folder> where live-test/deps is installed`);
  return import(pathToFileURL(depsRequire.resolve(pkg)).href);
}

await mkdir(scratchDir, { recursive: true });
await mkdir(outDir, { recursive: true });
const guard = spendGuard({ baseUrl, key, maxTotal, maxRun, log });
const started = new Date();
const report = { started: started.toISOString(), baseUrl, models, maxRun, maxTotal, results: [] };
let usageBefore = null, usageAfter = null;
try {
  usageBefore = await guard.begin();
  for (const { mod, model } of SDKS) {
    const result = { sdk: mod.name, model, expected: mod.expected, ok: false };
    if (mod.name === claudeAgentSdk.name && !allowClaudeCli) {
      result.skipped = 'spawns the Claude Code CLI; run with --allow-claude-cli on a machine set aside for it (README)';
      log(`${mod.name}: skipped (${result.skipped})`);
      report.results.push(result);
      continue;
    }
    const rec = recorder(mod.name, outDir);
    const t0 = Date.now();
    try {
      const claims = await mod.run({ baseUrl, key, model, record: rec, log, importFrom, scratchDir });
      result.observed = distinctStates(claims);
      result.matches = JSON.stringify(result.observed) === JSON.stringify(mod.expected);
      result.events = rec.events.length;
      result.recording = path.relative(process.cwd(), await rec.save());
      result.ok = true;
      log(`${mod.name}: ${result.events} events; observed ${result.observed.join(' → ')}${result.matches ? ' (matches)' : ' (DIFFERS from the expectation)'}`);
    } catch (err) {
      result.error = redact(String(err?.message ?? err)).slice(0, 300);
      log(`${mod.name}: FAILED: ${result.error}`);
      if (rec.events.length) { try { result.recording = path.relative(process.cwd(), await rec.save()); } catch (e) { log(`${mod.name}: recording not written: ${e.message}`); } }
    }
    result.seconds = Math.round((Date.now() - t0) / 100) / 10;
    report.results.push(result);
    usageAfter = await guard.check(mod.name); // throws past the per-run cap or the ceiling: the loop stops here
  }
} catch (err) {
  report.stopped = redact(String(err?.message ?? err)).slice(0, 300);
  log(`stopped: ${report.stopped}`);
} finally {
  report.usageBefore = usageBefore;
  report.usageAfter = usageAfter ?? usageBefore;
  report.spentThisRun = usageBefore != null && report.usageAfter != null ? Math.round((report.usageAfter - usageBefore) * 10000) / 10000 : null;
  const stamp = started.toISOString().replace(/[:.]/g, '-');
  try {
    await writeClean(path.join(outDir, `report-${stamp}.json`), JSON.stringify(report, null, 2));
    await writeClean(path.join(outDir, `report-${stamp}.md`), markdown(report));
    log(`report: ${path.relative(process.cwd(), path.join(outDir, `report-${stamp}.md`))}`);
  } catch (e) { log(`report not written: ${e.message}`); }
}
process.exit(report.stopped ? 1 : report.results.every((r) => r.ok || r.skipped) ? 0 : 2);

function markdown(r) {
  const rows = r.results.map((x) => `| ${x.sdk} | ${x.model} | ${x.skipped ? 'skipped' : x.ok ? (x.matches ? 'as expected' : 'differs') : 'failed'} | ${x.expected.join(' → ')} | ${x.observed ? x.observed.join(' → ') : (x.error ?? x.skipped ?? '')} | ${x.events ?? ''} | ${x.seconds ?? ''} |`);
  return [
    `# Live test report`, ``,
    `Run started ${r.started}. Base URL ${r.baseUrl}. Models: OpenAI-shaped ${r.models.openai}, Anthropic-shaped ${r.models.anthropic}.`,
    `Key usage before $${r.usageBefore?.toFixed(4) ?? '?'}, after $${r.usageAfter?.toFixed(4) ?? '?'}, this run $${r.spentThisRun ?? '?'} (per-run cap $${r.maxRun}, ceiling $${r.maxTotal}).${r.stopped ? ` Stopped: ${r.stopped}.` : ''}`, ``,
    `| SDK | Model | Result | Expected states | Observed states | Events | Seconds |`, `|---|---|---|---|---|---|---|`, ...rows, ``,
    `What this proves: each adapter's mapping against what the SDK really streamed, through OpenRouter, for one short prompt with one fake tool. What it does not prove: OpenAI's or Anthropic's own endpoints (OpenRouter normalises their streams), the Vercel or Cloudflare AI gateways, long or multi-tool runs, or any state the prompt did not exercise (errors, refusals, limits, offline). Usage is read between SDKs, so the caps stop the next SDK, not the request in flight; a credit limit on the key itself is the hard stop. Recordings are scrubbed of ids, timestamps, paths and keys.`, ``,
  ].join('\n');
}
