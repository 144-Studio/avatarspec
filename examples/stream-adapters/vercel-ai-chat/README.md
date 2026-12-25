# Vercel AI SDK UI message stream → Avatar Spec

Drives `<as-avatar>` from the parts of a UI message stream, the SSE a browser gets from `toUIMessageStreamResponse()` (header `x-vercel-ai-ui-message-stream: v1`): `start`, `start-step`, `reasoning-*`, `text-*`, `tool-input-*`, `tool-approval-request`, `tool-approval-response`, `tool-output-*`, `finish`, `error`, `abort`. This is the one model-side stream with an approval part. The turn *ends* while the approval is pending (`finish` with the request outstanding, or `finishReason: "interrupted"`), so the adapter keeps `needs-you · approval` standing past `finish` until a `tool-approval-response` arrives.

The same adapter reads `streamText().stream` (`TextStreamPart`) on the server; the lifecycle names match where it matters.

## Fixture mode (no key, no network)

```sh
node run.mjs      # replays fixtures/vercel-ui-stream-approval-openrouter-live.jsonl, serves the page on 127.0.0.1:8473
node run.mjs --fixture fixtures/vercel-ui-stream-approval.jsonl   # hand-written, with a reasoning part and an approval reason
```

The default fixture is a scrubbed recording of `streamText().toUIMessageStream()` (AI SDK 7.1.20, `@ai-sdk/openai-compatible` pointed at OpenRouter, `openai/gpt-4.1-nano`, 2026-12-25) with a tool under `toolApproval`. Open the printed URL. The page also works from any static server that serves the repository root.

## Live mode

```sh
npm install --ignore-scripts ai @ai-sdk/openai zod
OPENAI_API_KEY=… OPENAI_MODEL=… node run.mjs --live            # AI SDK 7, OpenAI provider
AI_GATEWAY_API_KEY=… node run.mjs --live --gateway             # the same model id through the Vercel AI Gateway
```

`streamText` runs with a `deleteBranch` tool under `toolApproval: { deleteBranch: 'user-approval' }`. The script consumes `result.toUIMessageStream()` server-side (one branch to the adapter, one to `readUIMessageStream` to rebuild the assistant message), asks in the terminal, mirrors `useChat().addToolApprovalResponse()` on the message and resubmits. In a browser app the client does that part and the adapter reads the same parts from the `fetch` response body.

## Mapping

| Part | State |
|---|---|
| `start`, `start-step`, `reset-step`, `reasoning-*` | thinking |
| `text-start`, `text-delta` | speaking |
| `tool-input-start`, `tool-input-delta`, `tool-input-available` | working, detail = tool name |
| `tool-approval-request` | needs-you approval, detail = reason |
| `tool-approval-response` approved / denied | working / thinking |
| `tool-output-available` preliminary / final | working / thinking |
| `tool-input-error`, `tool-output-denied` | thinking |
| `tool-output-error`, `error` | error failed |
| `abort` | idle |
| `finish` stop · tool-calls · other | idle |
| `finish` length · content-filter · error | error failed |
| `finish` interrupted, or with an approval outstanding | needs-you stands |
| `data-*`, `custom`, `source-*`, `file`, `message-metadata` | nothing (`data-avatarspec` is the natural slot for passing a frame through) |

## Test

```sh
node --test test.mjs
```
