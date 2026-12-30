# Avatar Spec: runtime adapters (ADAPTERS)

Version 0.1.0 (2026-12-24). Informative. Part of [Avatar Spec](SPEC.md).

An **adapter** turns the facts a runtime already exposes into claims in the core vocabulary (SPEC.md §3). Adapters are small, and they are how the specification spreads: once a runtime emits claims, every conforming host shows every conforming avatar for its agents. This document collects the mappings for the runtimes and protocols most agents run on today. Each mapping names the source fact, the claim, and any attention kind, cause or TTL that differs from the defaults. Where a runtime has no fact for a state, the state is simply never claimed.

Conventions: `→` means "emit this claim"; claims use the default TTL unless stated; "same state again" renews rather than re-emits (STREAM.md §5); `idle` is claimed when a turn ends; `offline` is claimed only from a real inability to run.

---

## 1. DorkOS (reference producer)

Facts: `SessionStatus.lifecycle` ∈ `idle, streaming, blocked, error, interrupted`; a `phase` ∈ `reasoning, tool, text` (added December 2026); `activity.toolName`; agent pauses; runtime readiness; the global events stream.

| Fact | Claim |
|---|---|
| `streaming` + `phase: reasoning` | `thinking` |
| `streaming` + `phase: tool` | `working`, `detail` = the tool's display name |
| `streaming` + `phase: text` | `speaking` |
| `streaming`, no phase | `working` |
| `blocked` by `approval_required` | `needs-you`, `attention: approval` |
| `blocked` by `question_prompt` | `needs-you`, `attention: input` |
| `blocked` by `elicitation_prompt` | `needs-you`, `attention: input` (or `auth` when the elicitation is a sign-in) |
| `error` | `error`, `cause: failed` |
| `idle`, `interrupted` | `idle` |
| agent paused (`AGENT_PAUSED`) | `offline`, `cause: paused` |
| runtime not available (`runtime_not_available`) | `offline`, `cause: unavailable` |
| a chat waiting for its usage reset ("limited") | `offline`, `cause: limit` |
| a person typing in the agent's chat | `listening` (TTL 30 s, renewed on keystrokes at most once a second) |

Aggregation across an agent's sessions follows SPEC.md §3.6 (the existing "hottest" rule). Mesh health computed from last-seen MUST NOT feed `offline`.

**Security posture** (security design review, 2026-12-23): DorkOS refuses third-party renderer modules and renders declarative assets only; the first-party Block Buddies renderer is an exact-pinned package dependency and runs in-process. Until attested state exists (STREAM.md §8, v0.2), an unsigned Avatar Spec stream MUST NOT drive a **claimed** Block Buddy's live face, which today is driven by its status key; and no host shows a Block Buddies link label as Avatar Spec verification (SPEC.md §11). Making the events route readable by third parties is a front-door change that needs DorkOS's own threat model before it is built (STREAM.md §10).

## 2. Claude Code (hooks)

Facts: hook events `SessionStart`, `PreToolUse`, `PermissionRequest`, `Elicitation`, `PostToolUse`, `Stop`, `SessionEnd`; `Notification` matchers `permission_prompt`, `idle_prompt`, `elicitation_dialog`, `elicitation_url_dialog`, `agent_needs_input`, `agent_completed`, `quota_auto_resume_*`.

| Fact | Claim |
|---|---|
| `SessionStart` | `idle` |
| first model output after a prompt, before any tool | `thinking` |
| `PreToolUse` | `working`, `detail` = tool name |
| text streaming to the terminal | `speaking` |
| `PermissionRequest` (fires at once; `permission_prompt` waits about six seconds) | `needs-you`, `attention: approval` |
| `Notification: permission_prompt` | `needs-you`, `attention: approval` |
| `Elicitation` | `needs-you`, `attention: input` (`auth` when it asks the person to open a URL) |
| `Notification: agent_needs_input`, `elicitation_dialog` | `needs-you`, `attention: input` |
| `Notification: elicitation_url_dialog` | `needs-you`, `attention: auth` |
| `Notification: idle_prompt` | `idle` |
| `Stop`, `agent_completed` | `idle` |
| `quota_auto_resume_fired` | `offline`, `cause: limit` until resumed |
| `SessionEnd` | `idle` (the agent can still run elsewhere); `offline` only if this was its only runtime |

The adapter runs as hook commands that `POST` claims to the producer or write them to the host's claim sink; it coalesces to one claim per second.

## 3. A2A (Agent2Agent) `TaskState`

