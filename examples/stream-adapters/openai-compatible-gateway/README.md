# OpenAI-compatible Chat Completions stream → Avatar Spec

Drives `<as-avatar>` from `chat.completion.chunk` objects read with plain `fetch` from any OpenAI-compatible `/chat/completions` route: OpenAI, OpenRouter, the Vercel AI Gateway, the Cloudflare AI Gateway. No SDK. The stream has no event names, so every state is inferred from the delta: `tool_calls` → working, `content` → speaking, `reasoning` (OpenRouter's extension) → thinking, `finish_reason` → idle, working (the app runs the tool) or error.

The gateways are transparent proxies of this shape. The adapter handles what they add: SSE comment lines (`: OPENROUTER PROCESSING`, `: heartbeat`), a trailing usage chunk (OpenAI sends `choices: []`; OpenRouter repeats the finish chunk with `usage` attached), and OpenRouter's mid-stream `error` chunk on an HTTP 200.

## Fixture mode (no key, no network)

```sh
node run.mjs                                                   # a tool call, then the answer (recorded through OpenRouter, 2026-12-25)
node run.mjs --fixture fixtures/openai-chat-tool-call.jsonl         # the same shape, hand-written
node run.mjs --fixture fixtures/openrouter-mid-stream-error.jsonl   # reasoning, text, then a provider error
```

Open the printed URL (127.0.0.1:8474). The page also works from any static server that serves the repository root.

## Live mode

```sh
OPENAI_COMPAT_BASE_URL=https://api.openai.com/v1 OPENAI_COMPAT_API_KEY=… OPENAI_MODEL=… node run.mjs --live
```

Base URLs: OpenAI `https://api.openai.com/v1` · OpenRouter `https://openrouter.ai/api/v1` · Vercel AI Gateway `https://ai-gateway.vercel.sh/v1` · Cloudflare AI Gateway `https://gateway.ai.cloudflare.com/v1/<account>/<gateway>/openai` (or the account-level `https://api.cloudflare.com/client/v4/accounts/<account>/ai/v1`, with the gateway's own auth header). The request carries a `get_weather` tool; if the model calls it, a fixed answer is sent back and the model is called again.

## Mapping

| Chunk fact | State |
|---|---|
| first chunk with a choice | thinking |
| `delta.tool_calls[]` | working, detail = function name |
| `delta.content`, `delta.refusal` | speaking |
| `delta.reasoning` (OpenRouter) | thinking |
| `finish_reason` tool_calls / function_call | working (the app runs the tool) |
| `finish_reason` stop | idle |
| `finish_reason` length / content_filter | error failed |
| `finish_reason` error, or a chunk with top-level `error` | error failed (timed-out for 408) |
| usage chunk (`choices: []`, or a repeat of the finish chunk), comment lines, `[DONE]` | nothing |

The Responses API through the same gateways uses [`adapters/openai-responses.mjs`](../../../adapters/openai-responses.mjs); its fixture and test are here too.

## Test

```sh
node --test test.mjs
```
