# OpenAI Agents SDK → Avatar Spec

Drives `<as-avatar>` from the stream `run(agent, input, { stream: true })` returns: `raw_model_stream_event` (Responses API events), `run_item_stream_event` (`tool_called`, `tool_output`, `message_output_created`, `reasoning_item_created`, `handoff_requested`, `handoff_occurred`, `tool_approval_requested`, …) and `agent_updated_stream_event`. A tool with `needsApproval` pauses the run; `stream.interruptions` holds the request, and the avatar shows `needs-you · approval` until the person answers and the run resumes. A handoff fires the `greet` event toward the next agent.

## Fixture mode (no key, no network)

```sh
node run.mjs      # replays fixtures/openai-agents-approval-openrouter-live.jsonl, serves the page on 127.0.0.1:8472
node run.mjs --fixture fixtures/openai-agents-handoff-approval.jsonl   # hand-written, with a handoff between two agents
```

The default fixture is a scrubbed recording of `run(agent, input, { stream: true })` (`@openai/agents` 0.25.0 over Chat Completions through OpenRouter, `openai/gpt-4.1-nano`, 2026-12-25): one `needsApproval` tool, approved and resumed; its `__host` lines stand in for the application's `onCompleted` and `onResumed` calls. Open the printed URL. The page also works from any static server that serves the repository root.

## Live mode

```sh
npm install --ignore-scripts @openai/agents zod
OPENAI_API_KEY=… OPENAI_MODEL=… node run.mjs --live [--prompt "…"]
```

Two agents: Triage hands off to Deployer, whose `deploy_production` tool needs approval. The approval is asked in the terminal; `state.approve()` or `state.reject()` and `run(agent, state, { stream: true })` resume the run. The Python SDK has no `tool_approval_requested` event: there, read `result.interruptions` after the stream ends and call the adapter's `onCompleted(interruptions)`, which the JavaScript demo does too.

## Mapping

| Stream event | State |
|---|---|
| `agent_updated_stream_event` | thinking |
| `reasoning_item_created` | thinking |
| `tool_called`, `tool_search_called` | working, detail = tool name |
| `tool_output`, `tool_search_output_created` | thinking |
| `message_output_created` | speaking |
| `handoff_requested` | working |
| `handoff_occurred` | event greet → target agent, then thinking |
| `tool_approval_requested` (JS), `mcp_approval_requested` (Python) | needs-you approval |
| `stream.completed` with interruptions / without | needs-you stands / idle |
| approve / reject and re-run | working / thinking |
| `MaxTurnsExceededError` · guardrail tripwires, `ModelRefusalError` · timeouts · other | error stuck · refused · timed-out · failed |
| `raw_model_stream_event` | the Responses API mapping ([`adapters/openai-responses.mjs`](../../../adapters/openai-responses.mjs)) |

## Test

```sh
node --test test.mjs
```
