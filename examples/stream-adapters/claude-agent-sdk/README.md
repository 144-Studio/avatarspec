# Claude Agent SDK → Avatar Spec

Drives `<as-avatar>` from the messages `query()` yields: `system/init` and `system/status`, `stream_event` (the raw Messages events, with `includePartialMessages: true`), `assistant`, `user`, `tool_progress`, `result`, plus `system/session_state_changed` (`idle | running | requires_action`, enabled with `CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS=1`). The permission prompt, the host's `canUseTool` callback, is `needs-you · approval`.

## Fixture mode (no key, no network)

```sh
node run.mjs                                   # replays fixtures/claude-agent-sdk-weather-openrouter-live.jsonl (a recording), serves the page
node run.mjs --fixture fixtures/claude-agent-sdk-permission.jsonl             # hand-written: the permission prompt (needs-you)
node run.mjs --fixture fixtures/claude-agent-sdk-helper-burst-0.3.304.jsonl   # a stream recorded from SDK 0.3.304 in a sandbox
```

Open the printed URL. The page also works from any static server that serves the repository root: then the adapter runs in the page itself.

### Which fixtures are recordings

- `claude-agent-sdk-weather-openrouter-live.jsonl`: a recording. On 2026-12-25 `query()` from `@anthropic-ai/claude-agent-sdk` 0.3.358 was run once through OpenRouter's Anthropic route (model `anthropic/claude-haiku-5.5`) by [`live-test/`](../live-test/), in a container, with one in-process fake tool (`mcp__fake__get_weather`) and the prompt "Use the get_weather tool for Reykjavik, then answer in one short sentence." The stream was scrubbed of ids, times, paths, cost and provider fields; [`LICENCES.md`](../LICENCES.md) says what was restored by hand. The tool was pre-allowed (`allowedTools`), so the SDK never called `canUseTool` and the recording holds no permission prompt. It opens with `session_state_changed: running` before `system/init`, as the SDK emitted them, which is why the avatar shows `thinking` then `idle` before the turn.
- `claude-agent-sdk-permission.jsonl`: hand-written from the SDK 0.3.304 typings. The only fixture that shows `needs-you`, with `__host` lines for the host's `canUseTool` callback. Not a recording.
- `claude-agent-sdk-helper-burst-0.3.304.jsonl`: a recording of SDK 0.3.304 in a test sandbox with made-up inputs (a longer run with subagent traffic), not live traffic.

## Live mode

```sh
npm install --ignore-scripts @anthropic-ai/claude-agent-sdk
ANTHROPIC_API_KEY=… node run.mjs --live [--prompt "…"]
```

The SDK spawns the Claude Code CLI, which must be installed. Every tool call is asked about in the terminal; while it waits, the avatar shows `needs-you`. The SDK has no `apiKey` option: the CLI reads `ANTHROPIC_API_KEY` from the environment. Anthropic's terms require API-key authentication for products built on the Agent SDK.

## Mapping

| SDK message | State |
|---|---|
| `system/init` | idle |
| `system/session_state_changed` running / requires_action / idle | thinking (if nothing finer) / needs-you approval / idle |
| `system/status` requesting / compacting | thinking / working |
| `stream_event` thinking_delta / text_delta / tool_use block | thinking / speaking / working (detail = tool) |
| `assistant` with tool_use / text / thinking blocks | working / speaking / thinking |
| `user` with a tool_result | thinking |
| `tool_progress` | working, detail = tool name |
| host `canUseTool` waiting / answered | needs-you approval / working or thinking |
| `auth_status.isAuthenticating` | needs-you auth |
| `rate_limit_event` rejected | offline, cause limit |
| `result` success / error_max_turns / error_during_execution | idle / error stuck / error failed |

Subagent traffic (`parent_tool_use_id` set) is ignored: the parent's state is what a person sees.

## Test

```sh
node --test test.mjs
```
