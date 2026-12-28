# Live tests through OpenRouter

One command that runs every stream adapter against a real model through OpenRouter, under a spend guard, and saves scrubbed recordings that can replace the hand-written fixtures. The demos' fixtures began as hand-written files from the SDKs' typings; the recordings this made on 2026-12-25 are now the default fixtures of six demos.

## What it does

```sh
OPENROUTER_API_KEY=… node run-live.mjs --deps /path/outside/the/repo/live-deps --max-total <usd>
```

1. Checks its own arguments before anything else: `--base-url` must be `https://openrouter.ai/api/v1` or a loopback address; `--max-total` (the ceiling on the key's total usage before and during the run) is required, and both caps must be finite, positive and no higher than the built-in ceilings ($1 per run, $10 total: arbitrary round bounds chosen for this script); the key must match OpenRouter's shape. Anything else refuses to start, and nothing is defaulted silently.
2. Reads the key's usage from `GET /api/v1/key` (US dollars). **Refuses to start if usage is above the ceiling.**
3. For each SDK in turn: one short prompt ("use the weather tool, then answer in one sentence") with one fake tool and a small token limit; feeds the stream to the adapter; records the raw events; re-reads usage. **Stops the whole run if this run has spent more than the cap, or if usage ever goes down.** No retries anywhere: every fetch is `redirect: 'error'` with a timeout, the SDK clients get `maxRetries: 0`, and a failed request is reported by status and error code only, never its body.
4. Writes scrubbed recordings, a JSON and a Markdown report with before/after usage, and the observed state sequence per SDK against what the adapter's test expects. Output goes to `--out`, by default `<repository>/.temp/live-recordings`, outside anything committed.

**The key.** Read from `OPENROUTER_API_KEY` only. Every log line, error, report and recording passes through one `redact()` that removes the exact key, its base64 forms and the known key shapes; a file that would still hold the key is not written. A malformed key is refused without being quoted.

| SDK | How it talks to OpenRouter | Needs |
|---|---|---|
| `openai-chat` | plain `fetch` to `/api/v1/chat/completions`, streaming | nothing |
| `openai-responses` | plain `fetch` to `/api/v1/responses`, streaming | nothing |
| `anthropic-messages` | plain `fetch` to `/api/v1/messages` (the Anthropic-shaped route), streaming | nothing |
| `vercel-ai` | AI SDK 7 `streamText` with the OpenAI-compatible provider on the OpenRouter base URL; one tool under `toolApproval: 'user-approval'`, approved by the test; `maxRetries: 0`, a timeout, and an `onError` that logs one redacted line and fails the run | `ai`, `@ai-sdk/openai-compatible`, `zod` |
| `openai-agents` | `@openai/agents` with an `openai` client (`maxRetries: 0`, timeout) on the OpenRouter base URL, Chat Completions model, tracing off; one `needsApproval` tool, approved by the test; an abort signal on the run | `@openai/agents`, `openai`, `zod` |
| `claude-agent-sdk` | **skipped unless `--allow-claude-cli`.** The SDK spawns the Claude Code CLI, a large bundled program; run it only on a machine set aside for it (Linux CI, or a separate user account), never on a shared development machine. When it runs: `ANTHROPIC_BASE_URL=https://openrouter.ai/api`, `ANTHROPIC_AUTH_TOKEN` = the key, `ANTHROPIC_API_KEY` empty (OpenRouter's documented setup); an empty throwaway home and config dir; `tools: []` and every built-in tool disallowed; `strictMcpConfig: true` with one in-process fake tool; `maxBudgetUsd`; a timeout; `canUseTool` allows only `mcp__fake__get_weather` and denies everything else | `@anthropic-ai/claude-agent-sdk` (it bundles its own Claude Code CLI), `zod` |

## Installing the SDKs, outside the repository

`deps/package.json` pins the exact versions and `deps/package-lock.json` locks the whole tree. The repository never installs them. Copy the two files to an empty directory outside the repository and run there:

```sh
npm ci --ignore-scripts --no-audit --no-fund
```

Then pass that directory with `--deps`. Models default to the cheapest tool-capable ones listed on OpenRouter at the time of writing, `openai/gpt-4.1-nano` and `anthropic/claude-haiku-5.5`; override with `--model-openai` and `--model-anthropic`.

## Dry run without a key or the network

```sh
node fake-openrouter.mjs --port 8599 &
OPENROUTER_API_KEY=sk-or-v1-anyFakeValueAAAA node run-live.mjs --base-url http://127.0.0.1:8599/api/v1 --max-total 10 --only openai-chat,openai-responses,anthropic-messages --out ../../../.temp/live-dry
```

The fake serves the demos' fixtures and grows the key's usage by a fixed step per call; `--poison` makes one route echo the key in an error body, `--shrink` makes usage go down. `node --test test.mjs` runs all of it: the three fetch SDKs end to end, the scrubbing, the planted-key leak check, both spend stops, the shrinking-usage stop, and every argument refusal.

## What a run proves, and what it does not

It proves each adapter's mapping against what the SDK really streamed, through OpenRouter, for one short prompt with one fake tool. It does not prove OpenAI's or Anthropic's own endpoints (OpenRouter normalises their streams), the Vercel or Cloudflare AI gateways, long or multi-tool runs, or any state the prompt did not exercise: errors, refusals, usage limits and offline stay on the hand-written fixtures. Usage is read between SDKs, so the caps stop the next SDK rather than the request in flight; a credit limit set on the OpenRouter key itself is the hard stop and should be set as well.

## Replacing fixtures

A recording whose observed states match the demo's expectation is copied over the hand-written fixture of the same shape, with the `__wait` and `__host` lines re-added where the demo needs them, and `LICENCES.md` updated to say the fixture is a scrubbed recording. Before that copy, read the recording once more for anything the scrubber should have caught (account ids, timestamps, paths, provider names). A recording that differs is kept beside the fixture and the difference goes into the report.
