// Live test: Claude Agent SDK through OpenRouter's Anthropic-shaped route. The SDK spawns the Claude Code CLI, which
// reads ANTHROPIC_BASE_URL and ANTHROPIC_AUTH_TOKEN; ANTHROPIC_API_KEY is set to empty so the CLI uses the token.
//
// NOT RUN BY DEFAULT: run-live.mjs skips this part unless --allow-claude-cli is given. The CLI is a large bundled
// program; run it only on a machine set aside for it (Linux CI, or a separate user account), never on a shared
// development machine. When it runs: an empty throwaway home and config dir; `tools: []` and every built-in tool
// disallowed; `strictMcpConfig: true` so only the in-process fake server exists; `maxBudgetUsd`; a timeout; and a
// `canUseTool` that allows the one fake tool and denies everything else. Needs `@anthropic-ai/claude-agent-sdk`
// and `zod` from the --deps folder, and the `claude` CLI on PATH.
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { SHORT, weatherResult } from '../lib/common.mjs';
import { createClaudeAgentSdkAdapter } from '../../../../adapters/claude-agent-sdk.mjs';

export const name = 'claude-agent-sdk';
// The fake tool is pre-allowed (`allowedTools`), so the SDK never calls `canUseTool` and no needs-you appears; the
// permission leg is covered by the demo's hand-written fixture. The CLI emits `session_state_changed: running` before
// `system/init`, hence the opening thinking → idle.
export const expected = ['thinking', 'idle', 'thinking', 'working', 'thinking', 'speaking', 'idle'];
export const needs = ['@anthropic-ai/claude-agent-sdk', 'zod'];

const ALLOWED_TOOL = 'mcp__fake__get_weather';
const BUILTIN_TOOLS = ['Agent', 'Bash', 'Edit', 'Glob', 'Grep', 'Read', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Skill', 'TodoWrite', 'Task', 'KillShell', 'BashOutput', 'ExitPlanMode', 'EnterPlanMode', 'ListMcpResourcesTool', 'ReadMcpResourceTool', 'CronCreate', 'CronDelete', 'CronList', 'SendMessage', 'ToolSearch', 'Workflow', 'EnterWorktree', 'ExitWorktree', 'ScheduleWakeup', 'TaskStop', 'ReportFindings'];

export async function run({ baseUrl, key, model, record, log, importFrom, scratchDir }) {
  const sdk = await importFrom('@anthropic-ai/claude-agent-sdk');
  const { z } = await importFrom('zod');
  const home = await mkdtemp(path.join(scratchDir, 'claude-live-'));
  const configDir = await mkdtemp(path.join(scratchDir, 'claude-config-'));
  const claims = [];
  const adapter = createClaudeAgentSdkAdapter((c) => claims.push(c));
  const weather = sdk.tool('get_weather', 'Current weather for a city (fake: always 71°F and clear).', { city: z.string() }, async (a) => ({ content: [{ type: 'text', text: weatherResult(a) }] }));
  const server = sdk.createSdkMcpServer({ name: 'fake', version: '1.0.0', tools: [weather] });
  const anthropicBase = baseUrl.replace(/\/v1\/?$/, ''); // the CLI appends /v1 itself
  const abortController = new AbortController();
  const timer = setTimeout(() => abortController.abort(), 180000);
  const q = sdk.query({
    prompt: SHORT.prompt,
    options: {
      cwd: home,
      includePartialMessages: true,
      permissionMode: 'default',
      maxTurns: 3,
      maxBudgetUsd: 0.5,
      tools: [],
      disallowedTools: BUILTIN_TOOLS,
      allowedTools: [ALLOWED_TOOL],
      mcpServers: { fake: server },
      strictMcpConfig: true,
      settingSources: [],
      abortController,
      env: {
        PATH: process.env.PATH, HOME: home, CLAUDE_CONFIG_DIR: configDir,
        // OpenRouter's documented Claude Code setup: base URL without /v1, the key as the auth token, API key empty.
        ANTHROPIC_BASE_URL: anthropicBase, ANTHROPIC_AUTH_TOKEN: key, ANTHROPIC_API_KEY: '',
        ANTHROPIC_MODEL: model, ANTHROPIC_DEFAULT_HAIKU_MODEL: model, ANTHROPIC_DEFAULT_SONNET_MODEL: model, ANTHROPIC_DEFAULT_OPUS_MODEL: model, CLAUDE_CODE_SUBAGENT_MODEL: model,
        CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1', DISABLE_TELEMETRY: '1', DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(SHORT.maxTokens * 4),
      },
      canUseTool: async (toolName, input) => {
        adapter.onPermissionRequest(toolName);
        const allowed = toolName === ALLOWED_TOOL;
        adapter.onPermissionResolved(allowed);
        return allowed ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 'Only the fake weather tool is allowed in this test.', interrupt: true };
      },
    },
  });
  try {
    for await (const m of q) {
      record.push(m);
      adapter.feed(m);
      if (m.type === 'result') log(`${name}: result ${m.subtype}${m.is_error ? ' (error)' : ''}, turns ${m.num_turns}`);
    }
  } finally { clearTimeout(timer); }
  return claims;
}
