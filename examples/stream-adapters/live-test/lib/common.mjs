// Shared pieces for the live tests: the key (environment only, never printed), redaction, the spend guard, an SSE
// reader, the recording scrubber, and a small recorder. Apache-2.0.

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

// ---- the key, and everything that must never see it leave the process
const KEY_SHAPE = /^sk-or-v1-[A-Za-z0-9]+$/;
let KEY = null;

/** The API key, read from the environment only and full-matched against OpenRouter's shape. Never quoted. */
export function apiKey() {
  const raw = process.env.OPENROUTER_API_KEY;
  if (typeof raw !== 'string' || raw.length === 0) throw new Error('OPENROUTER_API_KEY is not set');
  if (!KEY_SHAPE.test(raw)) throw new Error('OPENROUTER_API_KEY does not look like an OpenRouter key (sk-or-v1-…); refusing to use it');
  KEY = raw;
  return raw;
}

const SHAPES = [/sk-or-v1-[A-Za-z0-9]+/g, /sk-[A-Za-z0-9_-]{16,}/g, /Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, /"?authorization"?\s*[:=]\s*"?[^"\s,}]+/gi];
/** Remove the exact key, its base64 forms and the known shapes from any string. Applied to every log line, error, report and recording. */
export function redact(text) {
  let s = String(text);
  if (KEY) {
    for (const needle of [KEY, Buffer.from(KEY).toString('base64'), Buffer.from(KEY).toString('base64url'), encodeURIComponent(KEY)]) {
      if (needle && needle.length >= 8) s = s.split(needle).join('[redacted]');
    }
  }
  for (const re of SHAPES) s = s.replace(re, '[redacted]');
  return s;
}
/** True if the exact key (or a plain base64 form of it) still appears in the text. The final gate before any file is written. */
export function holdsKey(text) {
  if (!KEY) return false;
  const s = String(text);
  return [KEY, Buffer.from(KEY).toString('base64'), Buffer.from(KEY).toString('base64url')].some((n) => s.includes(n));
}

