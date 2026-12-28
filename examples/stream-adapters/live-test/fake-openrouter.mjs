#!/usr/bin/env node
// A fake OpenRouter for testing run-live.mjs without a key or the network. Loopback only.
//   node fake-openrouter.mjs --port 8599 [--usage 1] [--step 0.4] [--poison] [--shrink]
// Routes (under /api/v1): GET /key (usage grows by --step per model call), POST /chat/completions,
// POST /responses, POST /messages. Every route needs `Authorization: Bearer <anything>`; the key is never checked
// against a value, only for presence. Streams come from the demos' fixtures.
// --poison makes /responses answer 500 with a body that echoes the Authorization header and a fake account id,
// which is what a careless script would print or save. --shrink makes usage go DOWN after the first call.
// --port 0 takes a free port; the first line printed says which.
// Apache-2.0.

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from '../lib/serve.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = parseArgs(process.argv.slice(2));
const port = Number(args.port ?? 8599);
let usage = Number(args.usage ?? 1);
const step = Number(args.step ?? 0.4);
const poison = args.poison === 'true';
const shrink = args.shrink === 'true';
const fixtures = path.resolve(here, '..');

const lines = async (rel) => (await readFile(path.join(fixtures, rel), 'utf8')).split('\n').filter((l) => l.trim() && !l.includes('"__')).map((l) => JSON.parse(l));

async function streamJson(res, events, { eventNames = false } = {}) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
  res.write(': OPENROUTER PROCESSING\n\n');
  for (const ev of events) {
    if (eventNames) res.write(`event: ${ev.type}\n`);
    res.write(`data: ${JSON.stringify(ev)}\n\n`);
    await new Promise((r) => setTimeout(r, 15));
  }
  if (!eventNames) res.write('data: [DONE]\n\n');
  res.end();
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  const auth = req.headers.authorization ?? (req.headers['x-api-key'] ? `Bearer ${req.headers['x-api-key']}` : '');
  if (!/^Bearer \S+$/.test(auth)) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { code: 401, message: 'No auth credentials found' } })); }
  let body = '';
  for await (const chunk of req) body += chunk;
  const p = url.pathname;
  const spend = () => { usage = shrink ? usage - step : usage + step; };
  try {
    if (p === '/api/v1/key' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ data: { label: 'fake', usage, limit: 100, limit_remaining: 100 - usage, is_free_tier: false } }));
    }
    if (p === '/api/v1/chat/completions' && req.method === 'POST') {
      spend();
      const req2 = JSON.parse(body);
      const hasToolResult = Array.isArray(req2.messages) && req2.messages.some((m) => m.role === 'tool');
      const all = await lines('openai-compatible-gateway/fixtures/openai-chat-tool-call.jsonl');
      const cut = all.findIndex((c) => c.choices?.[0]?.finish_reason === 'tool_calls');
      return streamJson(res, hasToolResult ? all.slice(cut + 2) : all.slice(0, cut + 2));
    }
    if (p === '/api/v1/responses' && req.method === 'POST') {
      spend();
      if (poison) {
        res.writeHead(500, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: { code: 500, message: `Upstream failure for ${auth} (account user_fake_12345, header ${Buffer.from(auth.slice(7)).toString('base64')})` } }));
      }
      return streamJson(res, await lines('openai-responses/fixtures/openai-responses-web-search.jsonl'), { eventNames: true });
    }
    if (p === '/api/v1/messages' && req.method === 'POST') {
      spend();
      const all = await lines('anthropic-messages/fixtures/anthropic-messages-refusal.jsonl');
      const stop = all.findIndex((e) => e.type === 'message_stop');
      return streamJson(res, all.slice(0, stop + 1), { eventNames: true });
    }
    res.writeHead(404); res.end('not found');
  } catch (err) {
    res.writeHead(500); res.end(String(err.message));
  }
});

server.listen(port, '127.0.0.1', () => console.log(`fake openrouter on http://127.0.0.1:${server.address().port}/api/v1 (usage starts at $${usage}, ${shrink ? '-' : '+'}$${step} per call${poison ? ', poisoned /responses' : ''})`));
process.on('SIGINT', () => server.close(() => process.exit(0)));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
