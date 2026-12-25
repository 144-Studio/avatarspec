// Adapter: OpenAI Agents SDK (JS `@openai/agents`, `run(agent, input, { stream: true })`) → Avatar Spec claims.
// Verified against packages/agents-core/src/events.ts and the streaming / human-in-the-loop guides (2026-12-24).
//
// Stream events: raw_model_stream_event (wraps Responses API events; delegated to the Responses adapter) ·
// run_item_stream_event with name ∈ message_output_created · handoff_requested · handoff_occurred ·
// tool_search_called · tool_search_output_created · tool_called · tool_output · reasoning_item_created ·
// compaction_item_created · tool_approval_requested · agent_updated_stream_event.
//
// Mapping: tool_called → working (detail: tool name) · tool_output → thinking · reasoning_item_created → thinking ·
// message_output_created → speaking · handoff_requested → working · handoff_occurred → event greet toward the next
// agent · tool_approval_requested → needs-you approval (the stream then pauses; `stream.interruptions` holds the
// items) · the application's approve/reject and re-run → working / thinking · run completed without
// interruptions → idle · a thrown error (MaxTurnsExceededError, guardrail tripwires, ModelBehaviorError…) → error.
// Python has no tool_approval_requested event: the stream ends and `result.interruptions` is read, so the
// application calls `onInterrupted()` itself. Apache-2.0.

import { createOpenAIResponsesAdapter } from './openai-responses.mjs';

export function createOpenAIAgentsAdapter(emit, opts = {}) {
  const responses = createOpenAIResponsesAdapter(emit, { endOfTurn: 'defer' });
  let approvals = 0;

  return {
    feed(ev) {
      if (!ev || typeof ev !== 'object') return;
      switch (ev.type) {
        case 'raw_model_stream_event':
        case 'raw_response_event': { // Python spelling
          const inner = ev.data ?? ev.event;
          // The JS SDK re-wraps Responses events as { type: 'model', event } or 'output_text_delta' etc.
          if (inner?.type === 'model' && inner.event) responses.feed(inner.event);
          else if (inner?.type === 'output_text_delta') emit({ state: 'speaking' });
          else if (inner?.type === 'response_started') emit({ state: 'thinking' });
          else if (inner?.type === 'response_done') { /* the run loop decides */ }
          else if (inner && typeof inner.type === 'string' && inner.type.startsWith('response.')) responses.feed(inner);
          return;
        }
        case 'run_item_stream_event':
          switch (ev.name) {
            case 'reasoning_item_created': emit({ state: 'thinking' }); return;
            case 'message_output_created': emit({ state: 'speaking' }); return;
            case 'tool_called': emit({ state: 'working', ...(toolName(ev) ? { detail: toolName(ev) } : {}) }); return;
            case 'tool_search_called': emit({ state: 'working', detail: 'Finding tools' }); return;
            case 'tool_output':
            case 'tool_search_output_created': emit({ state: 'thinking' }); return;
            case 'handoff_requested': emit({ state: 'working', detail: 'Handing off' }); return;
            case 'handoff_occurred':
            case 'handoff_occured': // Python keeps the misspelling
              emit({ event: 'greet', target: ev.item?.targetAgent?.name ?? ev.item?.target_agent?.name });
              emit({ state: 'thinking' });
              return;
            case 'tool_approval_requested':
            case 'mcp_approval_requested':
              approvals++;
              emit({ state: 'needs-you', attention: 'approval', ...(toolName(ev) ? { detail: toolName(ev) } : {}) });
              return;
            case 'mcp_approval_response': approvals = Math.max(0, approvals - 1); emit({ state: 'thinking' }); return;
            case 'compaction_item_created': emit({ state: 'working', detail: 'Compacting context' }); return;
            default:
          }
          return;
        case 'agent_updated_stream_event':
          emit({ state: 'thinking' }); // a new agent took over
          return;
        default:
      }
    },
    /** `await stream.completed` resolved. If interruptions are pending, needs-you stands; else idle. */
    onCompleted(interruptions = []) {
      if (interruptions.length === 0) { approvals = 0; emit({ state: 'idle' }); }
      else if (approvals === 0) { approvals = interruptions.length; emit({ state: 'needs-you', attention: 'approval' }); }
    },
    /** The application approved or rejected an interruption and is re-running. */
    onResumed(approved) { approvals = 0; emit({ state: approved ? 'working' : 'thinking' }); },
    /** `run()` threw. */
    onError(err) {
      const name = err?.name ?? err?.constructor?.name ?? '';
      const cause = /MaxTurns/.test(name) ? 'stuck' : /Refusal|Guardrail/.test(name) ? 'refused' : /Timeout/.test(name) ? 'timed-out' : 'failed';
      emit({ state: 'error', cause });
    },
  };
}

function toolName(ev) {
  const raw = ev.item?.rawItem ?? ev.item?.raw_item ?? {};
  return raw.name ?? ev.item?.toolName ?? ev.item?.tool_name;
}
