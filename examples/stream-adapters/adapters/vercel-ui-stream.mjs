// Adapter: Vercel AI SDK UI Message Stream (header `x-vercel-ai-ui-message-stream: v1`, SSE `data:` JSON parts)
// → Avatar Spec claims. Verified against AI SDK 7 (`ui-message-chunks.ts`) and the stream-protocol docs.
// Also fits `streamText().stream` (TextStreamPart) because the lifecycle names are the same where it matters.
//
// Mapping: start, start-step → thinking · reasoning-* → thinking · text-start/delta → speaking ·
// tool-input-*, tool-output-available (preliminary) → working · tool-approval-request → needs-you approval ·
// tool-approval-response → working (approved) or thinking (denied) · tool-output-denied → thinking ·
// tool-output-error, error → error failed · finish: stop|tool-calls|other → idle · length|content-filter → error ·
// interrupted → needs-you (the turn ended with approvals pending) · error → error · abort → idle.
// What cannot be inferred: nothing essential; this is the only model-side stream with an approval part.
// Note the turn *ends* when an approval is requested (finishReason 'interrupted' or 'tool-calls' with a request
// outstanding): the adapter keeps `needs-you` standing past `finish` in that case. Apache-2.0.

export function createVercelUiStreamAdapter(emit, opts = {}) {
  const endOfTurn = opts.endOfTurn ?? 'idle';
  let approvalsPending = 0;

  const api = {
    feed(part) {
      if (!part || typeof part !== 'object' || typeof part.type !== 'string') return;
      const t = part.type;
      if (t === 'start') { approvalsPending = 0; emit({ state: 'thinking' }); return; }
      if (t === 'start-step' || t === 'reset-step') { emit({ state: 'thinking' }); return; }
      if (t.startsWith('reasoning-')) { emit({ state: 'thinking' }); return; }
      if (t === 'text-start' || t === 'text-delta') { emit({ state: 'speaking' }); return; }
      if (t === 'text-end' || t === 'finish-step' || t === 'message-metadata' || t.startsWith('source-') || t === 'file' || t === 'custom' || t.startsWith('data-')) return;
      if (t === 'tool-input-start' || t === 'tool-input-available') { emit({ state: 'working', ...(part.toolName ? { detail: part.toolName } : {}) }); return; }
      if (t === 'tool-input-delta') { emit({ state: 'working' }); return; }
      if (t === 'tool-input-error') { emit({ state: 'thinking' }); return; } // the model gets the error and continues
      if (t === 'tool-approval-request') { approvalsPending++; emit({ state: 'needs-you', attention: 'approval', ...(part.reason ? { detail: part.reason } : {}) }); return; }
      if (t === 'tool-approval-response') { approvalsPending = Math.max(0, approvalsPending - 1); emit({ state: part.approved ? 'working' : 'thinking' }); return; }
      if (t === 'tool-output-available') { emit({ state: part.preliminary ? 'working' : 'thinking' }); return; }
      if (t === 'tool-output-denied') { emit({ state: 'thinking' }); return; }
      if (t === 'tool-output-error') { emit({ state: 'error', cause: 'failed' }); return; }
      if (t === 'error') { emit({ state: 'error', cause: 'failed' }); return; }
      if (t === 'abort') { emit({ state: 'idle' }); return; }
      if (t === 'finish') {
        if (approvalsPending > 0 || part.finishReason === 'interrupted') return; // needs-you stands until the client answers
        switch (part.finishReason) {
          case 'length':
          case 'content-filter':
          case 'error':
            emit({ state: 'error', cause: 'failed' }); return;
          case 'tool-calls': // the server-side loop ran out of steps with a tool call pending: the client resubmits
          case 'stop':
          case 'other':
          case undefined:
          default:
            if (endOfTurn === 'idle') emit({ state: 'idle' });
        }
      }
    },
    /** Feed one raw SSE `data:` payload (string). Skips [DONE]. */
    feedSse(payload) {
      const s = String(payload).trim();
      if (!s || s === '[DONE]') return;
      let json;
      try { json = JSON.parse(s); } catch { return; }
      api.feed(json);
    },
  };
  return api;
}
