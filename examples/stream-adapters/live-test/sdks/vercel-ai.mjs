// Live test: Vercel AI SDK (AI SDK 7) through OpenRouter, using the OpenAI-compatible provider pointed at the
// OpenRouter base URL. One fake tool that needs approval; the test approves it itself. The UI message stream parts
// are what gets recorded. Needs `ai`, `@ai-sdk/openai-compatible` and `zod` from the --deps folder.
import { redact, SHORT, WEATHER_TOOL, weatherResult } from '../lib/common.mjs';
import { createVercelUiStreamAdapter } from '../../../../adapters/vercel-ui-stream.mjs';

export const name = 'vercel-ai';
export const expected = ['thinking', 'working', 'needs-you/approval', 'working', 'thinking', 'speaking', 'idle'];
export const needs = ['ai', '@ai-sdk/openai-compatible', 'zod'];

export async function run({ baseUrl, key, model, record, log, importFrom }) {
  const ai = await importFrom('ai');
  const { createOpenAICompatible } = await importFrom('@ai-sdk/openai-compatible');
  const { z } = await importFrom('zod');
  const provider = createOpenAICompatible({ name: 'openrouter', baseURL: baseUrl, apiKey: key });
  const claims = [];
  const adapter = createVercelUiStreamAdapter((c) => claims.push(c));
  const getWeather = ai.tool({ description: WEATHER_TOOL.description, inputSchema: z.object({ city: z.string() }), execute: async (a) => JSON.parse(weatherResult(a)) });
  let messages = [{ role: 'user', parts: [{ type: 'text', text: SHORT.prompt }] }];
  let failure = null;
  for (let round = 0; round < 3; round++) {
    const result = ai.streamText({
      model: provider(model),
      tools: { get_weather: getWeather },
      toolApproval: { get_weather: 'user-approval' },
      maxOutputTokens: SHORT.maxTokens,
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(90000),
      onError: ({ error }) => { failure = redact(String(error?.message ?? error)).slice(0, 200); log(`${name}: stream error: ${failure}`); },
      messages: await ai.convertToModelMessages(messages),
    });
    // The SDK's default onError prints the whole error object; with ours, a redacted line is logged and the run fails.
    const [forAdapter, forMessage] = result.toUIMessageStream({ onError: (error) => { const m = redact(String(error?.message ?? error)).slice(0, 200); failure ??= m; return m; } }).tee();
    const pending = [];
    let last;
    const rebuilt = (async () => { for await (const m of ai.readUIMessageStream({ stream: forMessage })) last = m; })();
    for await (const part of forAdapter) { record.push(part); adapter.feed(part); if (part.type === 'tool-approval-request') pending.push(part); }
    await rebuilt;
    if (failure) throw new Error(`stream failed: ${failure}`);
    if (pending.length === 0) break;
    const assistant = last ?? { role: 'assistant', parts: [] };
    for (const req of pending) {
      for (const p of assistant.parts) if (p.approval?.id === req.approvalId || p.toolCallId === req.toolCallId) p.approval = { id: req.approvalId, approved: true };
      const resp = { type: 'tool-approval-response', approvalId: req.approvalId, approved: true };
      record.push(resp); adapter.feed(resp);
    }
    messages = [...messages, assistant];
    log(`${name}: approval given, resubmitting`);
  }
  return claims;
}
