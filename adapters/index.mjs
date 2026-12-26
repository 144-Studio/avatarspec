// Registry of adapters: name → factory(emit, opts). Each adapter is a pure reducer over one stream shape;
// `emit(claim)` receives { state, attention?, cause?, detail?, ttl? } or { event, target? } or { mood, reason, ttl? }.
import { createClaudeAgentSdkAdapter } from './claude-agent-sdk.mjs';
import { createAnthropicMessagesAdapter } from './anthropic-messages.mjs';
import { createOpenAIChatAdapter } from './openai-chat.mjs';
import { createOpenAIResponsesAdapter } from './openai-responses.mjs';
import { createVercelUiStreamAdapter } from './vercel-ui-stream.mjs';
import { createOpenAIAgentsAdapter } from './openai-agents.mjs';
import { createClaudeCodeHooksAdapter } from './claude-code-hooks.mjs';

export const ADAPTERS = {
  'claude-agent-sdk': createClaudeAgentSdkAdapter,
  'claude-code-hooks': createClaudeCodeHooksAdapter,
  'anthropic-messages': createAnthropicMessagesAdapter,
  'openai-chat': createOpenAIChatAdapter,
  'openai-responses': createOpenAIResponsesAdapter,
  'vercel-ui-stream': createVercelUiStreamAdapter,
  'openai-agents': createOpenAIAgentsAdapter,
};

export {
  createClaudeAgentSdkAdapter, createAnthropicMessagesAdapter, createOpenAIChatAdapter,
  createOpenAIResponsesAdapter, createVercelUiStreamAdapter, createOpenAIAgentsAdapter, createClaudeCodeHooksAdapter,
};
