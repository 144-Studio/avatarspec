// Adapter: OpenAI Responses API streaming (`ResponseStreamEvent`) → Avatar Spec claims.
// Verified against openai@7.25.0 typings (union at resources/responses/responses.d.ts:6676). The OpenAI Agents
// SDK's `raw_model_stream_event` wraps these, and the Vercel AI Gateway, OpenRouter and Cloudflare AI Gateway
// all proxy `/responses` unchanged, so this one adapter covers them.
//
// Mapping: response.created|queued|in_progress → thinking · reasoning_* → thinking · output_text.delta,
// refusal.delta, audio.* → speaking · function_call_arguments.*, custom_tool_call_input.*, mcp_call_*,
// built-in tool *_call.in_progress|searching|interpreting|generating → working · response.completed → idle
// (or working when the output holds a function_call the application must run) · response.failed → error
// failed · response.incomplete → error failed (max_output_tokens, content_filter) · error → error.
// What cannot be inferred: `needs-you`. A hosted MCP approval arrives as an `mcp_approval_request` output item
// and the response *completes*; only the application knows it is now waiting on a person, so it calls
// `onApprovalRequest()` itself. Apache-2.0.

export function createOpenAIResponsesAdapter(emit, opts = {}) {
  const endOfTurn = opts.endOfTurn ?? 'idle';
  const toolLabels = { file_search_call: 'Searching files', web_search_call: 'Searching the web', code_interpreter_call: 'Running code', image_generation_call: 'Making an image', mcp_call: 'Calling a tool', mcp_list_tools: 'Listing tools', shell_call: 'Running a command' };

  return {
    feed(ev) {
      if (!ev || typeof ev !== 'object' || typeof ev.type !== 'string') return;
      const t = ev.type;
      if (t === 'error') { emit({ state: 'error', cause: 'failed' }); return; }
      if (!t.startsWith('response.')) return;
      const rest = t.slice('response.'.length);

      if (rest === 'created' || rest === 'queued' || rest === 'in_progress') { emit({ state: 'thinking' }); return; }
      if (rest.startsWith('reasoning')) { emit({ state: 'thinking' }); return; }
      if (rest === 'output_text.delta' || rest === 'refusal.delta' || rest.startsWith('audio.')) { emit({ state: 'speaking' }); return; }
      if (rest === 'output_text.done' || rest === 'refusal.done' || rest === 'output_text.annotation.added') return;
      if (rest.startsWith('function_call_arguments.') || rest.startsWith('custom_tool_call_input.')) { emit({ state: 'working' }); return; }
      if (rest === 'output_item.added') {
        const item = ev.item ?? {};
        if (item.type === 'function_call' || item.type === 'custom_tool_call') emit({ state: 'working', detail: item.name });
        else if (item.type === 'reasoning') emit({ state: 'thinking' });
        else if (item.type === 'message') emit({ state: 'speaking' });
        else if (item.type === 'mcp_approval_request') emit({ state: 'needs-you', attention: 'approval', detail: item.name });
        else if (typeof item.type === 'string' && item.type.endsWith('_call')) emit({ state: 'working', detail: toolLabels[item.type] ?? item.type });
        return;
      }
      if (rest === 'output_item.done' || rest.startsWith('content_part.')) return;
      // Built-in tool progress: response.<tool>.<in_progress|searching|interpreting|generating|partial_image|completed|failed>
      const m = /^([a-z_]+)\.([a-z_]+)$/.exec(rest);
      if (m) {
        const [, tool, phase] = m;
        if (phase === 'completed') { emit({ state: 'thinking' }); return; }
        if (phase === 'failed') { emit({ state: 'error', cause: 'failed' }); return; }
        if (tool.endsWith('_call') || tool === 'mcp_list_tools' || tool === 'mcp_call_arguments' || tool.startsWith('shell_call') || tool === 'code_interpreter_call_code') { emit({ state: 'working', detail: toolLabels[tool] ?? tool }); return; }
      }
      if (rest === 'compaction.compacting') { emit({ state: 'working', detail: 'Compacting context' }); return; }

      if (rest === 'completed') {
        const out = ev.response?.output ?? [];
        const pendingTool = out.some((i) => i.type === 'function_call' || i.type === 'custom_tool_call');
        const pendingApproval = out.some((i) => i.type === 'mcp_approval_request');
        if (pendingApproval) emit({ state: 'needs-you', attention: 'approval' });
        else if (pendingTool) emit({ state: 'working' }); // the application runs it and calls again
        else if (endOfTurn === 'idle') emit({ state: 'idle' });
        return;
      }
      if (rest === 'failed') { emit({ state: 'error', cause: 'failed' }); return; }
      if (rest === 'incomplete') {
        const reason = ev.response?.incomplete_details?.reason;
        emit(reason === 'steered' ? { state: 'idle' } : { state: 'error', cause: 'failed' });
        return;
      }
      // Unknown response.* event: ignore (forward compatible).
    },
    /** The application decided the mcp_approval_request (or a tool approval of its own) is answered. */
    onApprovalResolved() { emit({ state: 'thinking' }); },
  };
}
