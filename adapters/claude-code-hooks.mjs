// Adapter: Claude Code hooks → Avatar Spec claims (ADAPTERS.md §2, verified against the hooks reference 2026-12-24).
//
// A hook command receives one JSON object on stdin with `hook_event_name` and the event's fields. The events that
// carry state: SessionStart · UserPromptSubmit · PreToolUse · PostToolUse · PostToolUseFailure · PermissionRequest ·
// Notification (`notification_type`: permission_prompt · idle_prompt · elicitation_dialog · elicitation_url_dialog ·
// agent_needs_input · agent_completed · quota_auto_resume_fired · …) · Elicitation · ElicitationResult · Stop ·
// SubagentStart · SubagentStop · Interrupt · PreCompact · PostCompact · SessionEnd.
//
// Hooks are push, not a stream: each fires as its own process, so the adapter is stateless and the producer does
// the coalescing. `PermissionRequest` fires at once when a permission decision is needed; the `permission_prompt`
// notification only after a few seconds, so both map to needs-you and the first one wins. Apache-2.0.

export function createClaudeCodeHooksAdapter(emit) {
  return {
    feed(h) {
      if (!h || typeof h !== 'object') return;
      switch (h.hook_event_name) {
        case 'SessionStart': emit({ state: 'idle' }); return;
        case 'UserPromptSubmit': emit({ state: 'thinking' }); return;
        case 'PreToolUse': emit({ state: 'working', ...(h.tool_name ? { detail: h.tool_name } : {}) }); return;
        case 'PostToolUse':
        case 'PostToolUseFailure': emit({ state: 'thinking' }); return;
        case 'PermissionRequest': emit({ state: 'needs-you', attention: 'approval', ...(h.tool_name ? { detail: h.tool_name } : {}) }); return;
        case 'PermissionDenied': emit({ state: 'thinking' }); return;
        case 'Elicitation': emit({ state: 'needs-you', attention: h.mode === 'url' ? 'auth' : 'input' }); return;
        case 'ElicitationResult': emit({ state: 'thinking' }); return;
        case 'Notification':
          switch (h.notification_type) {
            case 'permission_prompt': emit({ state: 'needs-you', attention: 'approval' }); return;
            case 'agent_needs_input':
            case 'elicitation_dialog': emit({ state: 'needs-you', attention: 'input' }); return;
            case 'elicitation_url_dialog': emit({ state: 'needs-you', attention: 'auth' }); return;
            case 'idle_prompt':
            case 'agent_completed':
            case 'elicitation_complete':
            case 'elicitation_response': emit({ state: 'idle' }); return;
            case 'quota_auto_resume_fired':
            case 'quota_auto_resume_stale':
            case 'quota_auto_resume_disabled': emit({ state: 'offline', cause: 'limit' }); return;
            default: return; // auth_success, auth_storage_failure, plugin_notification: no state
          }
        case 'SubagentStart': emit({ state: 'working', detail: 'Running a helper' }); return;
        case 'SubagentStop': emit({ state: 'thinking' }); return;
        case 'PreCompact': emit({ state: 'working', detail: 'Compacting context' }); return;
        case 'PostCompact': emit({ state: 'thinking' }); return;
        case 'Stop':
        case 'Interrupt': emit({ state: 'idle' }); return;
        case 'SessionEnd': emit({ state: 'idle' }); return; // offline only if this was the agent's only runtime
        default: // Setup, TaskCreated, ConfigChange, FileChanged, … carry no state
      }
    },
  };
}
