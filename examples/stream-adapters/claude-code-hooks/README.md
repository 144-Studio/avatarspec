# Claude Code hooks → Avatar Spec

Drives `<as-avatar>` from a Claude Code session through its hooks. Claude Code runs a configured command for each hook event with one JSON object on stdin; `hook.mjs` maps that object to Avatar Spec claims and POSTs them to the demo producer's `/claims` route. Hooks are push, not a stream, so this demo is also the simplest example of the claim-ingest binding: any local process can `POST /claims` with `[{ agent, state, source }]` and the producer does the rest (precedence, TTL, coalescing, SSE).

## Fixture mode (no key, no network, no Claude Code)

```sh
node run.mjs      # replays fixtures/claude-code-hooks-session.jsonl (hook inputs) through the adapter, serves the page on 127.0.0.1:8478
```

Open the printed URL. The page also works from any static server that serves the repository root.

## Live mode

```sh
node run.mjs --live
```

It serves the producer and prints a `hooks` block for the project's `.claude/settings.json` that points every state-carrying event at `hook.mjs`. Start `claude` in that project and the avatar follows the session: `thinking` on a prompt, `working` per tool, `needs-you · approval` on every permission prompt (`PermissionRequest` fires at once; the `permission_prompt` notification follows a few seconds later and maps the same way), `idle` on `Stop`. No API key is involved: the hook runs inside whatever session you already have. `hook.mjs` never blocks the session: it prints nothing, exits 0, and gives the POST two seconds.

Environment for the hook: `AVATARSPEC_CLAIMS_URL` (default `http://127.0.0.1:8478/claims`), `AVATARSPEC_AGENT` (default `scout`).

## Mapping

| Hook event | State |
|---|---|
| `SessionStart` | idle |
| `UserPromptSubmit` | thinking |
| `PreToolUse` | working, detail = `tool_name` |
| `PostToolUse`, `PostToolUseFailure` | thinking |
| `PermissionRequest`; `Notification` permission_prompt | needs-you approval |
| `PermissionDenied` | thinking |
| `Elicitation` (form / url); `Notification` elicitation_dialog, agent_needs_input / elicitation_url_dialog | needs-you input / auth |
| `ElicitationResult`; `Notification` elicitation_complete, elicitation_response | thinking / idle |
| `Notification` idle_prompt, agent_completed | idle |
| `Notification` quota_auto_resume_* | offline, cause limit |
| `SubagentStart` / `SubagentStop` | working "Running a helper" / thinking |
| `PreCompact` / `PostCompact` | working "Compacting context" / thinking |
| `Stop`, `Interrupt` | idle |
| `SessionEnd` | idle (offline only if this was the agent's only runtime) |
| `Setup`, `TaskCreated`, `ConfigChange`, `FileChanged`, … | nothing |

## The `/claims` route

`POST /claims` takes a JSON array of at most 100 claims, each `{ agent, state | mood | event, attention?, cause?, detail?, reason?, target?, ttl?, source }`. The server checks every value against the vocabulary and answers 202, or 400 with a one-word reason. It is loopback-only and behind the same Host check as every other route. A mood needs a `reason`; `attention` is only valid with `needs-you`, `cause` only with `error` or `offline`.

It accepts local processes only, never a page in a browser: a request carrying an `Origin` header is refused (403), the content-type must be exactly `application/json` (415 otherwise), and no preflight is ever approved. A browser cannot send a JSON-typed POST without that preflight, and always sends `Origin` on the no-cors kind it can send, so a hostile page on the same machine cannot drive the avatar.

## Test

```sh
node --test test.mjs
```
