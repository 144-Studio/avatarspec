// Tests for the 3D demo's model download. Run from the repository root:  node --test tools/3d/test/

import './roam.test.js'; // the folder runs through this file
import './understudy.test.js';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { fetchModel, MAX_BYTES, TIMEOUT_MS } from '../../../demo/3d/fetch-model.js';

const MODEL = Buffer.from('a made-up model file');
const hashOf = (bytes) => `sha256-${createHash('sha256').update(bytes).digest('base64')}`;
const HASH = hashOf(MODEL);

let server, origin, sent = 0, closed;
const realFetch = globalThis.fetch;
const calls = [];

before(async () => {
  server = createServer((req, res) => {
    closed = new Promise((ok) => { res.once('close', ok); });
    if (req.url === '/model') res.end(MODEL);
    else if (req.url === '/empty') res.end();
    else if (req.url === '/declared') { res.writeHead(200, { 'content-length': 5000 }); res.write('x'); } // says it is big, then waits
    else if (req.url === '/endless') { // no Content-Length, and no end
      sent = 0;
      const more = () => { while (!res.destroyed) { sent += 1000; if (!res.write(Buffer.alloc(1000))) { res.once('drain', more); return; } } };
      more();
    } else if (req.url === '/stalls') { res.writeHead(200); res.write('x'); } // starts, then stops
    else if (req.url === '/silent') { /* never answers */ }
    else res.writeHead(404).end();
  });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  origin = `http://127.0.0.1:${server.address().port}`;
  // Node has no page and so no "same origin": note the page's options, then send only what Node can honour.
  globalThis.fetch = (url, options) => { calls.push(options); return realFetch(url, { signal: options.signal, redirect: options.redirect }); };
});
after(() => { globalThis.fetch = realFetch; server.closeAllConnections(); server.close(); });

test('returns the bytes when the hash matches', async () => {
  const bytes = await fetchModel(`${origin}/model`, { integrity: HASH });
  assert.ok(bytes instanceof ArrayBuffer);
  assert.deepEqual(Buffer.from(bytes), MODEL);
});

test('stays on this site: no other origin, no redirect, no referrer', async () => {
  calls.length = 0;
  await fetchModel(`${origin}/model`, { integrity: HASH });
  const { signal, ...options } = calls[0];
  assert.ok(signal instanceof AbortSignal);
  assert.deepEqual(options, { credentials: 'same-origin', mode: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer' });
});

test('refuses a model that does not match its hash', async () => {
  await assert.rejects(fetchModel(`${origin}/model`, { integrity: hashOf('another file') }), /does not match its hash/);
  await assert.rejects(fetchModel(`${origin}/empty`, { integrity: HASH }), /does not match its hash/);
});

test('refuses an unusable hash before fetching', async () => {
  calls.length = 0;
  for (const integrity of ['', 'sha256-', HASH.slice(0, -1), HASH.replace('sha256', 'sha1'), `${HASH} ${HASH}`]) {
    await assert.rejects(fetchModel(`${origin}/model`, { integrity }), /no usable sha256 hash/, integrity);
  }
  assert.equal(calls.length, 0);
});

test('skips the check only when integrity is null', async () => {
  assert.equal((await fetchModel(`${origin}/model`, { integrity: null })).byteLength, MODEL.length);
});

test('takes a file of exactly the size limit and refuses one byte more', async () => {
  await fetchModel(`${origin}/model`, { integrity: HASH, maxBytes: MODEL.length });
  await assert.rejects(fetchModel(`${origin}/model`, { integrity: HASH, maxBytes: MODEL.length - 1 }), /larger than/);
});

test('refuses a declared size over the limit without waiting for the body', async () => {
  await assert.rejects(fetchModel(`${origin}/declared`, { integrity: HASH, maxBytes: 1000 }), /larger than/);
  await closed; // the download was dropped
});

test('stops a body that runs past the limit without declaring its size', { timeout: 10_000 }, async () => {
  await assert.rejects(fetchModel(`${origin}/endless`, { integrity: HASH, maxBytes: 10_000 }), /larger than 0.01 MB/);
  await closed;
  assert.ok(sent > 10_000);
});

test('gives up on a server that stalls, before or during the body', { timeout: 10_000 }, async () => {
  for (const path of ['/silent', '/stalls']) {
    await assert.rejects(fetchModel(origin + path, { integrity: HASH, timeoutMs: 200 }), /took more than 0.2 s/, path);
    await closed;
  }
});

test('reports a failed request', async () => {
  await assert.rejects(fetchModel(`${origin}/none`, { integrity: HASH }), /model fetch failed \(404\)/);
});

test('has limits by default', () => {
  assert.equal(MAX_BYTES, 5_000_000);
  assert.equal(TIMEOUT_MS, 60_000);
});