// ---- fetch with the rules every request follows: the allow-listed base only, no redirects, a timeout
export const ALLOWED_BASE = 'https://openrouter.ai/api/v1';
export function checkBaseUrl(baseUrl) {
  let u;
  try { u = new URL(baseUrl); } catch { throw new Error('--base-url is not a URL'); }
  const loopback = u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
  if (baseUrl.replace(/\/$/, '') !== ALLOWED_BASE && !loopback) throw new Error(`--base-url must be ${ALLOWED_BASE} or a loopback address`);
  return baseUrl.replace(/\/$/, '');
}
export function requestInit(key, init = {}) {
  return { redirect: 'error', signal: AbortSignal.timeout(init.timeoutMs ?? 60000), ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${key}` } };
}
/** An error for a failed response that carries status and the provider's error code only, never the body. */
export async function responseError(where, res) {
  let code = '';
  try { const j = await res.json(); code = j?.error?.code ?? j?.error?.type ?? ''; } catch { /* body is not JSON or already consumed; it is never quoted */ }
  return new Error(`${where} answered HTTP ${res.status}${code ? ` (${code})` : ''}`);
}

/** Current usage of the key in US dollars, from GET <base>/key. */
export async function readUsage(baseUrl, key) {
  const res = await fetch(`${baseUrl}/key`, requestInit(key, { timeoutMs: 15000 }));
  if (!res.ok) throw await responseError('GET /key', res);
  const body = await res.json();
  const usage = body?.data?.usage;
  if (typeof usage !== 'number' || !Number.isFinite(usage) || usage < 0) throw new Error('GET /key did not return data.usage as a non-negative number');
  return usage;
}

// Built-in ceilings for the two caps, in US dollars: arbitrary round bounds chosen for this script. `--max-run`
// defaults to its ceiling; `--max-total` (the key's usage ceiling) has no default and must be given on the command line.
export const CAP_MAX = { run: 1, total: 10 };
export const REQUIRED_CAPS = new Set(['max-total']);
/** A cap flag: finite, positive, no higher than the built-in ceiling. Anything else is refused, never defaulted. */
export function parseCap(name, raw, max) {
  if (raw === undefined) {
    if (REQUIRED_CAPS.has(name)) throw new Error(`--${name} is required: the ceiling in US dollars, at most ${max}`);
    return max;
  }
  const n = typeof raw === 'string' && /^\d+(\.\d+)?$/.test(raw.trim()) ? Number(raw) : NaN;
  if (!Number.isFinite(n) || n <= 0 || n > max) throw new Error(`--${name} must be a number between 0 and ${max}`);
  return n;
}

/**
 * The spend guard. `maxTotal` is the ceiling on the key's total usage before a run may start; `maxRun` is the
 * ceiling on what one run may add. `check()` re-reads usage and throws when either is crossed, or when usage ever
 * goes down (a sign the endpoint is not what it should be). No retries anywhere.
 */
export function spendGuard({ baseUrl, key, maxTotal, maxRun, log }) {
  let start = null, last = null;
  return {
    async begin() {
      start = last = await readUsage(baseUrl, key);
      log(`usage before: $${start.toFixed(4)} (ceiling $${maxTotal.toFixed(2)}, per-run cap $${maxRun.toFixed(2)})`);
      if (start > maxTotal) throw new Error(`refusing to start: key usage $${start.toFixed(4)} is above the $${maxTotal.toFixed(2)} ceiling`);
      return start;
    },
    async check(label) {
      const now = await readUsage(baseUrl, key);
      if (now < last) throw new Error(`stopping: key usage went down from $${last.toFixed(4)} to $${now.toFixed(4)}`);
      last = now;
      const spent = now - start;
      log(`usage after ${label}: $${now.toFixed(4)} (this run $${spent.toFixed(4)})`);
      if (spent > maxRun) throw new Error(`stopping: this run has spent $${spent.toFixed(4)}, above the $${maxRun.toFixed(2)} cap`);
      if (now > maxTotal) throw new Error(`stopping: key usage $${now.toFixed(4)} is above the $${maxTotal.toFixed(2)} ceiling`);
      return now;
    },
    get start() { return start; },
  };
}

/** Read an SSE response body and yield { event, data } blocks; comment lines are skipped. */
export async function* sse(body) {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      let event = null; const data = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      }
      if (data.length) yield { event, data: data.join('\n') };
    }
  }
}

/** Distinct consecutive states from a list of claims, attention/cause folded in. */
export function distinctStates(claims) {
  const out = [];
  for (const c of claims) {
    if (!c.state) continue;
    const k = c.state + (c.attention ? `/${c.attention}` : '') + (c.cause ? `/${c.cause}` : '');
    if (out[out.length - 1] !== k) out.push(k);
  }
  return out;
}

// ---- scrubbing. A recording must hold no key, account, request or session identifier, and no local path. Ids are
// replaced by stable made-up ones (the same real id always maps to the same fake id inside one recording).
const ID_KEYS = new Set(['id', 'request_id', 'session_id', 'uuid', 'response_id', 'item_id', 'message_id', 'call_id', 'tool_use_id', 'tool_call_id', 'toolCallId', 'approvalId', 'previous_response_id', 'generation_id', 'conversation_id', 'api_message_id', 'task_id', 'run_id', 'user', 'user_id', 'safety_identifier', 'session', 'label', 'agent_id', 'prompt_id', 'trace_id', 'span_id', 'itemId', 'callId', 'messageId', 'responseId', 'previousResponseId', 'generationId', 'approval_id', 'approval_request_id']);
// Provider ids also turn up as plain values under other keys (OpenRouter `gen-…`, OpenAI `call_…`, `resp_…`,
// `chatcmpl-…`, Anthropic `msg_…`, `toolu_…`): scrub them wherever they are.
const ID_VALUE_RE = /^(gen|chatcmpl|resp|msg|call|req|toolu|item|fc|rs|ws|mcp|mcpr|ig|ci|srvtoolu)[-_][A-Za-z0-9_-]{6,}$/;
// Cost fields (`total_cost_usd`, `costUSD`, `costBasis`) and the CLI's capability list are dropped wherever they appear.
const DROP_KEYS = new Set(['system_fingerprint', 'x_groq', 'provider', 'cost', 'total_cost_usd', 'costUSD', 'costBasis', 'is_byok', 'cost_details', 'upstream_id', 'upstream_inference_cost', 'capabilities', 'apiKeySource', 'cwd', 'original_cwd', 'transcript_path', 'output_file', 'memory_paths', 'messaging_socket_path', 'claude_code_version', 'slash_commands', 'skills', 'plugins', 'agents', 'mcp_servers', 'env', 'headers', 'request', 'rawRequest']);
const PATH_RE = /(\/Users\/[^\s"'\\]+|\/home\/[^\s"'\\]+|\/private\/(?:tmp|var)\/[^\s"'\\]+)/g;
// Timestamps say when a recording was made: replaced with one fixed made-up value (seconds or ISO string).
const TIME_KEYS = new Set(['created', 'created_at', 'createdAt', 'timestamp', 'written_at', 'start_time', 'end_time', 'started_at', 'completed_at', 'startTime', 'endTime']);
const FIXED_SECONDS = 1700000000;
const FIXED_ISO = '2023-11-14T22:13:20.000Z';
// The one value that looks like a provider id but is not one: the fake tool's MCP name. Only this exact string passes.
const KEEP_VALUES = new Set(['mcp__fake__get_weather']);
// A value this scrubber already produced (`<key>-made-up-<n>`, the key one it labels ids with) stays as it is, so
// scrubbing a recording twice changes nothing. Other `…-made-up-…` strings are somebody else's and are treated as ids.
const MADE_UP_RE = /^([A-Za-z_]+)-made-up-\d+$/;
const ownMadeUp = (s) => { const m = MADE_UP_RE.exec(s); return !!m && (m[1] === 'id' || ID_KEYS.has(m[1])); };

export function makeScrubber() {
  // One made-up id per real value, whatever key it sits under, so a tool result's `tool_use_id` still names its
  // call's `id`. The label is the first key the value was seen under; one counter across the recording.
  const map = new Map();
  let counter = 0;
  const fake = (k, v) => {
    if (!map.has(v)) map.set(v, `${k}-made-up-${++counter}`);
    return map.get(v);
  };
  const scrub = (value, parentKey) => {
    if (parentKey && TIME_KEYS.has(parentKey) && (typeof value === 'number' || typeof value === 'string')) {
      return typeof value === 'number' ? FIXED_SECONDS : FIXED_ISO;
    }
    if (typeof value === 'string') {
      let s = redact(value).replace(PATH_RE, '/made-up-path');
      if (KEEP_VALUES.has(s) || ownMadeUp(s)) return s;
      if (parentKey && ID_KEYS.has(parentKey) && s) s = fake(parentKey, s);
      else if (ID_VALUE_RE.test(s)) s = fake('id', s);
      return s;
    }
    if (Array.isArray(value)) return value.map((v) => scrub(v, parentKey));
    if (value && typeof value === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(value)) {
        if (DROP_KEYS.has(k)) continue;
        out[k] = scrub(v, k);
      }
      return out;
    }
    return value;
  };
  return scrub;
}

/** Write text to a file only if it holds no key and nothing key-shaped survived redaction. */
export async function writeClean(file, text) {
  const cleaned = redact(text);
  if (holdsKey(cleaned) || SHAPES.some((re) => { re.lastIndex = 0; return re.test(cleaned); })) throw new Error(`${path.basename(file)}: still holds something that looks like a key; not written`);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, cleaned);
}

/** Collects raw events for one SDK and writes a scrubbed JSONL recording. */
export function recorder(name, outDir) {
  const events = [];
  return {
    push(ev) { events.push(ev); },
    get events() { return events; },
    async save() {
      const scrub = makeScrubber();
      const file = path.join(outDir, `${name}.jsonl`);
      await writeClean(file, events.map((e) => JSON.stringify(scrub(e))).join('\n') + '\n');
      return file;
    },
  };
}

export const SHORT = { maxTokens: 120, prompt: 'Use the get_weather tool for Reykjavik, then answer in one short sentence.' };
export const WEATHER_TOOL = { name: 'get_weather', description: 'Current weather for a city (fake: always 71°F and clear).', parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] } };
export const weatherResult = (args) => JSON.stringify({ city: args?.city ?? 'Reykjavik', tempF: 71, sky: 'clear' });
