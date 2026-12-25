# Licences and provenance

## Code

Everything under `examples/stream-adapters/` is Apache-2.0, like the repository. No third-party code is vendored. Live mode installs an SDK at the user's choice; nothing is bundled.

## Avatars shown by the demos

The repository's own sample packages: `packages/moods-states`, `packages/lorelei-states`, `packages/open-peeps-states`, `packages/minimal-l0` (CC0 1.0; provenance in each package's README).

## Fixtures

Seven fixtures are written by hand from the SDKs' typings and documentation. One is a real recording: a Claude Agent SDK 0.3.304 run in a test sandbox with made-up inputs (a made-up folder, probe prompts, a one-line note file). Its content is made up; the message shapes, ordering and ids are the SDK's own. None of the fixtures was produced from a real person's work.

| File | Origin | Licence |
|---|---|---|
| `claude-agent-sdk/fixtures/claude-agent-sdk-helper-burst-0.3.304.jsonl` | A real sandbox run recorded from Claude Agent SDK 0.3.304 by the DorkOS test suite (`apps/server/.../fixtures/helper-burst-live-sdk-0.3.304.jsonl`, github.com/dork-labs/dorkos), copied unchanged. sha256 `aa6dc17a67cba9a5cfef864e915cf67ec84fa35eb539bae2a83422871d297e39` | MIT (the DorkOS repository's licence, copyright 144 Studio, LLC) |
| `claude-agent-sdk/fixtures/claude-agent-sdk-permission.jsonl` | Written by hand from the SDK 0.3.304 typings, with `__host` lines for the host's `canUseTool` callback | Apache-2.0 |
| `openai-agents/fixtures/openai-agents-handoff-approval.jsonl` | Written by hand from the `@openai/agents` stream event types | Apache-2.0 |
| `vercel-ai-chat/fixtures/vercel-ui-stream-approval.jsonl` | Written by hand from the AI SDK 7 UI message stream schema | Apache-2.0 |
| `openai-compatible-gateway/fixtures/openai-chat-tool-call.jsonl` | Written by hand from the `openai` 7.25 `ChatCompletionChunk` type | Apache-2.0 |
| `openai-compatible-gateway/fixtures/openrouter-mid-stream-error.jsonl` | Written by hand from OpenRouter's streaming and error documentation | Apache-2.0 |
| `openai-compatible-gateway/fixtures/openai-responses-web-search.jsonl` | Written by hand from the `openai` 7.25 `ResponseStreamEvent` union | Apache-2.0 |
| `anthropic-messages/fixtures/anthropic-messages-refusal.jsonl` | Written by hand from the `@anthropic-ai/sdk` 0.123 `RawMessageStreamEvent` union | Apache-2.0 |
