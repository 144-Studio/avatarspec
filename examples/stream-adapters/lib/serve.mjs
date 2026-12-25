// Shared local server for the demos' run.mjs scripts. Serves the repository root as static files (so a demo
// page can load ../../component/as-avatar.js and ../../packages/* by relative URL), plus:
//   GET /stream           the Avatar Spec SSE binding from the producer (STREAM.md §6.1)
//   GET /stream/snapshot  one snapshot frame (STREAM.md §6.3)
//   GET /source           a debug channel of the source SDK events, for the page's left column (not Avatar Spec)
// Loopback only. No auth: this is a demo for one person on one machine. Apache-2.0.

import http from 'node:http';
import { stat, realpath } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.jsonl': 'application/x-ndjson', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.apng': 'image/apng', '.gif': 'image/gif', '.md': 'text/plain; charset=utf-8', '.sse': 'text/plain; charset=utf-8' };

export async function startServer({ producer, port = 8471, root: rootIn = REPO_ROOT, open = '/' }) {
  const root = await realpath(rootIn); // compare served files against the real root, so symlinks cannot escape it
  const rawSubs = new Set();
  const broadcastSource = (ev) => { const line = `event: source\ndata: ${JSON.stringify(ev)}\n\n`; for (const res of rawSubs) res.write(line); };

  // Only the loopback origin may talk to this server. A browser on a hostile page could otherwise reach it through
  // DNS rebinding (a name that resolves to 127.0.0.1); the Host header gives that away.
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]);

  // Only these top-level folders of the repository are served (what a demo page needs), plus the root-level
  // documents the pages link to. Never .git, .env, .temp, node_modules or any other dotfile.
  const SERVED_DIRS = new Set(['examples', 'component', 'packages', 'resolver', 'registry', 'schema']);
  const ROOT_DOCS = /^[A-Z][A-Z-]*\.md$/;

  const server = http.createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    if (!allowedHosts.has(req.headers.host ?? '')) { res.writeHead(403, { 'content-type': 'text/plain' }); return res.end('forbidden'); }
    try {
      let p;
      try { p = decodeURIComponent(new URL(req.url, `http://127.0.0.1:${port}`).pathname); } catch { res.writeHead(400); return res.end('bad request'); }
      if (p === '/stream') return producer.sse(req, res);
      if (p === '/stream/snapshot') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return res.end(JSON.stringify(producer.snapshotFrame())); }
      if (p === '/source') {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
        res.write(': source events (debug channel, not Avatar Spec)\n\n');
        rawSubs.add(res); req.on('close', () => rawSubs.delete(res)); return;
      }
      const notFound = () => Object.assign(new Error('path'), { code: 'ENOENT' });
      const segments = p.split('/').filter(Boolean);
      if (segments.length === 0 || p.includes('\0')) throw notFound();
      if (segments.some((s) => s.startsWith('.') || s === 'node_modules')) throw notFound();
      if (!(SERVED_DIRS.has(segments[0]) || (segments.length === 1 && ROOT_DOCS.test(segments[0])))) throw notFound();
      let file = path.resolve(root, ...segments);
      if (!file.startsWith(root + path.sep)) throw notFound();
      let s = await stat(file);
      if (s.isDirectory()) { file = path.join(file, 'index.html'); s = await stat(file); }
      if (!s.isFile()) throw notFound();
      const real = await realpath(file);
      if (!real.startsWith(root + path.sep)) throw notFound(); // a symlink pointing outside the root
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'content-length': s.size, 'cache-control': 'no-cache' });
      createReadStream(real).pipe(res);
    } catch (err) {
      res.writeHead(err.code === 'ENOENT' || err.code === 'ENOTDIR' ? 404 : 500); res.end(err.code === 'ENOENT' || err.code === 'ENOTDIR' ? 'not found' : 'error');
    }
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      // `?stream=/stream` tells the page to follow the producer over SSE; without it the page replays the fixture itself.
      console.log(`serving ${root}\nopen http://127.0.0.1:${port}${open}?stream=/stream  (Avatar Spec stream: /stream, snapshot: /stream/snapshot)`);
      resolve({ server, broadcastSource, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

/** A short display-safe view of a source event for the page (never the full payload). */
export function summarise(ev) {
  if (!ev || typeof ev !== 'object') return { type: String(ev) };
  const out = { type: ev.type ?? ev.object ?? ev.name ?? ev.kind ?? '(no type)' };
  if (ev.subtype) out.subtype = ev.subtype;
  if (ev.name && ev.type) out.name = ev.name;
  if (ev.event?.type) out.event = ev.event.type;
  if (ev.event?.delta?.type) out.delta = ev.event.delta.type;
  if (ev.event?.content_block?.type) out.block = ev.event.content_block.type;
  if (ev.event?.delta?.stop_reason) out.stop_reason = ev.event.delta.stop_reason;
  if (ev.delta?.stop_reason) out.stop_reason = ev.delta.stop_reason;
  if (ev.content_block?.type) out.block = ev.content_block.type;
  if (ev.delta?.type) out.delta = ev.delta.type;
  if (ev.status) out.status = ev.status;
  if (ev.state) out.state = ev.state;
  if (Array.isArray(ev.choices) && ev.choices[0]) {
    const c = ev.choices[0];
    if (c.finish_reason) out.finish_reason = c.finish_reason;
    if (c.delta?.content) out.delta = 'content';
    if (c.delta?.tool_calls) out.delta = 'tool_calls';
  }
  if (ev.error) out.error = ev.error.code ?? 'yes';
  if (ev.finishReason) out.finishReason = ev.finishReason;
  if (ev.toolName) out.toolName = ev.toolName;
  if (ev.item?.type) out.item = ev.item.type;
  if (ev.tool_name) out.tool_name = ev.tool_name;
  if (ev.__host) { out.__host = ev.__host; for (const k of ['tool', 'allowed', 'interruptions', 'approved', 'kind', 'name']) if (ev[k] !== undefined) out[k] = ev[k]; }
  return out;
}

export function hostCall(adapter, ev) {
  const fn = {
    permissionRequest: () => adapter.onPermissionRequest?.(ev.tool),
    permissionResolved: () => adapter.onPermissionResolved?.(ev.allowed !== false),
    question: () => adapter.onQuestion?.(ev.kind),
    completed: () => adapter.onCompleted?.(Array.from({ length: Number(ev.interruptions ?? 0) }, (_, i) => i)),
    resumed: () => adapter.onResumed?.(ev.approved !== false),
    error: () => adapter.onError?.({ name: ev.name ?? 'Error' }),
    approvalResolved: () => adapter.onApprovalResolved?.(),
  }[ev.__host];
  if (fn) fn(); else console.warn(`unknown __host call ${ev.__host}`);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Wire one adapter to one agent on the producer. */
export function bind(producer, agentId, createAdapter, opts) {
  return createAdapter((claim) => {
    if (claim.event) producer.fire(agentId, claim.event, claim.target);
    else if (claim.mood) producer.setMood(agentId, claim);
    else producer.claim(agentId, claim);
  }, opts);
}

/**
 * Replay a fixture (one JSON value per line) through an adapter bound to the producer, forever unless
 * `loop: false`. Lines `{"__wait": ms}` pause; `{"__host": "...", ...}` call the adapter's host-side methods.
 */
export async function replayFixture({ text, producer, agentId, createAdapter, broadcastSource, intervalMs = 350, loop = true, signal }) {
  const lines = text.split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  do {
    const adapter = bind(producer, agentId, createAdapter);
    for (const ev of lines) {
      if (signal?.aborted) return;
      if ('__wait' in ev) { await sleep(Number(ev.__wait)); continue; }
      if ('__host' in ev) { hostCall(adapter, ev); broadcastSource?.(summarise(ev)); await sleep(intervalMs); continue; }
      broadcastSource?.(summarise(ev));
      adapter.feed(ev);
      await sleep(intervalMs);
    }
    if (loop) { await sleep(3000); producer.claim(agentId, { state: 'idle' }); await sleep(2000); }
  } while (loop && !signal?.aborted);
}

/** Parse flags like --port 8471 --live into an object. */
export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const k = a.slice(2);
    out[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
  }
  return out;
}
