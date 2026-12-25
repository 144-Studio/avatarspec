// Adapter: Anthropic Messages API streaming (`RawMessageStreamEvent`, also the beta variant the
// Claude Agent SDK wraps) → Avatar Spec claims. Verified against @anthropic-ai/sdk 0.123.0 typings.
//
// Events: message_start · content_block_start · content_block_delta · content_block_stop · message_delta · message_stop.
// Deltas: text_delta · input_json_delta · thinking_delta · signature_delta · citations_delta (· compaction_delta, beta).
// stop_reason: end_turn · max_tokens · stop_sequence · tool_use · pause_turn · refusal · model_context_window_exceeded (· compaction, beta).
//
// What can be inferred: thinking (message_start, thinking blocks), speaking (text blocks), working (a tool_use
// block forming; server tools running). What cannot: `needs-you` (the API never waits on a person) and the
// state *between* messages while the application runs a client tool. `endOfTurn: 'defer'` leaves the end of
// the turn to the application (an agent loop); `'idle'` claims idle at message_stop (single-call use).
// Apache-2.0.

export function createAnthropicMessagesAdapter(emit, opts = {}) {
  const endOfTurn = opts.endOfTurn ?? 'idle';
  const blocks = new Map(); // index -> block type
  let stopReason = null;

  return {
    feed(ev) {
      if (!ev || typeof ev !== 'object') return;
      switch (ev.type) {
        case 'message_start':
          blocks.clear();
          stopReason = null;
          emit({ state: 'thinking' });
          return;
        case 'content_block_start': {
          const b = ev.content_block ?? {};
          blocks.set(ev.index, b.type);
          if (b.type === 'thinking' || b.type === 'redacted_thinking') emit({ state: 'thinking' });
          else if (b.type === 'text') emit({ state: 'speaking' });
          else if (b.type === 'tool_use' || b.type === 'mcp_tool_use') emit({ state: 'working', detail: b.name });
          else if (b.type === 'server_tool_use') emit({ state: 'working', detail: serverToolLabel(b.name) });
          // *_tool_result blocks: the server tool finished; the model continues (thinking) until the next block
          else if (typeof b.type === 'string' && b.type.endsWith('_tool_result')) emit({ state: 'thinking' });
          return;
        }
        case 'content_block_delta': {
          const d = ev.delta ?? {};
          if (d.type === 'text_delta') emit({ state: 'speaking' });
          else if (d.type === 'thinking_delta') emit({ state: 'thinking' });
          else if (d.type === 'input_json_delta') emit({ state: 'working' }); // same state again only renews (STREAM.md §5)
          return;
        }
        case 'content_block_stop':
          blocks.delete(ev.index);
          return;
        case 'message_delta':
          stopReason = ev.delta?.stop_reason ?? null;
          return;
        case 'message_stop':
          switch (stopReason) {
            case 'tool_use':
              // The application now runs the tool. It should claim working/idle itself; we leave `working`
              // standing (it lapses to idle by TTL if the application never speaks again).
              emit({ state: 'working' });
              return;
            case 'pause_turn':
              emit({ state: 'thinking' }); // the server asks the application to continue the turn
              return;
            case 'refusal':
              emit({ state: 'error', cause: 'refused' });
              return;
            case 'max_tokens':
            case 'model_context_window_exceeded':
              emit({ state: endOfTurn === 'defer' ? 'thinking' : 'error', ...(endOfTurn === 'defer' ? {} : { cause: 'failed' }) });
              return;
            case 'end_turn':
            case 'stop_sequence':
            case 'compaction':
            default:
              if (endOfTurn === 'idle') emit({ state: 'idle' });
              // 'defer': the agent loop decides (the Claude Agent SDK's `result` message does).
          }
          return;
        case 'error': // raw SSE error event (the SDK throws it as APIError instead)
          emit({ state: 'error', cause: ev.error?.type === 'overloaded_error' ? 'failed' : 'failed' });
          return;
        default:
          // ping and unknown events: nothing
      }
    },
  };
}

function serverToolLabel(name) {
  return ({
    web_search: 'Searching the web', web_fetch: 'Fetching a page', code_execution: 'Running code',
    bash_code_execution: 'Running code', text_editor_code_execution: 'Editing a file',
    tool_search_tool_regex: 'Finding tools', tool_search_tool_bm25: 'Finding tools', advisor: 'Consulting',
  })[name] ?? name;
}
