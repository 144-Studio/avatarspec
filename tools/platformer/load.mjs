// Reads one of the example's character packages from disk, with the same checks the page makes in a browser
// (demo/platformer/package.js): hashes, the size of the sheet, and the atlas against demo/sprite/atlas.js.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkTexturePacker, pngSize } from '../../demo/sprite/atlas.js';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CHARACTERS = join(ROOT, 'demo', 'platformer', 'characters');

/** { manifest, body, atlas: { frames, anims }, names } for the package in demo/platformer/characters/<dir>. */
export function loadPackage(dir) {
  const at = (path) => join(CHARACTERS, dir, path);
  const manifest = JSON.parse(readFileSync(at('avatar.json'), 'utf8'));
  const verified = (path) => {
    const bytes = readFileSync(at(path));
    const sri = `sha256-${createHash('sha256').update(bytes).digest('base64')}`;
    if (manifest.integrity[path] !== sri) throw new Error(`${dir}/${path}: hash does not match the manifest`);
    return bytes;
  };
  const body = manifest.body;
  const data = JSON.parse(verified(body.atlas.data).toString('utf8'));
  const size = pngSize(verified(body.atlas.image));
  const atlas = checkTexturePacker(data, { width: size.w, height: size.h }, body.atlas.image);
  return { manifest, body, atlas, names: data.frames.map((f) => f.filename) };
}
