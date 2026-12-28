// The door: HTTP and WebSocket in front of Session. It lets in only our own page, and tells visitors apart without
// keeping their address. Log lines hold times, reasons and costs, never words, sound or addresses.

import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
import { isIP, isIPv6 } from 'node:net';
import { WebSocketServer } from 'ws';
import { Session } from './session.mjs';

/** The address Vercel itself puts on a request. Nothing else is asked: any other header can be made up. */
export const vercelAddress = (req) => req.headers['x-vercel-forwarded-for'];

/** The part of an address one visitor holds: all of IPv4, the first 64 bits of IPv6. Null unless it is exactly one address. */
export function network(ip) {
  ip = String(ip).replace(/^::ffff:(?=\d+\.)/i, '').replace(/%.*$/, '');
  if (!isIP(ip)) return null;
  if (!isIPv6(ip)) return ip;
  const [head, tail] = ip.split('::'), a = head ? head.split(':') : [], b = tail ? tail.split(':') : [];
  const all = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return all.slice(0, 4).map((x) => parseInt(x, 16).toString(16)).join(':');
}

/** A visitor's name for one day. Without `secret` it can't be turned back, and tomorrow it is another. */
export const visitorId = (ip, secret, day = new Date().toISOString().slice(0, 10)) => createHmac('sha256', secret).update(`${day} ${network(ip)}`).digest('base64url');

/**
 * The same ledger, but a "no" that will stay one is remembered here, so that asking again doesn't wake the store: a visitor
 * who has had the day's talks, for the rest of the day, and a service that is off, shut, resting or out of money, for a few minutes.
 * "Already" and "busy" are asked again: somebody is talking then, so the store is awake.
 */
export function remembering(ledger, limits, { refused = () => {}, now = Date.now, most = 10_000 } = {}) {
  const had = new Set();
  let day = null, all = null;
  return {
    closed: () => ledger.closed(), settle: (...a) => ledger.settle(...a), shut: (...a) => ledger.shut(...a),
    async reserve(o) {
      const t = now(), today = Math.floor(t / 86_400_000), who = `${o.mode} ${o.visitor}`;
      if (today !== day) { day = today; had.clear(); }
      const known = had.has(who) ? 'visitor' : all?.until > t ? all.reason : null;
      if (known) { refused(known); return { ok: false, reason: known }; }
      const got = await ledger.reserve(o);
      if (got.reason === 'visitor') { if (had.size >= most) had.delete(had.values().next().value); had.add(who); }
      if (['off', 'provider', 'resting', 'budget'].includes(got.reason)) all = { reason: got.reason, until: got.reason === 'budget' ? Math.min(t + limits.noMs, today * 86_400_000 + (Math.floor((t % 86_400_000) / 86_400_000 * limits.portions) + 1) * 86_400_000 / limits.portions) : t + limits.noMs }; // money comes free on the hour
      return got;
    },
  };
}

/**
 * @param {object} o
 * @param {string[]} o.origins the pages that may connect
 * @param {(req: import('node:http').IncomingMessage) => string} o.address the visitor's address. Behind Vercel this must be `vercelAddress`, so it has no default.
 */
export function liveServer({ limits, ledger, provider, origins, secret, address, log = () => {}, connections = 6, everyone = 100 }) {
  if (!secret || secret.length < 32) throw new Error('visitor names need a secret of at least 32 characters');
  if (typeof address !== 'function') throw new Error('say where the visitor\'s address comes from');
  const from = new Map();
  let all = 0, known = null; // the last answer to /status
  const refused = {}, tell = setInterval(() => { if (Object.keys(refused).length) { const counts = { ...refused }; log({ refused: counts }); Promise.resolve(ledger.refused?.(counts)).catch(() => {}); for (const k of Object.keys(refused)) delete refused[k]; } }, limits.refusedMs);
  tell.unref();
  const starts = remembering(ledger, limits, { refused: (reason) => { refused[reason] = (refused[reason] ?? 0) + 1; } });
  const server = createServer(async (req, res) => {
    const headers = { 'cache-control': 'no-store', 'content-type': 'application/json', 'x-content-type-options': 'nosniff', 'access-control-allow-origin': origins[0] ?? 'null' }; // always the same, so that a host keeps one copy and not one for each caller
    if (req.method !== 'GET' || req.url !== '/status') return res.writeHead(404, headers).end('{}');
    if (!(known?.until > Date.now())) {
      const look = known = { until: Infinity, closed: Promise.race([ledger.closed(), new Promise((ok) => { setTimeout(ok, limits.storeMs, 'unavailable').unref(); })]).catch(() => 'unavailable') };
      look.closed.then((c) => { look.until = Date.now() + limits.statusMs[c === 'unavailable' ? c : c ? 'closed' : 'open']; });
    }
    const { closed: asked } = known, closed = await asked, left = Math.max(0, Math.ceil((known.until - Date.now()) / 1000));
    headers['cache-control'] = `public, max-age=0, s-maxage=${left}`; // a copy never outlives the answer it was made from
    res.writeHead(200, headers).end(JSON.stringify({ open: !closed, resting: closed === 'resting', modes: limits.modes, provider: provider.name })); // so the page can offer the recording at once
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: limits.message, perMessageDeflate: false, clientTracking: true });
  const refuse = (socket, line) => { refused[line.slice(0, 3)] = (refused[line.slice(0, 3)] ?? 0) + 1; socket.on('error', () => {}); socket.end(`HTTP/1.1 ${line}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); };

  server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/talk') return refuse(socket, '404 Not Found');
    if (!origins.includes(req.headers.origin)) return refuse(socket, '403 Forbidden');
    const ip = address(req);
    if (typeof ip !== 'string' || !network(ip)) return refuse(socket, '403 Forbidden'); // no address, or not just one
    const visitor = visitorId(ip, secret), mine = from.get(visitor) ?? 0;
    if (mine >= connections || all >= everyone) return refuse(socket, '429 Too Many Requests');
    from.set(visitor, mine + 1);
    all++;
    socket.once('close', () => { all--; const n = from.get(visitor) - 1; if (n) from.set(visitor, n); else from.delete(visitor); });
    wss.handleUpgrade(req, socket, head, (ws) => {
      const began = Date.now(), ready = () => ws.readyState === ws.OPEN;
      const session = new Session({
        limits, ledger: starts, provider, visitor,
        send: (m) => { if (ready()) ws.send(JSON.stringify(m)); },
        sendSound: (b) => { if (ready()) ws.send(b); },
        waiting: () => ws.bufferedAmount,
        onEnd: (reason) => {
          log({ mode: session.mode ?? null, reason, seconds: Math.round((Date.now() - began) / 1000), asked: session.asked, answers: session.n, cost: Math.ceil(session.cost ?? 0) });
          ws.close(1000, reason);
          setTimeout(() => ws.terminate(), 2000).unref(); // one that won't say goodbye
        },
      });
      ws.on('message', (data, binary) => {
        try { if (binary) session.sound(data); else session.message(data.toString()).catch(() => session.end('provider')); } catch { session.end('provider'); }
      });
      ws.on('close', () => session.end('left'));
      ws.on('error', () => session.end('misuse'));
    });
  });
  server.stop = () => new Promise((ok) => { clearInterval(tell); for (const ws of wss.clients) ws.terminate(); server.close(ok); server.closeAllConnections(); });
  return server;
}
