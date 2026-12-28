// node --test examples/stream-adapters/test/serve.test.mjs
// The demo server: loopback Host only (DNS-rebinding guard), path containment, snapshot and SSE routes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { AvatarProducer } from '../../../adapters/producer.mjs';
import { startServer } from '../lib/serve.mjs';

test('server: Host check, path containment, snapshot, SSE snapshot-first', async () => {
  const producer = new AvatarProducer();
  producer.addAgent('scout', { name: 'Scout' });
  const { port: PORT, close } = await startServer({ producer, port: 0 });
  const base = `http://127.0.0.1:${PORT}`;
  try {
    // A request that arrived through a rebound name is refused by its Host header.
    // (fetch drops a custom Host header, so this one goes through node:http.)
    const badStatus = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: PORT, path: '/stream/snapshot', headers: { host: `evil.example:${PORT}` } }, (r) => { r.resume(); resolve(r.statusCode); });
      req.on('error', reject); req.end();
    });
    assert.equal(badStatus, 403);
    const good = await fetch(`${base}/stream/snapshot`);
    assert.equal(good.status, 200);
    assert.equal(good.headers.get('x-content-type-options'), 'nosniff');
    const snap = await good.json();
    assert.equal(snap.type, 'org.avatarspec.snapshot');
    assert.equal(snap.data.agents[0].agent, 'scout');

    // Paths cannot climb out of the served root.
    const climb = await fetch(`${base}/examples/stream-adapters/..%2F..%2F..%2F..%2Fetc%2Fpasswd`);
    assert.equal(climb.status, 404);
    const readme = await fetch(`${base}/examples/stream-adapters/README.md`);
    assert.equal(readme.status, 200);
    // Only the allow-listed folders and root documents are served: never .git, dotfiles, node_modules, site/, tools/.
    for (const p of ['/.git/config', '/.git', '/.env', '/.temp/x', '/node_modules/ajv/package.json', '/site/build.mjs', '/tools/validate.mjs', '/package.json', '/examples/.hidden', '/']) {
      assert.equal((await fetch(`${base}${p}`)).status, 404, `${p} must be 404`);
    }
    assert.equal((await fetch(`${base}/STREAM.md`)).status, 200);
    const page = await fetch(`${base}/examples/stream-adapters/claude-agent-sdk/`);
    assert.equal(page.status, 200, 'a demo folder serves its index.html');
    assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal((await fetch(`${base}/component/as-avatar.js`)).status, 200);
    assert.equal((await fetch(`${base}/adapters/index.mjs`)).status, 200, 'the page imports /adapters/index.mjs');
    // Malformed percent-encoding is a 400, not a crash.
    assert.equal((await fetch(`${base}/examples/%E0%A4%A`)).status, 400);
    assert.equal((await fetch(`${base}/stream/snapshot`)).status, 200, 'the server is still up');

    // The SSE route sends the snapshot first.
    const ac = new AbortController();
    const sse = await fetch(`${base}/stream`, { signal: ac.signal });
    assert.equal(sse.headers.get('content-type'), 'text/event-stream; charset=utf-8');
    const reader = sse.body.getReader();
    let text = '';
    while (!text.includes('event: org.avatarspec.snapshot')) text += new TextDecoder().decode((await reader.read()).value);
    assert.match(text, /^retry: 2000\n\nevent: org\.avatarspec\.snapshot\nid: \d+\ndata: \{/);
    ac.abort();
  } finally {
    producer.close();
    await close();
  }
});

test('server: a port already in use is an error, not a wait', async () => {
  const producer = new AvatarProducer();
  const { port, close } = await startServer({ producer, port: 0 });
  try { await assert.rejects(startServer({ producer, port }), { code: 'EADDRINUSE' }); } finally { producer.close(); await close(); }
});
