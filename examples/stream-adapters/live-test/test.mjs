// node --test examples/stream-adapters/live-test/test.mjs
// Dry run of run-live.mjs against the fake OpenRouter: no real key, no network. Checks the three fetch-based SDK
// tests end to end, the scrubbed recordings, every refusal of the guard (caps, base URL, key shape, shrinking usage),
// and that a planted key echoed by the server never reaches the console, the report or a recording.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, readdir, mkdtemp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const FAKE = path.join(here, 'fake-openrouter.mjs');
const LIVE = path.join(here, 'run-live.mjs');
const scratchRoot = path.resolve(here, '..', '..', '..', '.temp'); // git-ignored; may not exist on a fresh clone
await mkdir(scratchRoot, { recursive: true });
const FAKE_KEY = 'sk-or-v1-PLANTEDtestkeyNOTasecretAAAA1234567890';
const FAKE_KEY_B64 = Buffer.from(FAKE_KEY).toString('base64');

async function withFake(opts, fn) {
  const child = spawn(process.execPath, [FAKE, '--port', '0', ...opts], { stdio: ['ignore', 'pipe', 'inherit'] });
  const base = await new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => { out += d; const url = /^fake openrouter on (\S+) /m.exec(out); if (url) resolve(url[1]); });
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error(`the fake server exited with ${code} before it was ready`)));
  });
  try { return await fn(base); } finally { child.kill(); }
}

// Every dry run passes a made-up --max-total unless the test gives its own; the flag is required.
const live = (args, out, key = FAKE_KEY) => run(process.execPath, [LIVE, '--out', out, '--scratch', out, ...(args.includes('--max-total') ? [] : ['--max-total', '10']), ...args], { env: { ...process.env, OPENROUTER_API_KEY: key } }).catch((e) => e);
const noKey = (text) => !text.includes(FAKE_KEY) && !text.includes(FAKE_KEY_B64) && !text.includes('PLANTED');

