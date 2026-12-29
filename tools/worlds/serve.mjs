// Serves the repository on 127.0.0.1 with the site's own security headers, so a page that works here works there.
//   node tools/worlds/serve.mjs [port]

import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { HEADERS } from '../../site/config.mjs';

const ROOT = resolve(fileURLToPath(import.meta.url), '..', '..', '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.ndjson': 'application/x-ndjson', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.webm': 'video/webm', '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.vrm': 'model/gltf-binary', '.vrma': 'model/gltf-binary', '.glb': 'model/gltf-binary' };
const PACKED = /\.(html|js|css|json|ndjson|svg)$/; // sent compressed, as the site's host does
const packed = new Map();
const port = Number(process.argv[2] || 8144);

createServer((req, res) => {
  let path;
  try { path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)); } catch { res.writeHead(400).end(); return; }
  let file = join(ROOT, /^[\\/](brand|type)[\\/]/.test(path) ? join('site', path) : path); // the site keeps its colours at /brand/ and its fonts at /type/
  if (path.endsWith('/') || path.endsWith(sep)) file = join(file, 'index.html');
  const hidden = path.split(/[\\/]/).some((part) => part.startsWith('.'));
  if (hidden || !file.startsWith(ROOT + sep)) { res.writeHead(404).end(); return; }
  try {
    const info = statSync(file);
    if (!info.isFile()) throw new Error('not a file');
    if (PACKED.test(file) && /gzip/.test(req.headers['accept-encoding'] || '')) {
      const key = `${file}:${info.mtimeMs}`;
      if (!packed.has(key)) packed.set(key, gzipSync(readFileSync(file)));
      const body = packed.get(key);
      res.writeHead(200, { ...HEADERS, 'Content-Type': TYPES[extname(file)], 'Content-Encoding': 'gzip', 'Content-Length': body.length, 'Cache-Control': 'no-store' }).end(body);
      return;
    }
    res.writeHead(200, { ...HEADERS, 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Content-Length': info.size, 'Cache-Control': 'no-store' });
    createReadStream(file).pipe(res);
  } catch { res.writeHead(404, HEADERS).end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/demo/worlds/`));
