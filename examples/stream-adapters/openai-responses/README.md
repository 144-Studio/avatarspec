# OpenAI Responses API stream → Avatar Spec

Drives `<as-avatar>` from the named events of a Responses API stream: `response.created` / `in_progress`, `response.reasoning_*`, `response.output_item.added`, the built-in tool phases (`response.web_search_call.searching`, `response.code_interpreter_call.interpreting`, `response.mcp_call.in_progress`, …), `response.output_text.delta`, `response.function_call_arguments.*`, and `response.completed` / `failed` / `incomplete`. The OpenAI Agents SDK wraps these same events as `raw_model_stream_event`, and the Vercel, OpenRouter and Cloudflare gateways proxy `/responses` unchanged, so this one adapter covers all of them.

A hosted-MCP tool that needs approval shows up as an `mcp_approval_request` output item while the response *completes*; the adapter raises `needs-you · approval` and holds it until the application answers (`onApprovalResolved()`) and sends the `mcp_approval_response`. Second fixture: `openai-responses-mcp-approval.jsonl`.

## Fixture mode (no key, no network)

```sh
node run.mjs                                                        # a function call, then the answer (recorded through OpenRouter, 2026-12-25)
node run.mjs --fixture fixtures/openai-responses-web-search.jsonl   # hand-written: reasoning → web search → answer
node run.mjs --fixture fixtures/openai-responses-mcp-approval.jsonl # an MCP approval request → needs-you → the call → answer
```

Open the printed URL (127.0.0.1:8477). The page also works from any static server that serves the repository root.

## Live mode

```sh
npm install --ignore-scripts openai
OPENAI_API_KEY=… OPENAI_MODEL=… node run.mjs --live
OPENAI_BASE_URL=https://ai-gateway.vercel.sh/v1 OPENAI_API_KEY=… OPENAI_MODEL=… node run.mjs --live   # through a gateway
```

`client.responses.create({ stream: true, tools: [{ type: 'web_search' }] })`. Other `/responses` routes: OpenRouter `https://openrouter.ai/api/v1`, Cloudflare `https://gateway.ai.cloudflare.com/v1/<account>/<gateway>/openai`.

## Mapping

| Event | State |
|---|---|
| `response.created`, `queued`, `in_progress` | thinking |
| `response.reasoning_*`, `output_item.added` reasoning | thinking |
| `response.output_text.delta`, `refusal.delta`, `audio.*`, `output_item.added` message | speaking |
| `response.function_call_arguments.*`, `custom_tool_call_input.*`, `output_item.added` function_call | working, detail = tool name |
| built-in tool `*_call.in_progress` / `searching` / `interpreting` / `generating`, `mcp_list_tools.in_progress`, `shell_call_*`, `compaction.compacting` | working, detail = "Searching the web" etc. |
| built-in tool `*.completed` | thinking |
| built-in tool `*.failed` | error failed |
| `output_item.added` mcp_approval_request; `completed` with one in `output` | needs-you approval |
| `completed` with a function_call in `output` | working (the app runs it) |
| `completed` otherwise | idle |
| `failed`, `error` | error failed |
| `incomplete` max_output_tokens / content_filter / max_messages | error failed; `steered` → idle |

## Test

```sh
node --test test.mjs
```
