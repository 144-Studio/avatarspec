// Adapter: Claude Agent SDK (`@anthropic-ai/claude-agent-sdk` `query()`; also `claude -p --output-format
// stream-json --verbose --include-partial-messages`) → Avatar Spec claims.
// Verified against SDK 0.3.304 typings (sdk.d.ts) and a recorded stream (examples/stream-adapters/claude-agent-sdk/fixtures/). Apache-2.0.
//
// The SDK yields `SDKMessage`s. Three layers carry state, from coarse to fine:
//   1. `system/session_state_changed { state: idle | running | requires_action }` (needs env
//      CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS=1): the one message that says "blocked on a person" directly.
//   2. `system/status { status: requesting | compacting }`, `tool_progress`, `assistant`, `user` (tool results),
//      `result`, `auth_status`, `rate_limit_event`: message-level lifecycle.
//   3. `stream_event` (with `includePartialMessages: true`): the raw Anthropic Messages events, which give
//      thinking / speaking / working their real timing. Delegated to the Anthropic Messages adapter.
// `needs-you` also comes from the host's own `canUseTool` callback (or a `PermissionRequest` hook), so the host
// wires `onPermissionRequest()` / `onPermissionResolved()` into the same adapter. Subagent traffic
// (`parent_tool_use_id != null`) is ignored by default: the parent's state is what the person sees.

import { createAnthropicMessagesAdapter } from './anthropic-messages.mjs';

export function createClaudeAgentSdkAdapter(rawEmit, opts = {}) {
  const onlyTopLevel = opts.onlyTopLevel ?? true;
  let lastState = null;
  const emit = (claim) => { if (claim.state) lastState = claim.state; rawEmit(claim); };
  const messages = createAnthropicMessagesAdapter(emit, { endOfTurn: 'defer' });
  let turnOpen = false;
  let blocked = false; // requires_action / permission prompt / elicitation / auth

  const topLevel = (m) => !onlyTopLevel || m.parent_tool_use_id == null;
  const unblock = (state) => { if (blocked) { blocked = false; emit({ state }); } };

  return {
    feed(m) {
      if (!m || typeof m !== 'object') return;
      switch (m.type) {
        case 'system':
          switch (m.subtype) {
            case 'init': emit({ state: 'idle' }); return;
            case 'session_state_changed':
              if (m.state === 'requires_action') { blocked = true; emit({ state: 'needs-you', attention: 'approval' }); }
              else if (m.state === 'idle') { blocked = false; turnOpen = false; emit({ state: 'idle' }); }
              else if (m.state === 'running') {
                // Coarse signal: only claim thinking when nothing finer is already standing (idle or blocked).
                blocked = false; turnOpen = true;
                if (lastState == null || lastState === 'idle' || lastState === 'needs-you') emit({ state: 'thinking' });
              }
              return;
            case 'status':
              if (m.status === 'requesting') { turnOpen = true; unblock('thinking'); emit({ state: 'thinking' }); }
              else if (m.status === 'compacting') emit({ state: 'working', detail: 'Compacting context' });
              return;
            case 'api_retry':
            case 'model_refusal_fallback': emit({ state: 'thinking' }); return;
            case 'elicitation_complete': unblock('thinking'); return;
            case 'hook_started': emit({ state: 'working', detail: `Hook: ${m.hook_name ?? m.hook_event ?? ''}`.trim() }); return;
            case 'permission_denied': return; // the turn continues; the model is told
            case 'task_started': case 'task_progress': case 'task_notification': case 'task_updated':
            case 'background_tasks_changed': case 'compact_boundary': case 'thinking_tokens': case 'notification':
            case 'informational': case 'files_persisted': case 'commands_changed': case 'memory_recall':
            case 'worker_shutting_down': case 'hook_progress': case 'hook_response': case 'plugin_install':
            case 'local_command_output': case 'control_request_progress': case 'mirror_error':
            case 'model_refusal_no_fallback': case 'session_writes_lost':
            default: return;
          }
        case 'stream_event':
          if (!topLevel(m)) return;
          turnOpen = true;
          if (blocked) unblock('thinking');
          messages.feed(m.event);
          return;
        case 'assistant': {
          if (!topLevel(m)) return;
          if (m.error) { emit({ state: 'error', cause: assistantErrorCause(m.error) }); return; }
          const blocks = m.message?.content ?? [];
          const tool = blocks.find((b) => b.type === 'tool_use' || b.type === 'server_tool_use' || b.type === 'mcp_tool_use');
          if (tool) emit({ state: 'working', detail: tool.name });
          else if (blocks.some((b) => b.type === 'text')) emit({ state: 'speaking' });
          else if (blocks.some((b) => b.type === 'thinking' || b.type === 'redacted_thinking')) emit({ state: 'thinking' });
          return;
        }
        case 'user':
          if (!topLevel(m)) return;
          if (Array.isArray(m.message?.content) && m.message.content.some((b) => b.type === 'tool_result')) { unblock('thinking'); emit({ state: 'thinking' }); }
          return;
        case 'tool_progress':
          if (!topLevel(m)) return;
          emit({ state: 'working', detail: m.tool_name });
          return;
        case 'auth_status':
          if (m.isAuthenticating) { blocked = true; emit({ state: 'needs-you', attention: 'auth' }); }
          else if (m.error) emit({ state: 'error', cause: 'failed' });
          else unblock('idle');
          return;
        case 'rate_limit_event':
          if (m.rate_limit_info?.status === 'rejected') emit({ state: 'offline', cause: 'limit' });
          return;
        case 'result':
          turnOpen = false; blocked = false;
          if (m.subtype === 'success') emit(m.is_error ? { state: 'error', cause: 'failed' } : { state: 'idle' });
          else if (m.subtype === 'error_max_turns' || m.subtype === 'error_max_budget_usd' || m.subtype === 'error_max_structured_output_retries') emit({ state: 'error', cause: 'stuck' });
          else emit({ state: 'error', cause: terminalCause(m.terminal_reason) });
          return;
        case 'tool_use_summary': case 'prompt_suggestion': case 'conversation_reset': case 'command_lifecycle':
          return;
        default:
          // The CLI's final line may omit `type` (seen in the recorded fixture: `{ duration_api_ms, stop_reason, ... }`).
          if (m.type === undefined && m.duration_api_ms !== undefined) { turnOpen = false; blocked = false; emit(m.is_error ? { state: 'error', cause: 'failed' } : { state: 'idle' }); }
      }
    },
    /** Host: the SDK's `canUseTool` callback (or a PermissionRequest hook) is waiting on a person. */
    onPermissionRequest(toolName) { blocked = true; emit({ state: 'needs-you', attention: 'approval', ...(toolName ? { detail: toolName } : {}) }); },
    /** Host: the person answered. */
    onPermissionResolved(allowed) { blocked = false; emit({ state: allowed ? 'working' : 'thinking' }); },
    /** Host: AskUserQuestion / an MCP elicitation (form or URL) is waiting on a person. */
    onQuestion(kind = 'input') { blocked = true; emit({ state: 'needs-you', attention: kind === 'url' ? 'auth' : 'input' }); },
    get turnOpen() { return turnOpen; },
  };
}

function assistantErrorCause(code) {
  if (code === 'rate_limit' || code === 'overloaded') return 'failed';
  if (code === 'authentication_failed' || code === 'billing_error' || code === 'account_on_hold') return 'failed';
  return 'failed';
}
function terminalCause(reason) {
  if (reason === 'blocking_limit') return 'stuck';
  if (reason === 'aborted_streaming') return 'cancelled';
  return 'failed';
}
