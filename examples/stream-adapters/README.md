# Stream adapters: driving an avatar from the popular AI SDK streams

Avatar Spec's [STREAM.md](../../STREAM.md) is a *presence* stream: eight states per agent, numbered, resumable, with TTLs. The streams the model vendors and agent frameworks emit are *content* streams for one request: tokens, tool-call arguments, run items. They are not the same thing and never will be, so none of them drives `<as-avatar>` out of the box.

Each of them carries enough to derive the states, though. The adapters that do it, one per stream shape, live in [`adapters/`](../../adapters/) at the repository root and are packaged as `@avatarspec/adapters`. This folder holds a demo for each:

| Demo | Source stream | What it shows | Live mode needs |
|---|---|---|---|
| [`claude-agent-sdk/`](claude-agent-sdk/) | Claude Agent SDK `SDKMessage`s (also `claude -p --output-format stream-json`) | a tool call and the answer; a hand-written fixture adds the **permission prompt** (`needs-you`) | `ANTHROPIC_API_KEY`, the SDK and the Claude Code CLI |
| [`openai-agents/`](openai-agents/) | OpenAI Agents SDK run stream (JavaScript) | a tool that **needs approval** (the run pauses with `interruptions`), resume, answer; a hand-written fixture adds a handoff (`greet`) | `OPENAI_API_KEY`, `OPENAI_MODEL`, the SDK |
| [`vercel-ai-chat/`](vercel-ai-chat/) | Vercel AI SDK UI message stream (`x-vercel-ai-ui-message-stream: v1`) | a `tool-approval-request` that **ends the turn**, the client's answer, the tool, the reply | `OPENAI_API_KEY` + `OPENAI_MODEL`, or `AI_GATEWAY_API_KEY` for the Vercel AI Gateway; the SDK |
| [`openai-compatible-gateway/`](openai-compatible-gateway/) | `chat.completion.chunk` over plain `fetch` | a tool call then an answer; a second fixture with an OpenRouter mid-stream **error** | `OPENAI_COMPAT_BASE_URL`, `OPENAI_COMPAT_API_KEY`, `OPENAI_MODEL`; no SDK. Same code for OpenAI, OpenRouter, the Vercel AI Gateway and the Cloudflare AI Gateway |
| [`anthropic-messages/`](anthropic-messages/) | Anthropic Messages API stream events | a tool call and the answer; a hand-written fixture adds thinking, a server-side web search and a **refusal** | `ANTHROPIC_API_KEY` (and `ANTHROPIC_BASE_URL` for a gateway's Anthropic route); the SDK |
| [`openai-responses/`](openai-responses/) | OpenAI Responses API stream events (also the Agents SDK's raw events and the gateways' `/responses` routes) | a function call and the answer; hand-written fixtures add a reasoning summary with a built-in web search, and a hosted-MCP **approval request** | `OPENAI_API_KEY`, `OPENAI_MODEL` (and `OPENAI_BASE_URL` for a gateway); the SDK |
| [`claude-code-hooks/`](claude-code-hooks/) | Claude Code hook inputs, pushed by `hook.mjs` to the producer's `POST /claims` route | a prompt, a file read, a **permission prompt**, the command, the answer; the claim-ingest binding in action | no key: a `claude` session in a project whose settings point the hooks at `hook.mjs` |

Every demo runs in **fixture mode** with no key, no network and no install: the stream is replayed from a recorded or hand-made `.jsonl` file. Fixture mode works two ways:

- **Static.** Open the demo's `index.html` from any static server that serves the repository root (the site does). The adapter runs in the page and drives the element through `setClaims()` (SPEC.md §8.6).
- **Server.** `node <demo>/run.mjs` serves the same page and replays the fixture through a small producer that publishes the SSE binding at `/stream` (STREAM.md §6.1). Open the URL it prints, which ends in `?stream=/stream`: that query tells the page to follow the producer through the element's `stream` attribute instead of replaying the fixture itself. This is the path a real host takes.

**Live mode** (`node <demo>/run.mjs --live`) calls the real SDK with the environment variables above, after `npm install --ignore-scripts <sdk>` in the demo folder. Live mode is written against the SDKs' current documentation and typings; the fixture mode is what the tests cover. Anthropic's Agent SDK terms require an API key for products built on it (no claude.ai login); the demos follow that.

**What has and has not been tested.** On 2026-12-25 the OpenAI Chat Completions, OpenAI Responses, Anthropic Messages, Vercel AI SDK and OpenAI Agents SDK adapters were run against real streams through OpenRouter ([`live-test/`](live-test/): one short prompt with one tool each), and the Claude Agent SDK adapter was run the same way once, in a container, since the SDK spawns its own CLI. The scrubbed recordings are now those six demos' default fixtures, and the runs found one mapping bug, since fixed (OpenRouter repeats the finish chunk with usage attached). The Claude run pre-allowed its one tool, so the permission prompt (`needs-you`) is still shown only by a hand-written fixture; a sandbox recording of the SDK with made-up inputs covers a longer run. The Claude Code hooks adapter is tested against a hand-written fixture and has not been run live from this repository. Not exercised anywhere yet: OpenAI's and Anthropic's own endpoints, the Vercel and Cloudflare AI gateways, and the states the short prompt never reached (errors, refusals, limits, offline). The remaining hand-written fixtures cover those shapes from the documentation only, so the demos' live-mode scripts for other providers should still be read as a starting point.

## Layout

```
../../adapters/             one pure reducer per stream: feed(event) → emit(claim); host-side facts through named methods
../../adapters/producer.mjs claims → coalesced, numbered Avatar Spec frames; SSE and snapshot handlers (STREAM.md §4–§6)
lib/serve.mjs      the demos' local server and fixture replay
lib/page.js        the demo page: static mode or server mode, three columns
test/              shared helpers and the producer's schema test
<demo>/            index.html · run.mjs · README.md · test.mjs · fixtures/
```

A claim is `{ state, attention?, cause?, detail?, ttl? }`, `{ mood, reason, ttl? }` or `{ event, target? }`; the producer applies precedence, TTLs and the one-frame-per-250-ms rule. The mapping tables live in [ADAPTERS.md](../../ADAPTERS.md).

**Privacy.** `detail` (tool names) and a mood's `reason` are private by default (STREAM.md §8). The demos' producer keeps them because everything stays on one machine; construct it with `publicProfile: true` for any stream that leaves your own machine, and it strips both from every frame. The demo server itself binds `127.0.0.1` only, refuses any other `Host`, and serves only `examples/`, `component/`, `packages/`, `resolver/`, `registry/`, `schema/` and the root documents, never dotfiles or `node_modules`.

## Tests

From the repository root:

```sh
node --test examples/stream-adapters/*/test.mjs examples/stream-adapters/test/
```

Each fixture has an expected sequence of states; the producer test validates every frame against `schema/0.1`. No test touches the network.

## What the streams cannot say

`listening` (a person typing) and `offline` (paused, at a limit, unavailable) are host facts, not stream facts; no adapter invents them. The bare model APIs (Chat Completions, Responses, Messages) never wait on a person, so for them `needs-you` comes from the application through the adapter's host methods (`onPermissionRequest`, `onQuestion`). The agent frameworks say it themselves, three of them by ending the stream; those adapters hold `needs-you` past the end.

## Licence

Code: Apache-2.0, like the repository. Fixtures: made-up data; provenance in [LICENCES.md](LICENCES.md). The avatars are the repository's sample packages (CC0 1.0).
