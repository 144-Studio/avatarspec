// Live test: OpenAI Agents SDK (JavaScript) through OpenRouter, Chat Completions model over the OpenRouter base
// URL, with an OpenAI client that never retries and times out. One agent, one fake tool that needs approval; the
// test approves it itself and resumes. The run stream events are what gets recorded. Needs `@openai/agents`,
// `openai` and `zod` from the --deps folder.
import { SHORT, WEATHER_TOOL, weatherResult } from '../lib/common.mjs';
import { createOpenAIAgentsAdapter } from '../../../../adapters/openai-agents.mjs';

export const name = 'openai-agents';
export const expected = ['thinking', 'working', 'needs-you/approval', 'working', 'thinking', 'speaking', 'idle'];
export const needs = ['@openai/agents', 'openai', 'zod'];

export async function run({ baseUrl, key, model, record, log, importFrom }) {
  const agents = await importFrom('@openai/agents');
  const OpenAI = (await importFrom('openai')).default;
  const { z } = await importFrom('zod');
  const { Agent, run: runAgent, tool, OpenAIProvider, setDefaultModelProvider, setTracingDisabled } = agents;
  setTracingDisabled(true); // tracing would export to OpenAI's platform; not through a gateway, not in a test
  const client = new OpenAI({ apiKey: key, baseURL: baseUrl, maxRetries: 0, timeout: 60000 });
  setDefaultModelProvider(new OpenAIProvider({ openAIClient: client, useResponses: false }));
  const claims = [];
  const adapter = createOpenAIAgentsAdapter((c) => claims.push(c));
  const weather = tool({ name: WEATHER_TOOL.name, description: WEATHER_TOOL.description, parameters: z.object({ city: z.string() }), needsApproval: true, execute: async (a) => weatherResult(a) });
  const agent = new Agent({ name: 'Forecaster', model, instructions: 'Answer in one short sentence. Use the tool once.', tools: [weather], modelSettings: { maxTokens: SHORT.maxTokens } });
  const signal = AbortSignal.timeout(180000);
  let stream = await runAgent(agent, SHORT.prompt, { stream: true, maxTurns: 3, signal });
  for (let round = 0; round < 3; round++) {
    for await (const ev of stream) { record.push(ev); adapter.feed(ev); }
    await stream.completed;
    const interruptions = stream.interruptions ?? [];
    adapter.onCompleted(interruptions);
    if (interruptions.length === 0) break;
    for (const item of interruptions) stream.state.approve(item);
    adapter.onResumed(true);
    log(`${name}: approval given, resuming`);
    stream = await runAgent(agent, stream.state, { stream: true, maxTurns: 3, signal });
  }
  return claims;
}