test('three fetch-based SDKs pass against the fake; recordings are scrubbed', async () => {
  const out = await mkdtemp(path.join(scratchRoot, 'live-dry-'));
  try {
    await withFake(['--usage', '1', '--step', '0.01'], async (base) => {
      const r = await live(['--base-url', base, '--only', 'openai-chat,openai-responses,anthropic-messages'], out);
      assert.equal(r.code ?? 0, 0, r.stdout + r.stderr);
      assert.ok(noKey(r.stdout + r.stderr), 'the key never appears in output');
      const files = await readdir(out);
      for (const sdk of ['openai-chat', 'openai-responses', 'anthropic-messages']) {
        assert.ok(files.includes(`${sdk}.jsonl`), `${sdk}.jsonl written`);
        const text = await readFile(path.join(out, `${sdk}.jsonl`), 'utf8');
        assert.ok(noKey(text) && !/Bearer/.test(text), 'no key in the recording');
        assert.ok(!/chatcmpl-made-up-1|resp_made_up|msg_made_up/.test(text), 'ids are replaced');
        assert.ok(text.includes('made-up-'), 'ids map to stable fakes');
        assert.ok(!/\/Users\//.test(text), 'no local paths');
      }
      const reportFile = files.find((f) => f.startsWith('report-') && f.endsWith('.json'));
      const report = JSON.parse(await readFile(path.join(out, reportFile), 'utf8'));
      assert.equal(report.results.length, 3);
      for (const x of report.results) assert.ok(x.ok && x.matches, `${x.sdk}: ${JSON.stringify(x.observed)} vs ${JSON.stringify(x.expected)} ${x.error ?? ''}`);
      assert.equal(report.usageBefore, 1);
      assert.ok(report.spentThisRun > 0 && report.spentThisRun < 0.1);
    });
  } finally { await rm(out, { recursive: true, force: true }); }
});

test('the Claude Agent SDK part is skipped unless --allow-claude-cli', async () => {
  const out = await mkdtemp(path.join(scratchRoot, 'live-dry-'));
  try {
    await withFake(['--step', '0.01'], async (base) => {
      const r = await live(['--base-url', base, '--only', 'claude-agent-sdk'], out);
      assert.equal(r.code ?? 0, 0);
      assert.match(r.stdout, /claude-agent-sdk: skipped/);
    });
  } finally { await rm(out, { recursive: true, force: true }); }
});

test('a key echoed in an error body never reaches the console, the report or a recording', async () => {
  const out = await mkdtemp(path.join(scratchRoot, 'live-dry-'));
  try {
    await withFake(['--step', '0.01', '--poison'], async (base) => {
      const r = await live(['--base-url', base, '--only', 'openai-responses'], out);
      assert.equal(r.code, 2, 'the SDK failed, so the run exits 2');
      assert.ok(noKey(r.stdout + r.stderr), 'console is clean');
      assert.match(r.stdout, /openai-responses: FAILED: responses answered HTTP 500/);
      assert.ok(!/user_fake/.test(r.stdout + r.stderr), 'the error body (with an account id) is never quoted');
      const files = await readdir(out);
      for (const f of files) assert.ok(noKey(await readFile(path.join(out, f), 'utf8')), `${f} is clean`);
    });
  } finally { await rm(out, { recursive: true, force: true }); }
});

test('refuses to start above the usage ceiling', async () => {
  const out = await mkdtemp(path.join(scratchRoot, 'live-dry-'));
  try {
    await withFake(['--usage', '42'], async (base) => {
      const r = await live(['--base-url', base, '--only', 'openai-chat'], out);
      assert.equal(r.code, 1);
      assert.match(r.stdout, /refusing to start: key usage \$42\.0000 is above the \$10\.00 ceiling/);
      assert.ok(!(await readdir(out)).some((f) => f.endsWith('.jsonl')), 'nothing was recorded');
    });
  } finally { await rm(out, { recursive: true, force: true }); }
});

test('stops after the SDK that crosses the per-run cap, and when usage goes down', async () => {
  const out = await mkdtemp(path.join(scratchRoot, 'live-dry-'));
  try {
    await withFake(['--usage', '0', '--step', '0.4'], async (base) => {
      const r = await live(['--base-url', base, '--only', 'openai-chat,openai-responses', '--max-run', '0.5'], out);
      assert.equal(r.code, 1);
      assert.match(r.stdout, /stopping: this run has spent \$0\.8000, above the \$0\.50 cap/);
      const files = await readdir(out);
      assert.ok(files.includes('openai-chat.jsonl'));
      assert.ok(!files.includes('openai-responses.jsonl'));
    });
    await withFake(['--usage', '5', '--step', '0.1', '--shrink'], async (base) => {
      const r = await live(['--base-url', base, '--only', 'openai-chat,openai-responses'], out);
      assert.equal(r.code, 1);
      assert.match(r.stdout, /stopping: key usage went down/);
    });
  } finally { await rm(out, { recursive: true, force: true }); }
});

test('bad caps, a bad base URL, a bare flag and a malformed key are refused before any request', async () => {
  const out = await mkdtemp(path.join(scratchRoot, 'live-dry-'));
  try {
    const base = 'http://127.0.0.1:1/api/v1'; // nothing listens; the refusals must come first
    for (const [args, re] of [
      [['--base-url', base, '--max-run', 'abc'], /--max-run must be a number between 0 and 1/],
      [['--base-url', base, '--max-run'], /--max-run needs a value/],
      [['--base-url', base, '--max-run', '7'], /--max-run must be a number between 0 and 1/],
      [['--base-url', base, '--max-total', '0'], /--max-total must be a number between 0 and 10/],
      [['--base-url', base, '--max-total', '99'], /--max-total must be a number between 0 and 10/],
      [['--base-url', 'http://openrouter.ai/api/v1'], /--base-url must be https:\/\/openrouter\.ai\/api\/v1 or a loopback address/],
      [['--base-url', 'https://evil.example/api/v1'], /--base-url must be/],
      [['--base-url', 'https://openrouter.ai.evil.example/api/v1'], /--base-url must be/],
    ]) {
      const r = await live(args, out);
      assert.equal(r.code, 2, args.join(' '));
      assert.match(r.stderr, re, args.join(' '));
    }
    const badKey = await live(['--base-url', base], out, 'not-an-openrouter-key\nsecond-line');
    assert.equal(badKey.code, 2);
    assert.match(badKey.stderr, /does not look like an OpenRouter key/);
    assert.ok(!(badKey.stderr + badKey.stdout).includes('second-line'), 'a malformed key is never quoted');
    const none = await live(['--base-url', base], out, '');
    assert.equal(none.code, 2);
    assert.match(none.stderr, /OPENROUTER_API_KEY is not set/);
  } finally { await rm(out, { recursive: true, force: true }); }
});

test('scrubber: provider ids are replaced wherever they appear, not only under known keys', async () => {
  const { makeScrubber } = await import('./lib/common.mjs');
  const out = makeScrubber()({ itemId: 'gen-1700000000-AbCdEfGhIjKl', nested: { callId: 'call_AbCdEfGhIjKlMnOp' }, list: ['resp_0123456789abcdef', 'plain text stays'], id: 'chatcmpl-xyz123456', created: 1234567890, created_at: '2001-02-03T04:05:06.000Z' });
  assert.equal(out.created, 1700000000);
  assert.equal(out.created_at, '2023-11-14T22:13:20.000Z');
  assert.equal(out.itemId, 'itemId-made-up-1');
  assert.equal(out.nested.callId, 'callId-made-up-2');
  assert.equal(out.list[0], 'id-made-up-3');
  assert.equal(out.list[1], 'plain text stays');
  assert.equal(out.id, 'id-made-up-4');
  assert.ok(!JSON.stringify(out).includes('AbCdEf'));
});

test('scrubber: run times go, under written_at as well as the other time keys', async () => {
  const { makeScrubber } = await import('./lib/common.mjs');
  const out = makeScrubber()({ written_at: '2001-02-03T04:05:06.789Z', nested: [{ written_at: '2001-02-03T04:05:07.000Z', timestamp: 1234567890 }], ttft_ms: 123 });
  assert.equal(out.written_at, '2023-11-14T22:13:20.000Z');
  assert.equal(out.nested[0].written_at, '2023-11-14T22:13:20.000Z');
  assert.equal(out.nested[0].timestamp, 1700000000);
  assert.equal(out.ttft_ms, 123, 'durations are not times of day and stay');
  assert.ok(!JSON.stringify(out).includes('2001-'));
});

test('scrubber: cost fields and the capability list are dropped wherever they appear', async () => {
  const { makeScrubber } = await import('./lib/common.mjs');
  const out = makeScrubber()({
    total_cost_usd: 0.123, capabilities: ['made_up_v1', 'other_v2'],
    modelUsage: { 'made-up/model': { inputTokens: 10, costUSD: 0.1, costBasis: 'list' } },
    model_usage_since_last_result: { 'made-up/model': { outputTokens: 2, costUSD: 0.1, costBasis: 'list' } },
    usage: { input_tokens: 10, output_tokens: 2 },
  });
  assert.deepEqual(out, { modelUsage: { 'made-up/model': { inputTokens: 10 } }, model_usage_since_last_result: { 'made-up/model': { outputTokens: 2 } }, usage: { input_tokens: 10, output_tokens: 2 } });
  assert.ok(!/cost|capabilities/i.test(JSON.stringify(out)));
});

test('scrubber: only the exact fake tool name passes; ids match across keys; scrubbing twice changes nothing', async () => {
  const { makeScrubber } = await import('./lib/common.mjs');
  const scrub = makeScrubber();
  const out = scrub({
    tools: ['mcp__fake__get_weather', 'mcp__other__do_thing_abcdef'],
    content: [{ type: 'tool_use', id: 'toolu_0123456789abcdef', name: 'mcp__fake__get_weather' }, { type: 'tool_use', id: 'toolu_fedcba9876543210', name: 'toolu_0123456789abcdef' }],
    result: { tool_use_id: 'toolu_0123456789abcdef' },
  });
  assert.equal(out.tools[0], 'mcp__fake__get_weather', 'the fake tool name is the one value let through');
  assert.equal(out.tools[1], 'id-made-up-1', 'another MCP-shaped name is still scrubbed');
  assert.equal(out.content[0].name, 'mcp__fake__get_weather');
  assert.equal(out.content[1].name, 'id-made-up-2', 'a real id under name is scrubbed, not skipped');
  assert.equal(out.content[0].id, 'id-made-up-2');
  assert.equal(out.result.tool_use_id, 'id-made-up-2', 'the tool result still names its call');
  assert.equal(out.content[1].id, 'id-made-up-3');
  assert.deepEqual(makeScrubber()(out), out, 'already scrubbed values stay');
  assert.equal(makeScrubber()({ id: 'chatcmpl-made-up-1' }).id, 'id-made-up-1', 'a made-up-looking id that is not this scrubber\'s own is still replaced');
  assert.ok(!JSON.stringify(out).includes('0123456789'));
});

test('--max-total is required and bounded; --max-run keeps its ceiling as the default', async () => {
  const out = await mkdtemp(path.join(scratchRoot, 'live-dry-'));
  try {
    await withFake(['--step', '0.01'], async (base) => {
      const missing = await run(process.execPath, [LIVE, '--out', out, '--scratch', out, '--base-url', base, '--only', 'openai-chat'], { env: { ...process.env, OPENROUTER_API_KEY: FAKE_KEY } }).catch((e) => e);
      assert.equal(missing.code, 2);
      assert.match(missing.stderr, /--max-total is required/);
      const tooHigh = await live(['--base-url', base, '--only', 'openai-chat', '--max-total', '11'], out);
      assert.equal(tooHigh.code, 2);
      assert.match(tooHigh.stderr, /--max-total must be a number between 0 and 10/);
      assert.ok(!(await readdir(out)).some((f) => f.endsWith('.jsonl')), 'nothing was recorded');
    });
  } finally { await rm(out, { recursive: true, force: true }); }
});
