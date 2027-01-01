// Loads one character package for the game: avatar.json, then its atlas and sheet, each checked against the hash the
// manifest gives for it (SPEC.md §7.4) and against the rules every sprite demo here shares (../sprite/atlas.js).
// Same-origin files only, nothing from the package is run, and a package that fails any check is refused whole.

import { LIMITS, checkTexturePacker, pngSize } from '../sprite/atlas.js';

const TIMEOUT = 10_000; // ms
const RELATIVE = /^(?!\/)(?!(?:.*\/)?\.\.?(?:\/|$))[^\s:\\%]+$/; // schema/0.1 relativePath

function inside(path, manifest) {
  if (typeof path !== 'string' || !RELATIVE.test(path)) throw new Error('unsafe path in the manifest');
  const url = new URL(path, manifest);
  const root = new URL('./', manifest);
  if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) throw new Error('a path leaves the package');
  return url;
}

// A same-origin fetch with a timeout, stopped as soon as it passes `max` bytes.
async function fetchBytes(url, max) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT);
  try {
    const res = await fetch(url, { credentials: 'same-origin', mode: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer', signal: abort.signal });
    if (!res.ok || !res.body) throw new Error(`${url.pathname}: HTTP ${res.status}`);
    const reader = res.body.getReader();
    const out = new Uint8Array(max);
    let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (n + value.byteLength > max) { abort.abort(); throw new Error(`${url.pathname}: larger than ${max} bytes`); }
      out.set(value, n);
      n += value.byteLength;
    }
    return out.slice(0, n);
  } finally {
    clearTimeout(timer);
  }
}

async function verified(manifest, path, max, from) {
  const sri = manifest.integrity && Object.hasOwn(manifest.integrity, path) ? manifest.integrity[path] : null;
  const m = typeof sri === 'string' ? /^sha(256|384|512)-([A-Za-z0-9+/]+={0,2})$/.exec(sri) : null;
  if (!m) throw new Error(`${path}: no hash in the manifest`);
  const bytes = await fetchBytes(inside(path, from), max);
  const digest = new Uint8Array(await crypto.subtle.digest(`SHA-${m[1]}`, bytes));
  let text = '';
  for (const b of digest) text += String.fromCharCode(b);
  if (btoa(text).replace(/=+$/, '') !== m[2].replace(/=+$/, '')) throw new Error(`${path}: the hash does not match`);
  return bytes;
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * @param {string} address of an avatar.json, relative to the page
 * @returns {Promise<{ manifest: object, body: object, atlas: { frames: object[], anims: Map<string, number[]> },
 *   names: string[], bitmap: ImageBitmap }>} `names` is each frame's name in the atlas, by index
 */
export async function loadPackage(address) {
  const from = new URL(address, location.href);
  const manifest = JSON.parse(new TextDecoder().decode(await fetchBytes(from, LIMITS.json)));
  if (!isObj(manifest) || !Array.isArray(manifest.levels) || !manifest.levels.includes('L2')) throw new Error('not an L2 package');
  const body = manifest.body;
  if (!isObj(body) || !isObj(body.atlas) || body.atlas.format !== 'texturepacker' || !isObj(body.clips)) throw new Error('no TexturePacker body');
  if (![1, 2, 4, 8].includes(body.directions) || Object.keys(body.clips).length > LIMITS.clips) throw new Error('bad body block');
  if (!Object.hasOwn(body.clips, 'locomotion.idle') || !Object.hasOwn(body.clips, 'locomotion.walk')) throw new Error('no locomotion clips');

  const data = JSON.parse(new TextDecoder().decode(await verified(manifest, body.atlas.data, LIMITS.json, from)));
  const image = await verified(manifest, body.atlas.image, LIMITS.image, from);
  const size = pngSize(image);
  if (!size || size.w < 1 || size.h < 1 || size.w > LIMITS.side || size.h > LIMITS.side) throw new Error('the sheet is not a PNG of at most 2048 × 2048');
  const bitmap = await createImageBitmap(new Blob([image], { type: 'image/png' }));
  if (bitmap.width !== size.w || bitmap.height !== size.h) throw new Error('the sheet changed size on decode');
  const atlas = checkTexturePacker(data, bitmap, body.atlas.image);
  return { manifest, body, atlas, names: data.frames.map((f) => f.filename), bitmap };
}
