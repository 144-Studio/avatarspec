# Licences and provenance

## Code

Everything under `examples/stream-adapters/`, and the adapters and producer in `adapters/` at the repository root, is Apache-2.0, like the repository. No third-party code is vendored. Live mode installs an SDK at the user's choice; nothing is bundled.

## Avatars shown by the demos

The repository's own sample packages: `packages/moods-states`, `packages/lorelei-states`, `packages/open-peeps-states`, `packages/minimal-l0` (CC0 1.0; provenance in each package's README).

## Fixtures

Ten fixtures are written by hand from the SDKs' typings and documentation. Seven are real recordings. Six were made on 2026-12-25 by `live-test/run-live.mjs` through OpenRouter (the Claude Agent SDK one in a container, since that SDK spawns its own CLI), each one short made-up prompt ("Use the get_weather tool for Reykjavik…") with one fake tool; the scrubber replaced every id with a stable made-up one, set every timestamp to one fixed made-up value, and dropped provider, cost and capability fields, and `__wait` / `__host` lines were added where the demo replays a pause or a host callback. In the Claude Agent SDK recording the scrubber of the day had also replaced the fake tool's name (`mcp__fake__get_weather`, in `init.tools` and both `tool_use` blocks) and given the tool result's `tool_use_id` a different made-up id from its call's `id`; after the recording went through the corrected scrubber, those four values were restored by hand. Nothing else in any recording was edited. One is a Claude Agent SDK 0.3.304 run in a test sandbox with made-up inputs (a made-up folder, probe prompts, a one-line note file). The content of every recording is made up; the message shapes, ordering and field names are the SDKs' and the gateway's own. None of the fixtures was produced from a real person's work.

| File | Origin | Licence |
|---|---|---|
| `openai-compatible-gateway/fixtures/openai-chat-tool-call-openrouter-live.jsonl` | Recorded 2026-12-25 through OpenRouter `/api/v1/chat/completions`, model `openai/gpt-4.1-nano`, plain `fetch`; scrubbed | Apache-2.0 |
| `openai-responses/fixtures/openai-responses-function-call-openrouter-live.jsonl` | Recorded 2026-12-25 through OpenRouter `/api/v1/responses`, model `openai/gpt-4.1-nano`, plain `fetch`; scrubbed | Apache-2.0 |
| `anthropic-messages/fixtures/anthropic-messages-tool-use-openrouter-live.jsonl` | Recorded 2026-12-25 through OpenRouter `/api/v1/messages`, model `anthropic/claude-haiku-5.5`, plain `fetch`; scrubbed | Apache-2.0 |
| `vercel-ai-chat/fixtures/vercel-ui-stream-approval-openrouter-live.jsonl` | Recorded 2026-12-25 from `ai` 7.1.20 `streamText().toUIMessageStream()` with `@ai-sdk/openai-compatible` 3.0.112 pointed at OpenRouter, model `openai/gpt-4.1-nano`; scrubbed | Apache-2.0 |
| `openai-agents/fixtures/openai-agents-approval-openrouter-live.jsonl` | Recorded 2026-12-25 from `@openai/agents` 0.25.0 `run(…, { stream: true })` over Chat Completions through OpenRouter, model `openai/gpt-4.1-nano`; scrubbed | Apache-2.0 |
| `claude-agent-sdk/fixtures/claude-agent-sdk-weather-openrouter-live.jsonl` | Recorded 2026-12-25 from `@anthropic-ai/claude-agent-sdk` 0.3.358 `query()` through OpenRouter's Anthropic route, model `anthropic/claude-haiku-5.5`, in a container with one in-process fake tool; scrubbed, tool name and `tool_use_id` restored by hand (above) | Apache-2.0 |
| `claude-agent-sdk/fixtures/claude-agent-sdk-helper-burst-0.3.304.jsonl` | A real sandbox run recorded from Claude Agent SDK 0.3.304 by the DorkOS test suite (`apps/server/.../fixtures/helper-burst-live-sdk-0.3.304.jsonl`, github.com/dork-labs/dorkos), copied unchanged. sha256 `aa6dc17a67cba9a5cfef864e915cf67ec84fa35eb539bae2a83422871d297e39` | MIT (the DorkOS repository's licence, copyright 144 Studio, LLC) |
| `claude-agent-sdk/fixtures/claude-agent-sdk-permission.jsonl` | Written by hand from the SDK 0.3.304 typings, with `__host` lines for the host's `canUseTool` callback | Apache-2.0 |
| `openai-agents/fixtures/openai-agents-handoff-approval.jsonl` | Written by hand from the `@openai/agents` stream event types | Apache-2.0 |
| `vercel-ai-chat/fixtures/vercel-ui-stream-approval.jsonl` | Written by hand from the AI SDK 7 UI message stream schema | Apache-2.0 |
| `openai-compatible-gateway/fixtures/openai-chat-tool-call.jsonl` | Written by hand from the `openai` 7.25 `ChatCompletionChunk` type | Apache-2.0 |
| `openai-compatible-gateway/fixtures/openrouter-mid-stream-error.jsonl` | Written by hand from OpenRouter's streaming and error documentation | Apache-2.0 |
| `openai-compatible-gateway/fixtures/openai-responses-web-search.jsonl` | Written by hand from the `openai` 7.25 `ResponseStreamEvent` union | Apache-2.0 |
| `anthropic-messages/fixtures/anthropic-messages-refusal.jsonl` | Written by hand from the `@anthropic-ai/sdk` 0.123 `RawMessageStreamEvent` union | Apache-2.0 |
| `openai-responses/fixtures/openai-responses-web-search.jsonl`, `openai-responses-mcp-approval.jsonl` | Written by hand from the `openai` 7.25 `ResponseStreamEvent` union and the hosted-MCP approval item shape | Apache-2.0 |
| `claude-code-hooks/fixtures/claude-code-hooks-session.jsonl` | Written by hand from the Claude Code hooks reference's documented input shapes | Apache-2.0 |
