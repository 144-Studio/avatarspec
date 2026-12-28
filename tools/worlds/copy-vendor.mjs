// Copies the worlds' code libraries from node_modules to demo/worlds/vendor/ under a site or repository root.
//
//   node tools/worlds/copy-vendor.mjs            # into the repository's own demo/worlds/vendor/
//   node tools/worlds/copy-vendor.mjs <root>     # into <root>/demo/worlds/vendor/
//   node tools/worlds/copy-vendor.mjs --print    # the sha256 pairs, for changing a pin by hand
//
// The same rules as tools/3d/copy-vendor.mjs: exact versions, each source file pinned by the sha256 of the file in
// the published tarball, and import specifiers rewritten to relative paths (a page under `script-src 'self'` cannot
// use an import map) with the result pinned too. The worlds use three's WebGPU build, which falls back to WebGL 2.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const VERSIONS = { three: '0.188.0', '@pixiv/three-vrm': '3.7.0' };
const rewrite = (s) => s
  .replace(/from ?(["'])three\/tsl\1/g, "from './three.tsl.js'")
  .replace(/from ?(["'])three(?:\/webgpu)?\1/g, "from './three.webgpu.js'")
  .replace(/from '\.\.\/utils\/([A-Za-z]+\.js)'/g, "from './$1'");

// [package, path in the package, vendored name, tarball sha256, sha256 after the rewrite, or null when the file is copied as it is]
const FILES = JSON.parse(readFileSync(join(ROOT, 'tools', 'worlds', 'vendor.json'), 'utf8'));
const COUNT = 14; // changing the list means changing this too, so a shortened list cannot pass
const NOTICE = 'THIRD-PARTY.md';

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

export function copyVendor(root = ROOT, demo = 'demo', { print = false } = {}) {
  const out = join(root, demo, 'worlds', 'vendor');
  for (const [name, version] of Object.entries(VERSIONS)) {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'node_modules', name, 'package.json'), 'utf8'));
    if (pkg.version !== version) throw new Error(`worlds/copy-vendor: ${name} is ${pkg.version}, pinned ${version}; run npm ci --ignore-scripts`);
  }
  if (FILES.length !== COUNT) throw new Error(`worlds/copy-vendor: ${FILES.length} files listed, expected ${COUNT}`);
  mkdirSync(out, { recursive: true });
  const pins = [];
  for (const [pkg, path, as, upstream, vendored] of FILES) {
    const src = readFileSync(join(ROOT, 'node_modules', pkg, path));
    const changed = rewrite(src.toString('utf8'));
    const same = changed === src.toString('utf8');
    const bytes = same ? src : Buffer.from(changed, 'utf8');
    pins.push([pkg, path, as, sha256(src), same ? null : sha256(bytes)]);
    if (print) continue;
    if (sha256(src) !== upstream) throw new Error(`worlds/copy-vendor: ${path} does not match the tarball sha256`);
    if (sha256(bytes) !== (vendored || upstream)) throw new Error(`worlds/copy-vendor: ${path} after the import rewrite does not match its pinned sha256`);
    rmSync(join(out, as), { force: true });
    writeFileSync(join(out, as), bytes, { flag: 'wx' });
  }
  if (print) return pins;
  const known = new Set([NOTICE, ...FILES.map(([, , as]) => as)]);
  const extra = readdirSync(out).filter((f) => !known.has(f) && f !== '.DS_Store');
  if (extra.length) throw new Error(`worlds/copy-vendor: unexpected in ${out}: ${extra.join(', ')}`);
  for (const [, , as] of FILES) if (!existsSync(join(out, as))) throw new Error(`worlds/copy-vendor: ${as} is missing`);
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--print')) {
    console.log(`[\n${copyVendor(ROOT, 'demo', { print: true }).map((p) => `  ${JSON.stringify(p)}`).join(',\n')}\n]`);
  } else console.log(`worlds/copy-vendor: ${FILES.length} files into ${copyVendor(process.argv[2] ? resolve(process.argv[2]) : ROOT)}`);
}
