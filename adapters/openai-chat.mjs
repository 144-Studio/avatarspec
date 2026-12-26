// Adapter: OpenAI Chat Completions streaming (`ChatCompletionChunk`) → Avatar Spec claims.
// Verified against openai@7.25.0 typings. Also covers every OpenAI-compatible gateway that proxies this shape:
// OpenRouter (/api/v1/chat/completions), Vercel AI Gateway (/v1/chat/completions), Cloudflare AI Gateway
// (/openai/chat/completions, /compat/chat/completions, /ai/v1/chat/completions).
//
// The stream has no event names: it is a flat list of chunks. Everything is inferred from the delta:
//   first chunk → thinking · delta.content → speaking · delta.tool_calls → working · delta.reasoning (OpenRouter
//   extension) → thinking · finish_reason: stop|length|content_filter → idle (or error) · tool_calls → working
//   (the application runs the tool) · a chunk with top-level `error` (OpenRouter) → error.
// What cannot be inferred: `needs-you` (nothing in this API waits on a person), and the state while the
// application runs client-side tools between calls. The adapter accepts parsed JSON chunks; `: comment` lines
// (OpenRouter's `: OPENROUTER PROCESSING`, Vercel's `: heartbeat`) and `data: [DONE]` are handled by `feedSse`.
// The trailing usage chunk is ignored in both shapes: OpenAI's `choices: []` and OpenRouter's repeat of the finish
// chunk with `usage` attached. Apache-2.0.

export function createOpenAIChatAdapter(emit, opts = {}) {
  const endOfTurn = opts.endOfTurn ?? 'idle';
  let started = false;
  let finished = false; // the last chunk seen was a finish

  const api = {
    feed(chunk) {
      if (!chunk || typeof chunk !== 'object') return;
      if (chunk.error) { emit({ state: 'error', cause: errorCause(chunk.error) }); started = false; finished = false; return; }
      const choice = Array.isArray(chunk.choices) ? chunk.choices[0] : undefined;
      if (!choice) return; // the trailing usage-only chunk (OpenAI with include_usage sends `choices: []`)
      const d = choice.delta ?? {};
      // OpenRouter's usage chunk repeats the finish chunk's choice instead (finish_reason set, empty delta, `usage`
      // attached), straight after the finish. Only then is it ignored: the same chunk as the first and only one of a
      // reply (a content filter that stopped it before any text, say) is a real finish and maps like any other.
      if (finished && chunk.usage && choice.finish_reason && emptyDelta(d)) { finished = false; return; }
      finished = false;
      if (!started) { started = true; emit({ state: 'thinking' }); }
      if (Array.isArray(d.tool_calls) && d.tool_calls.length) {
        const name = d.tool_calls.find((t) => t.function?.name)?.function?.name;
        emit({ state: 'working', ...(name ? { detail: name } : {}) });
      } else if (typeof d.reasoning === 'string' && d.reasoning.length) {
        emit({ state: 'thinking' }); // OpenRouter / reasoning models extension; not in the OpenAI type
      } else if (typeof d.content === 'string' && d.content.length) {
        emit({ state: 'speaking' });
      } else if (typeof d.refusal === 'string' && d.refusal.length) {
        emit({ state: 'speaking' }); // a refusal is still text to the person
      }
      switch (choice.finish_reason) {
        case 'tool_calls':
        case 'function_call':
          emit({ state: 'working' }); // the application runs the tool and calls again
          started = false;
          finished = true;
          break;
        case 'stop':
          if (endOfTurn === 'idle') emit({ state: 'idle' });
          started = false;
          finished = true;
          break;
        case 'length':
        case 'content_filter':
          emit(endOfTurn === 'idle' ? { state: 'error', cause: 'failed' } : { state: 'thinking' });
          started = false;
          finished = true;
          break;
        case 'error': // OpenRouter
          emit({ state: 'error', cause: 'failed' });
          started = false;
          finished = true;
          break;
        default:
      }
    },
    /** Feed one raw SSE `data:` payload (string). Skips [DONE]; the caller strips `data: `. */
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

function emptyDelta(d) {
  return !(Array.isArray(d.tool_calls) && d.tool_calls.length) && !(typeof d.content === 'string' && d.content.length)
    && !(typeof d.reasoning === 'string' && d.reasoning.length) && !(typeof d.refusal === 'string' && d.refusal.length);
}

function errorCause(err) {
  const code = Number(err?.code);
  if (code === 408) return 'timed-out';
  if (code === 402 || code === 429) return 'failed';
  return 'failed';
}