| `TaskState` (1.0 / 0.3) | Claim |
|---|---|
| `TASK_STATE_SUBMITTED` / `submitted` | `thinking` |
| `TASK_STATE_WORKING` / `working` | `working` |
| `TASK_STATE_INPUT_REQUIRED` / `input-required` | `needs-you`, `attention: input` |
| `TASK_STATE_AUTH_REQUIRED` / `auth-required` | `needs-you`, `attention: auth` |
| `TASK_STATE_COMPLETED` / `completed` | `idle` |
| `TASK_STATE_CANCELED` / `canceled` | `idle` (or `error`, `cause: cancelled` if the host shows cancellations) |
| `TASK_STATE_FAILED` / `failed` | `error`, `cause: failed` |
| `TASK_STATE_REJECTED` / `rejected` | `error`, `cause: refused` |
| `TASK_STATE_UNSPECIFIED` / `unknown` | no claim |

The first spelling is the A2A 1.0 JSON wire form; the second is A2A 0.3's ([specification](https://a2a-protocol.org/latest/specification/)).

Streaming `TaskStatusUpdateEvent`s drive the claims; text artefacts streaming to a person MAY raise `speaking`. The Agent Card's `iconUrl` is a candidate for the avatar declaration (SPEC.md §7.8, step 2).

## 4. Linear Agents API

| Fact | Claim |
|---|---|
| session `pending` | `thinking` |
| session `active` with last activity `thought` | `thinking` |
| session `active` with last activity `action` | `working`, `detail` = `action` ("Searching") |
| session `active` with last activity `response` | `speaking` (short; then `idle`) |
| session `awaitingInput` or activity `elicitation` | `needs-you`, `attention: input`; with an `auth` signal, `attention: auth`; with a `select` signal, `attention: select` |
| session `error` or activity `error` | `error`, `cause: failed` |
| session `complete` | `idle` |
| session `stale` | `idle` (not `offline`: the agent can still run) |

## 5. Model Context Protocol (MCP)

| Fact | Claim |
|---|---|
| `elicitation/create` pending (form mode) | `needs-you`, `attention: input` |
| `elicitation/create` pending (url mode) | `needs-you`, `attention: auth` |
| `notifications/progress` flowing | `working`, `detail` = progress `message` |
| experimental task `input_required` | `needs-you`, `attention: input` |
| task `working` | `working` |
| task `failed` | `error`, `cause: failed`; `cancelled` → `idle` |

The table uses revision 2025-11-25. In revision 2026-07-28 an elicitation (form or url mode) arrives inside an `InputRequiredResult` (`resultType: "input_required"`, `inputRequests`) rather than as a server request, and tasks move to the `io.modelcontextprotocol/tasks` extension with the same statuses; the claims are the same.

A server's `icons` are a candidate avatar declaration for the server itself.

## 6. AG-UI

| Event | Claim |
|---|---|
| `RUN_STARTED` | `thinking` |
| `REASONING_*` | `thinking` |
| `TOOL_CALL_START` … `TOOL_CALL_END` | `working`, `detail` = tool name |
| `TEXT_MESSAGE_START` … `TEXT_MESSAGE_END` | `speaking` |
| `RUN_FINISHED` | `idle` |
| `RUN_FINISHED` with `outcome.type: interrupt` (a draft extension) | `needs-you`, `attention: input` |
| `RUN_ERROR` | `error`, `cause: failed` |

## 7. Model streaming APIs

**Anthropic Messages**: `message_start` → `thinking`; `content_block_delta` with `thinking_delta` → `thinking`; `text_delta` → `speaking`; `input_json_delta` (a tool call forming) → `working`; `message_stop` → the next claim comes from the application that runs the tool, else `idle`. `stop_reason`: `end_turn` → `idle`; `tool_use` → `working`; `max_tokens`, `model_context_window_exceeded` → `error`, `cause: failed` (or `idle` if the application continues); `refusal` → `error`, `cause: refused`; `pause_turn` → `thinking` (the turn continues); `server_timeout` → `error`, `cause: timed-out`.

**OpenAI Responses**: `response.created`, `response.in_progress` → `thinking`; `response.reasoning_summary_text.delta` → `thinking`; `response.output_text.delta` → `speaking`; `response.function_call_arguments.*` and tool `in_progress` events → `working`; `response.completed` → `idle`; `response.failed` → `error`, `cause: failed`; `response.incomplete` → `error`, `cause: failed`.

**Vercel AI SDK UI message stream**: `start` → `thinking`; `reasoning-*` → `thinking`; `tool-input-*`, `tool-output-available` → `working`; `text-*` → `speaking`; `tool-approval-request` → `needs-you`, `attention: approval` (the turn ends there, so hold it past `finish` until the approval comes back); `finish` with `finishReason` `stop` or `tool-calls` → `idle`; `error` → `error`, `cause: failed`; `abort` → `idle`.

## 8. Agent frameworks

