// Copies the 3D demo's two code libraries from node_modules to demo/3d/vendor/ under a site or repository root.
//
//   node tools/3d/copy-vendor.mjs            # into the repository's own demo/3d/vendor/, for local serving
//   node tools/3d/copy-vendor.mjs <root>     # into <root>/demo/3d/vendor/
//
// site/build.mjs calls copyVendor() with the site's folder and the path it serves demo/ at.
//
// three and @pixiv/three-vrm are exact devDependencies with lockfile integrity. Each source file must match the
// sha256 of the same file in the published npm tarball. A page under `script-src 'self'` cannot use an import map
// (it is an inline script), so the bare `three` specifier is rewritten to a relative path; that is the only change,
// and the result must match its own pinned sha256. Any mismatch stops the build. Versions, licences and both
// hashes are listed in demo/3d/vendor/THIRD-PARTY.md.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const VERSIONS = { three: '0.188.0', '@pixiv/three-vrm': '3.7.0' };

const toModule = (s) => s.replace(/from ?(["'])three\1/g, (m, q) => `from${m.includes(' ') ? ' ' : ''}${q}./three.module.js${q}`);
const toLocal = (s) => toModule(s).replace(/from '\.\.\/utils\/([A-Za-z]+\.js)'/g, "from './$1'");

// [package, path in the package, vendored name, tarball sha256, rewrite, vendored sha256]
export const FILES = [
  ['three', 'build/three.module.js', 'three.module.js',
    '39285d39d35cc2200d6f702a4ecdd72289ee905fdc47efee823b3b254221e25d', null, null],
  ['three', 'build/three.core.js', 'three.core.js',
    'd1b39908842386771ba74ea324af1e0e9778f9c3667a95fb2e4bef07038519a7', null, null],
  ['three', 'examples/jsm/loaders/GLTFLoader.js', 'GLTFLoader.js',
    '717f702725ebd3b22b5af22f89695b6389b4e0d9c8b5c30ac2a1031f1ed4a671', toLocal,
    '714c4ed18bc435e543ac9108a5c7fdfaed59a3a90fb9875cf6b19ffb238d0994'],
  ['three', 'examples/jsm/utils/BufferGeometryUtils.js', 'BufferGeometryUtils.js',
    'fd5a27dce7880979e264b79395d35f123a86835a9ef5b90dc5b4db697abc40c6', toLocal,
    '76a47368f73f45424cc39cd35ac3adf33c024f4339fc4902426bd71bd1fe5836'],
  ['three', 'examples/jsm/utils/SkeletonUtils.js', 'SkeletonUtils.js',
    'b1632a703206c3d830de9fcbe515696770d04b71a15ee6b50afa6d2c3298c86f', toLocal,
    'eedd768765d6553f8082953ab3882e2c86dacc2eb7d180a312d1d52e86bb35c5'],
  ['@pixiv/three-vrm', 'lib/three-vrm.module.min.js', 'three-vrm.module.min.js',
    '146522706013c26809f863371b23e670b7d5976cc4a1ac8941f6ce40e5001433', toModule,
    '86ec7c91e76cb54dd0dcdf8e36717ff418c40256006c21cbd53b2a0e5d2a3fcd'],
  ['three', 'LICENSE', 'LICENSE-three.txt',
    '8b378ebe60e2fe500158cb0ac71cb5e8b7d92953c2abcc63a0eb90499653b5bc', null, null],
  ['@pixiv/three-vrm', 'LICENSE', 'LICENSE-three-vrm.txt',
    '279ec82987aec7e72ecb9850bb704a87e352d577bc7581454c30f3551a88ea92', null, null],
];

// Changing the list above means changing this number too, so an empty or shortened list cannot pass.
const COUNT = 8;
const NOTICE = 'THIRD-PARTY.md';

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

export function copyVendor(root = ROOT, demo = 'demo') {
  const out = join(root, demo, '3d', 'vendor');
  mkdirSync(out, { recursive: true });
  for (const [name, version] of Object.entries(VERSIONS)) {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'node_modules', name, 'package.json'), 'utf8'));
    if (pkg.version !== version) throw new Error(`copy-vendor: ${name} is ${pkg.version}, pinned ${version}; run npm ci --ignore-scripts`);
  }
  for (const [name, path, as, upstream, rewrite, vendored] of FILES) {
    const src = readFileSync(join(ROOT, 'node_modules', name, path));
    if (sha256(src) !== upstream) throw new Error(`copy-vendor: ${name}/${path} does not match the tarball sha256`);
    let bytes = src;
    if (rewrite) {
      bytes = Buffer.from(rewrite(src.toString('utf8')), 'utf8');
      if (sha256(bytes) !== vendored) throw new Error(`copy-vendor: ${as} after the import rewrite does not match its pinned sha256`);
    }
    rmSync(join(out, as), { force: true }); // a link left at this name is replaced, not followed
    writeFileSync(join(out, as), bytes, { flag: 'wx' });
  }
  verifyVendor(root, demo);
  return out;
}

// Re-reads the 3d/vendor/ folder copyVendor() wrote and throws if a file is missing, its sha256 is not the pinned
// one, or anything else is in the folder. copyVendor() ends with it, so site/build.mjs fails hard on any of these.
export function verifyVendor(root = ROOT, demo = 'demo') {
  const out = join(root, demo, '3d', 'vendor');
  if (FILES.length !== COUNT) throw new Error(`copy-vendor: ${FILES.length} files listed, expected ${COUNT}`);
  const known = new Set([NOTICE, ...FILES.map((f) => f[2])]);
  const extra = readdirSync(out).filter((f) => !known.has(f) && f !== '.DS_Store');
  if (extra.length) throw new Error(`copy-vendor: unexpected in ${out}: ${extra.join(', ')}`);
  for (const [, , as, upstream, , vendored] of FILES) {
    const p = join(out, as);
    if (!existsSync(p)) throw new Error(`copy-vendor: ${as} is missing from ${out}`);
    if (sha256(readFileSync(p)) !== (vendored || upstream)) throw new Error(`copy-vendor: ${as} in ${out} does not match its pinned sha256`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = copyVendor(process.argv[2] ? resolve(process.argv[2]) : ROOT);
  console.log(`copy-vendor: ${FILES.length} files into ${out}`);
}
