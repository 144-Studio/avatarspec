# Anthropic Messages stream → Avatar Spec

Drives `<as-avatar>` from the raw Messages API stream events: `message_start`, `content_block_start` / `content_block_delta` / `content_block_stop` (thinking, text, `tool_use`, `server_tool_use`, `*_tool_result` blocks; `thinking_delta`, `text_delta`, `input_json_delta`), `message_delta` (`stop_reason`) and `message_stop`. The same bytes come through the Vercel AI Gateway's and the Cloudflare AI Gateway's Anthropic-compatible routes, and the Claude Agent SDK wraps the same events in its `stream_event` messages.

## Fixture mode (no key, no network)

```sh
node run.mjs      # replays fixtures/anthropic-messages-tool-use-openrouter-live.jsonl on 127.0.0.1:8475
node run.mjs --fixture fixtures/anthropic-messages-refusal.jsonl   # hand-written: thinking, web search, a refusal
```

The default fixture is a scrubbed recording made through OpenRouter's Anthropic-compatible route on 2026-12-25 (`anthropic/claude-haiku-5.5`): a `tool_use` block, `stop_reason: tool_use`, then a second call with the text answer. The hand-written fixture is two messages: thinking, a server-side web search, a text answer; then a second call that ends with `stop_reason: "refusal"`. Open the printed URL. The page also works from any static server that serves the repository root.

## Live mode

```sh
npm install --ignore-scripts @anthropic-ai/sdk
ANTHROPIC_API_KEY=… node run.mjs --live [--prompt "…"]
ANTHROPIC_API_KEY=… ANTHROPIC_BASE_URL=https://ai-gateway.vercel.sh node run.mjs --live   # through a gateway
```

`client.messages.stream()` with adaptive thinking and the `web_search` server tool. `ANTHROPIC_MODEL` overrides the model; choose one that has adaptive thinking.

## Mapping

| Event | State |
|---|---|
| `message_start` | thinking |
| `thinking` / `redacted_thinking` block, `thinking_delta` | thinking |
| `text` block, `text_delta` | speaking |
| `tool_use` / `mcp_tool_use` block, `input_json_delta` | working, detail = tool name |
| `server_tool_use` block | working, detail = "Searching the web" etc. |
| `*_tool_result` block | thinking |
| `stop_reason` tool_use | working (the app runs the tool) |
| `stop_reason` pause_turn | thinking (the app continues the turn) |
| `stop_reason` refusal | error refused |
| `stop_reason` max_tokens / model_context_window_exceeded | error failed (or thinking when an agent loop continues) |
| `stop_reason` end_turn / stop_sequence | idle (single call) or left to the loop |
| SSE `error` event | error failed |
| `ping` | nothing |

`needs-you` never comes from this API: the model does not wait on a person. An application that does (a permission prompt, a question) claims it itself.

## Test

```sh
node --test test.mjs
```