**LangChain callbacks**: `on_llm_start` → `thinking`; `on_llm_new_token` → `speaking` (coalesced); `on_tool_start` → `working`, `detail` = tool name; `on_chain_error`, `on_tool_error` → `error`; `on_agent_finish`, `on_chain_end` → `idle`.

**OpenAI Agents SDK** (Python `RunHooks`): `on_llm_start` → `thinking`; `on_tool_start` → `working`; `on_tool_end` → `thinking`; `on_handoff` → event `greet` toward the target agent and `working`; `on_agent_end` → `idle`. The JS SDK has no LLM-start hook; its hook events are `agent_start` → `thinking`, `agent_tool_start` → `working`, `agent_tool_end` → `thinking`, `agent_handoff` → `greet` and `working`, `agent_end` → `idle`, and its run stream's `tool_approval_requested` item → `needs-you`, `attention: approval`.

**CrewAI event listeners**: `AgentExecutionStartedEvent` → `thinking`; `ToolUsageStartedEvent` → `working`; `ToolUsageFinishedEvent` → `thinking`; `AgentExecutionErrorEvent` → `error`; `AgentExecutionCompletedEvent` → `idle`.

**Claude Agent SDK**: `PreToolUse` hook or `tool_progress` → `working`, `detail` = tool name; `Stop` hook → `idle`; with `CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS=1`, `system` `session_state_changed` `requires_action` → `needs-you` (kind from the pending request; `approval` for a permission prompt) and `idle` → `idle`; `auth_status` while `isAuthenticating` → `needs-you`, `attention: auth`; `rate_limit_event` with status `rejected` → `offline`, `cause: limit`; `thinking` and `text` deltas as in §7; an in-process tool `set_avatar_mood({ mood, reason, ttlSeconds })` emits an `agent`-sourced mood claim.

## 9. Chat and work platforms

| Platform | Fact | Claim |
|---|---|---|
| Slack agents | `agents.sessions.setStatus` `processing` | `working` |
| | `active` | `idle` |
| | `suspended` | `needs-you`, `attention: input` |
| | `closed` | `idle` |
| GitHub Copilot agent tasks | `queued` → `thinking`; `in_progress` → `working`; `waiting_for_user` → `needs-you`, `attention: input`; `completed` → `idle`; `failed` → `error`; `timed_out` → `error`, `cause: timed-out`; `cancelled` → `idle` | |
| Devin | `working` → `working`; `waiting_for_user` → `needs-you`, `attention: input`; `waiting_for_approval` → `needs-you`, `attention: approval`; `finished` → `idle`; `usage_limit_exceeded`, `out_of_credits` → `offline`, `cause: limit`; `error` → `error` | |
| OpenHands | `running` → `working`; `waiting_for_confirmation` → `needs-you`, `attention: approval`; `paused` → `offline`, `cause: paused`; `stuck` → `error`, `cause: stuck`; `finished` → `idle`; `error` → `error` | |
| Codex pets | `running` → `working`; `waiting` → `needs-you`, with `attention` `approval`, `input` or `auth` when the reason is known; `review` (finished, not yet seen) → `idle`, with `unread` for that person where the producer supports it; `failed` → `error`, `cause: failed` | |
| OpenPets | `idle` → `idle`; `thinking` → `thinking`; `working`, `editing`, `running`, `testing` → `working`; `waiting` → `needs-you`, with `attention: approval` for a permission request; `success` → `idle`; `error` → `error`, `cause: failed`; `waving` → event `greet`; `celebrating` → event `celebrate` | |
| Telegram bot `sendChatAction` | `typing` → `speaking` (TTL 5 s); upload or record actions → `working` (TTL 5 s) | |

## 10. Agent-chosen moods

Any runtime can expose one tool to its agent:

```
set_avatar_mood({ mood: "glad" | "curious" | "sheepish" | "<ns>:<name>", reason: string, ttlSeconds?: number })
clear_avatar_mood({})
celebrate({ reason: string })
```

The tool emits `agent`-sourced claims. `reason` is required and private by default. Runtime states always win (SPEC.md §3.5). The tool SHOULD coalesce to one claim per second and skip unchanged values.

## 11. Writing a new adapter

1. List the runtime's lifecycle facts and find the moment a person must act; that is `needs-you`, and its kind is the attention value.
2. Map streaming of visible output to `speaking`, tool execution to `working`, everything before visible output to `thinking`.
3. Map the end of a turn to `idle`; map failure to `error` with a `cause`; map "cannot run" (paused, limit, unavailable) to `offline` with a `cause`; never map silence or last-seen to `offline`.
4. Renew live states at half their TTL; coalesce to one claim per second; never forward tokens.
5. Publish the mapping as a table in this file by pull request, with the runtime's documentation linked.
