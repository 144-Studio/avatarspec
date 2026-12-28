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

/** Starts the server on `port`, or on a free one for port 0. The answer's `port` is the one in use. */
export async function startServer({ producer, port = 8471, root: rootIn = REPO_ROOT, open = '/' }) {
  const root = await realpath(rootIn); // compare served files against the real root, so symlinks cannot escape it
  const rawSubs = new Set();
  const broadcastSource = (ev) => { const line = `event: source\ndata: ${JSON.stringify(ev)}\n\n`; for (const res of rawSubs) res.write(line); };

  // Only the loopback origin may talk to this server. A browser on a hostile page could otherwise reach it through
  // DNS rebinding (a name that resolves to 127.0.0.1); the Host header gives that away. Filled once the port is
  // known; until then every request is refused.
  const allowedHosts = new Set();

  // POST /claims: the claim-ingest binding a hook or any other local process uses to feed the producer. Body: a JSON
  // array of claims, each `{ agent, state | mood | event, attention?, cause?, detail?, reason?, target?, ttl?, source }`
  // (the SPEC.md §4 record without seq). Validated against the vocabulary; the producer applies precedence, TTL,
  // hygiene and coalescing. Answers 202 with nothing to say. Loopback and the Host check apply like every route.
  const STATES = new Set(['idle', 'listening', 'thinking', 'working', 'speaking', 'needs-you', 'error', 'offline']);
  const MOODS = new Set(['glad', 'curious', 'sheepish']);
  const EVENTS = new Set(['celebrate', 'greet']);
  const ATTENTION = new Set(['input', 'approval', 'auth', 'select', 'alert']);
  const CAUSE = new Set(['failed', 'refused', 'timed-out', 'cancelled', 'stuck', 'paused', 'unavailable', 'limit', 'disconnected']);
  const SOURCES = new Set(['runtime', 'agent', 'operator']);
  const MAX_BODY = 64 * 1024;
  const text = (res, code, body) => { res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' }); res.end(body); };
  function acceptClaims(req, res) {
    // A page in a browser on this machine could otherwise POST here with a no-cors, text-bodied request (no
    // preflight, and the browser sets a loopback Host). Browsers always send Origin on a POST and cannot send a JSON
    // content-type without a preflight this server never approves; a local process sends neither Origin nor a
    // preflight. So: an Origin header is refused, and the content-type must be JSON exactly.
    if (req.headers.origin !== undefined) return text(res, 403, 'claims are accepted from local processes, not from pages');
    if (!/^application\/json(\s*;.*)?$/i.test(req.headers['content-type'] ?? '')) return text(res, 415, 'content-type must be application/json');
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => { body += chunk; if (body.length > MAX_BODY) { text(res, 413, 'too large'); req.destroy(); } });
    req.on('end', () => {
      if (res.writableEnded) return;
      let claims;
      try { claims = JSON.parse(body); } catch { return text(res, 400, 'bad json'); }
      if (!Array.isArray(claims) || claims.length === 0 || claims.length > 100) return text(res, 400, 'expected a non-empty array of at most 100 claims');
      for (const c of claims) {
        if (!c || typeof c !== 'object' || typeof c.agent !== 'string' || !/^[A-Za-z0-9._:-]{1,64}$/.test(c.agent)) return text(res, 400, 'bad agent');
        if (!SOURCES.has(c.source)) return text(res, 400, 'bad source');
        if (c.ttl !== undefined && !(typeof c.ttl === 'number' && Number.isFinite(c.ttl) && c.ttl >= 0)) return text(res, 400, 'bad ttl');
        const kinds = ['state', 'mood', 'event'].filter((k) => c[k] !== undefined);
        if (kinds.length !== 1) return text(res, 400, 'exactly one of state, mood, event');
        if (c.state !== undefined && !STATES.has(c.state)) return text(res, 400, 'bad state');
        if (c.mood !== undefined && (!MOODS.has(c.mood) || typeof c.reason !== 'string' || !c.reason.trim())) return text(res, 400, 'bad mood or missing reason');
        if (c.event !== undefined && !EVENTS.has(c.event)) return text(res, 400, 'bad event');
        if (c.attention !== undefined && (c.state !== 'needs-you' || !ATTENTION.has(c.attention))) return text(res, 400, 'bad attention');
        if (c.cause !== undefined && (!(c.state === 'error' || c.state === 'offline') || !CAUSE.has(c.cause))) return text(res, 400, 'bad cause');
        if (c.detail !== undefined && typeof c.detail !== 'string') return text(res, 400, 'bad detail');
        if (c.target !== undefined && typeof c.target !== 'string') return text(res, 400, 'bad target');
      }
      for (const c of claims) {
        if (c.state) producer.claim(c.agent, { state: c.state, attention: c.attention, cause: c.cause, detail: c.detail, ttl: c.ttl, source: c.source });
        else if (c.mood) producer.setMood(c.agent, { mood: c.mood, reason: c.reason, ttl: c.ttl });
        else producer.fire(c.agent, c.event, c.target);
        broadcastSource({ type: 'claim', agent: c.agent, ...(c.state ? { state: c.state } : {}), ...(c.mood ? { mood: c.mood } : {}), ...(c.event ? { event: c.event } : {}), ...(c.attention ? { attention: c.attention } : {}), ...(c.detail ? { detail: String(c.detail).slice(0, 50) } : {}) });
      }
      res.writeHead(202); res.end();
    });
  }

  // Only these top-level folders of the repository are served (what a demo page needs), plus the root-level
  // documents the pages link to. Never .git, .env, .temp, node_modules or any other dotfile.
  const SERVED_DIRS = new Set(['examples', 'component', 'packages', 'resolver', 'registry', 'schema', 'adapters']);
  const ROOT_DOCS = /^[A-Z][A-Z-]*\.md$/;

  const server = http.createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    if (!allowedHosts.has(req.headers.host ?? '')) { res.writeHead(403, { 'content-type': 'text/plain' }); return res.end('forbidden'); }
    try {
      let p;
      try { p = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); } catch { res.writeHead(400); return res.end('bad request'); }
      if (p === '/claims' && req.method === 'POST') return acceptClaims(req, res);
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

  return new Promise((resolve, reject) => {
    server.once('error', reject); // the port is taken
    server.listen(port, '127.0.0.1', () => {
      const used = server.address().port;
      for (const host of ['127.0.0.1', 'localhost', '[::1]']) allowedHosts.add(`${host}:${used}`);
      // `?stream=/stream` tells the page to follow the producer over SSE; without it the page replays the fixture itself.
      console.log(`serving ${root}\nopen http://127.0.0.1:${used}${open}?stream=/stream  (Avatar Spec stream: /stream, snapshot: /stream/snapshot)`);
      resolve({ server, port: used, broadcastSource, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

/** A short display-safe view of a source event for the page (never the full payload). */
export function summarise(ev) {
  if (!ev || typeof ev !== 'object') return { type: String(ev) };
  const out = { type: ev.type ?? ev.object ?? ev.hook_event_name ?? ev.name ?? ev.kind ?? '(no type)' };
  if (ev.subtype) out.subtype = ev.subtype;
  if (ev.notification_type) out.notification_type = ev.notification_type;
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
export async function replayFixture({ text, producer, agentId, createAdapter, broadcastSource, intervalMs = 350, loop = true }) {
  const lines = text.split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  do {
    const adapter = bind(producer, agentId, createAdapter);
    for (const ev of lines) {
      if ('__wait' in ev) { await sleep(Number(ev.__wait)); continue; }
      if ('__host' in ev) { hostCall(adapter, ev); broadcastSource?.(summarise(ev)); await sleep(intervalMs); continue; }
      broadcastSource?.(summarise(ev));
      adapter.feed(ev);
      await sleep(intervalMs);
    }
    if (loop) { await sleep(3000); producer.claim(agentId, { state: 'idle' }); await sleep(2000); }
  } while (loop);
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
