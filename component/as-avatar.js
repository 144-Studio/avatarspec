// <as-avatar>: the reference web component for Avatar Spec 0.1 (SPEC.md §8.6).
// A plain ES module with no dependencies beyond the reference resolver. It renders L0 and L1 packages
// through <img> elements only, draws the attention badge and labels itself, and never runs package code.
// The pure helpers are exported so they can be tested without a browser (see test/).

import { resolve, glyphFor, STATES, MOODS } from '../resolver/resolver.mjs';

// The element's own version, not the specification's. This is the only place to change it: raise it with every
// change to this file or the resolver, then run `npm run build:component`.
export const VERSION = '0.1.3';
export const MAX_LOOPS = 8; // concurrent loops per document (SPEC.md §8.4)

const BUSY = new Set(['listening', 'thinking', 'working', 'speaking']);
const MODES = [...STATES, ...MOODS];
const own = (o, k) => o != null && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
// Placeholder for a mood that arrived already resolved without its private `reason` (a public stream omits it).
// It satisfies the resolver's reason rule and is never displayed.
const RESOLVED_REASON = '(resolved upstream)';

// ---------------------------------------------------------------------------------------------------------
// Registry data, embedded so the component works on its own. Source: registry/motion.json and
// registry/expressions.json at Avatar Spec 0.1.

export const STANDARD_HOST_MOVES = { thinking: ['tilt'], curious: ['tilt-6'], glad: ['bob'], greet: ['bob'] };

const EASE = {
  easeOut: 'cubic-bezier(0.2, 0.9, 0.3, 1)',
  easeIn: 'cubic-bezier(0.5, 0, 0.75, 0)',
  easeInOut: 'cubic-bezier(0.45, 0, 0.55, 1)',
  spring: 'cubic-bezier(0.34, 1.4, 0.64, 1)',
};
const tf = (...list) => list.map((transform) => ({ transform }));

// Whole-tile host moves as Web Animations keyframes on the component's own stage. `hold` keeps the end pose
// while the state lasts; a move without `hold` plays once and returns; `loop` repeats while the state lasts.
export const HOST_MOVES = {
  tilt: { frames: tf('rotate(0deg)', 'rotate(3deg)'), duration: 200, easing: EASE.easeOut, hold: true },
  'tilt-6': { frames: tf('rotate(0deg)', 'rotate(6deg)'), duration: 200, easing: EASE.easeOut, hold: true },
  lean: { frames: tf('none', 'translateY(-1.5%) scale(1.03)'), duration: 200, easing: EASE.easeOut, hold: true },
  bob: { frames: tf('translateY(0)', 'translateY(-4%)', 'translateY(0)'), duration: 500, easing: EASE.easeOut },
  nod: { frames: tf('rotate(0deg)', 'rotate(2deg)', 'rotate(0deg)'), duration: 500, easing: EASE.easeInOut, loop: true, minSize: 33 },
  pop: { frames: tf('scale(0.96)', 'scale(1)'), duration: 200, easing: EASE.spring, hold: true },
  slip: { frames: tf('none', 'translateX(4.5%) rotate(-4deg)'), duration: 200, easing: EASE.easeOut, hold: true },
  shrink: { frames: tf('scale(1)', 'scale(0.96)'), duration: 200, easing: EASE.easeOut, hold: true },
  hop: { frames: tf('translateY(0)', 'translateY(-10%)', 'translateY(0)', 'translateY(-10%)', 'translateY(0)'), duration: 600, easing: 'ease-in-out' },
  still: null,
};

export const EMOJI = {
  idle: '🙂', listening: '👂', thinking: '🤔', working: '⚙️', speaking: '💬',
  'needs-you': '❗', 'needs-you/input': '❓', 'needs-you/select': '❓', error: '⚠️', offline: '💤',
  glad: '😊', curious: '🧐', sheepish: '😅', celebrate: '🎉', greet: '👋',
};

// ---------------------------------------------------------------------------------------------------------
// Pure helpers

export class AvatarError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

/** FNV-1a, 32 bit. Used only to spread choices across a crowd, never for security. */
export function fnv1a(str) {
  let h = 0x811c9dc5;
  for (const ch of String(str)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** One candidate from a `files` value (a path or a list), stable for one avatar and state, varied across a crowd. */
export function pickCandidate(entry, seed, mode) {
  if (typeof entry === 'string') return entry;
  if (!Array.isArray(entry) || entry.length === 0) return null;
  return entry[fnv1a(`${seed}:${mode}`) % entry.length];
}

export function toHex(buffer) {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(data) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return toHex(await globalThis.crypto.subtle.digest('SHA-256', bytes));
}

/**
 * The seed a generator draws from (SPEC.md §7.3): sha256(prefix + input) as lowercase hex, or the input itself
 * when `derive` is `none`. Only the `none` normalisation is known to this version; any other is refused.
 */
export async function deriveSeed(spec, input) {
  if (!spec || typeof spec !== 'object') throw new AvatarError('seed', 'the package declares no seed');
  if (spec.normalize !== undefined && spec.normalize !== 'none') throw new AvatarError('seed', `unsupported seed normalisation ${JSON.stringify(spec.normalize)}`);
  const text = String(input ?? '');
  if (spec.derive === 'none') {
    if (spec.input === 'id') throw new AvatarError('seed', 'an id seed must be derived with sha256');
    return text;
  }
  if (spec.derive !== 'sha256') throw new AvatarError('seed', `unsupported seed derivation ${JSON.stringify(spec.derive)}`);
  return sha256Hex((typeof spec.prefix === 'string' ? spec.prefix : '') + text);
}

/** SPEC.md §7.1: relative, no scheme or colon, no backslash, no %, no leading slash, no . or .. segment. */
export function isSafePath(p) {
  if (typeof p !== 'string' || p.length === 0 || p.length > 512) return false;
  if (/[:\\%]/.test(p) || p.startsWith('/')) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(p)) return false;
  return p.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

const STRIP_RE = /[\u0000-\u001F\u007F-\u009F؜‎‏‪-‮⁦-⁩﻿]/g;

/** A display name as plain text: control and bidi characters removed, at most 100 code points. */
export function cleanName(s) {
  if (typeof s === 'object') return ''; // null, an object or an array is not a name
  return Array.from(String(s ?? '').replace(STRIP_RE, '')).slice(0, 100).join('').trim();
}

/** Substitute `{name}` exactly once, literally (a `$&` in a name stays as typed). */
export function substituteName(template, name) {
  return String(template).replace('{name}', () => name);
}

function pickLang(value, lang) {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return null;
  const tags = Object.keys(value).filter((k) => typeof value[k] === 'string');
  const want = String(lang || 'en').toLowerCase();
  const hit = tags.find((t) => t.toLowerCase() === want)
    ?? tags.find((t) => t.toLowerCase().split('-')[0] === want.split('-')[0])
    ?? tags.find((t) => t.toLowerCase().startsWith('en'))
    ?? tags[0];
  return hit ? value[hit] : null;
}

/** The accessible label for a resolved state: the package's template with `{name}` substituted once. */
export function labelFor(manifest, state, core, name, lang) {
  const labels = (manifest && manifest.label) || {};
  const ext = manifest && own(manifest.states, state) ? manifest.states[state]?.label : undefined;
  const template = pickLang(own(labels, state) ? labels[state] : ext, lang)
    ?? pickLang(labels[core], lang) ?? pickLang(labels.idle, lang) ?? '{name}';
  return cleanName(substituteName(template, name || 'Agent')) || name || 'Agent';
}

/** The core state an expression's state renders as (an extension state takes its declared fallback). */
export function coreStateOf(state, fallbacks = {}) {
  if (STATES.includes(state)) return state;
  const fb = fallbacks[state];
  return STATES.includes(fb) ? fb : 'idle';
}

/** Which still or loop a resolved expression shows: a mood or a live celebrate only while idle. */
export function modeFor(expression) {
  if (expression.state === 'idle') {
    if (expression.event === 'celebrate') return 'glad';
    if (expression.mood) return expression.mood;
  }
  return expression.state;
}

/** The key that selects host moves: a live event first, then the mode. */
export function moveKeyFor(expression) {
  return expression.event === 'greet' || expression.event === 'celebrate' ? expression.event : modeFor(expression);
}

/**
 * The host's standard attention badge (SPEC.md §8.2): `?` or `!` by attention for needs-you, `!` for error,
 * a muted `z` for offline. Drawn over every package unless the page marks it `trusted`, in which case it is
 * drawn only when the package has no asset of its own for the state.
 */
export function badgeFor(expression, core, { trusted = false, hasAsset = true } = {}) {
  if (trusted && hasAsset) return null;
  if (core === 'needs-you') return { glyph: glyphFor(expression.attention), kind: 'attention' };
  if (core === 'error') return { glyph: '!', kind: 'error' };
  if (core === 'offline') return { glyph: 'z', kind: 'offline' };
  return null;
}

/** Host moves for a key: `renderer.hostMotion` wins per key (an empty list switches it off), else the standard set. */
export function hostMovesFor(key, renderer) {
  const hm = renderer && renderer.hostMotion;
  if (own(hm, key)) return Array.isArray(hm[key]) ? hm[key].filter((n) => typeof n === 'string') : [];
  return own(STANDARD_HOST_MOVES, key) ? [...STANDARD_HOST_MOVES[key]] : [];
}

/** `display.minPx` (SPEC.md §7.2): `normal` at or above it, else the package's `below` choice. */
export function displayMode(size, display) {
  const minPx = display && Number.isFinite(display.minPx) ? display.minPx : 16;
  if (size >= minPx) return { mode: 'normal', minPx };
  return { mode: display && display.below === 'fallback' ? 'fallback' : 'badge', minPx };
}

/** Level by SPEC.md §6.3 and the motion rules of §8.2, with the reason when L1 is not chosen. */
export function chooseLevel({ levels = ['L0'], requested = null, reducedMotion = false, motion = 'on', core = 'idle', below = false, moduleRenderer = false } = {}) {
  if (!levels.includes('L1')) return { level: 'L0', reason: 'package' };
  if (requested === 'L0') return { level: 'L0', reason: 'requested' };
  if (moduleRenderer) return { level: 'L0', reason: 'module-refused' };
  if (below) return { level: 'L0', reason: 'below-min' };
  if (reducedMotion) return { level: 'L0', reason: 'reduced-motion' };
  if (motion === 'off') return { level: 'L0', reason: 'motion-off' };
  if (motion === 'working' && !BUSY.has(core)) return { level: 'L0', reason: 'motion-working' };
  return { level: 'L1', reason: null };
}

/** The smallest size at least `px`, else the largest (a host never upscales; SPEC.md §7.5). */
export function pickSize(sizes, px) {
  const list = sizes.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  return list.find((n) => n >= px) ?? list[list.length - 1];
}

const FORMAT_OK = new Set(['image/svg+xml', 'image/png', 'image/webp', 'image/apng', 'image/jpeg']);

/**
 * An instance package's file for a level and a list of modes to try (the mode, then its fallback), else idle.
 * Returns { path, mode, fallback, cap } or null. `cap` is the largest provided raster size, for no-upscale.
 */
export function instanceAsset(assets, level, modes, { size = 64, dpr = 1, seed = '' } = {}) {
  const set = assets && assets[level];
  if (!set || typeof set.files !== 'object' || set.files === null) return null;
  let files = set.files;
  if (level === 'L1' && set.small && set.small.files && size <= 32) files = { ...files, ...set.small.files };
  const tried = [...modes.filter(Boolean), 'idle'];
  const used = tried.find((m) => own(files, m));
  if (!used) return null;
  let path = pickCandidate(files[used], seed, used);
  if (!path) return null;
  let cap = null;
  if (level === 'L0') {
    const pref = (Array.isArray(set.formats) ? set.formats : []).find((f) => FORMAT_OK.has(f));
    const sizes = set.sizes && Array.isArray(set.sizes['image/png']) ? set.sizes['image/png'].filter((n) => Number.isFinite(n) && n > 0) : null;
    if (!(pref === 'image/svg+xml' && path.endsWith('.svg')) && sizes && sizes.length) {
      const n = pickSize(sizes, size * dpr);
      path = `${path.replace(/\.[A-Za-z0-9]+$/, '')}-${n}.png`;
      cap = Math.max(...sizes);
    }
  }
  return { path, mode: used, fallback: used !== modes[0], cap };
}

/**
 * A generator sample's file (packages/README.md layout): L0 is `<mode>-64.png` at 64 device px and below,
 * else `<mode>.svg`; L1 is `<mode>-512.webp`, else `.apng`. `files` is the sample folder's index.
 */
export function sampleAsset(level, modes, { size = 64, dpr = 1 } = {}, files = {}) {
  const names = level === 'L1'
    ? [(m) => `${m}-512.webp`, (m) => `${m}-512.apng`]
    : size * dpr <= 64 ? [(m) => `${m}-64.png`, (m) => `${m}.svg`] : [(m) => `${m}.svg`, (m) => `${m}-512.png`];
  for (const m of [...modes.filter(Boolean), 'idle']) {
    for (const name of names) {
      const file = name(m);
      if (own(files, file)) return { path: file, mode: m, fallback: m !== modes[0], cap: file.endsWith('.svg') || file.endsWith('-64.png') ? null : 512 };
    }
  }
  return null;
}

/** The first `max` loop candidates, heroes first, then in the order given (document order). */
export function rankLoops(candidates, max = MAX_LOOPS) {
  const heroes = candidates.filter((c) => c.hero);
  const rest = candidates.filter((c) => !c.hero);
  return [...heroes, ...rest].slice(0, max);
}

/**
 * Claims for an already resolved expression (an `expression` attribute, setExpression() or a stream frame),
 * so the resolver can apply TTLs and the mood rule again as time passes. `at` is when it arrived (epoch ms);
 * `renewedAt` extends the state's TTL from a heartbeat.
 */
export function claimsFromExpression(expr, at = Date.now(), renewedAt = null) {
  if (!expr || typeof expr !== 'object' || typeof expr.state !== 'string') return [];
  const since = expr.since ?? at;
  const state = { kind: 'state', value: expr.state, since, source: expr.source };
  for (const k of ['attention', 'cause', 'detail', 'fallback']) if (expr[k] !== undefined && expr[k] !== null) state[k] = expr[k];
  if (typeof expr.ttl === 'number' && !expr.mood) {
    const sinceMs = typeof since === 'string' ? Date.parse(since) : since; // the resolver drops any other type
    const extra = renewedAt && Number.isFinite(sinceMs) ? Math.max(0, (renewedAt - sinceMs) / 1000) : 0;
    state.ttl = expr.ttl + extra;
  }
  const claims = [state];
  if (expr.mood) {
    claims.push({
      kind: 'mood', value: expr.mood, since, ttl: typeof expr.ttl === 'number' ? expr.ttl : undefined,
      reason: typeof expr.reason === 'string' && expr.reason.trim() ? expr.reason : RESOLVED_REASON,
      source: expr.source === 'operator' ? 'operator' : 'agent',
    });
  }
  if (expr.event) claims.push({ kind: 'event', value: expr.event, since: at, source: expr.source });
  return claims;
}

// ---------------------------------------------------------------------------------------------------------
// Fetching: same-origin only, with the page's own credentials and never another origin's, no redirects, verified
// against the package's hashes where it has them.

// Caches. Every cache in this module (bytesCache, verifiedCache, blobCache, packageCache) is a Map in module scope:
// per page, in memory, never written to storage, and gone with the document, so a sign-out that reloads or navigates
// discards it along with the module. A page that signs out in place and stays on the same document keeps what it has
// already fetched until it navigates, as it keeps any image it has shown. The browser's HTTP cache is separate and
// follows the server's Cache-Control for these same-origin responses, as it does for the page's other assets.
const bytesCache = new Map();
const MIME = { svg: 'image/svg+xml', png: 'image/png', apng: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
const MAX_BYTES = 2 * 1024 * 1024;

function fetchBytes(url) {
  if (!bytesCache.has(url)) {
    const p = fetch(url, { credentials: 'same-origin', mode: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer' })
      .then(async (res) => {
        if (!res.ok) throw new AvatarError('fetch', `${res.status} for ${url}`);
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (bytes.length > MAX_BYTES) throw new AvatarError('budget', `${url} is over 2 MB`);
        return bytes;
      })
      .catch((err) => { throw err instanceof AvatarError ? err : new AvatarError('fetch', `${err?.message ?? err} for ${url}`); }); // no answer, or one cut short
    p.catch(() => bytesCache.delete(url));
    bytesCache.set(url, p);
  }
  return bytesCache.get(url);
}

// Per page, in memory; see the note above bytesCache.
const verifiedCache = new Map();
const HASHES = { 64: 'SHA-256', 96: 'SHA-384', 128: 'SHA-512' }; // by the length of the hash in hex
/** `expectHex` is null or undefined for a file with no hash. Any other value that is not a hash is refused. */
async function fetchVerified(url, expectHex) {
  const wanted = expectHex == null ? null : typeof expectHex === 'string' && /^[0-9a-f]+$/.test(expectHex) && HASHES[expectHex.length];
  if (wanted !== null && !wanted) throw new AvatarError('integrity', `the hash for ${url} cannot be checked`);
  const key = `${url}#${expectHex || ''}`;
  if (!verifiedCache.has(key)) {
    const p = fetchBytes(url).then(async (bytes) => {
      if (wanted && toHex(await globalThis.crypto.subtle.digest(wanted, bytes)) !== expectHex) throw new AvatarError('integrity', `hash mismatch for ${url}`);
      return bytes;
    });
    p.catch(() => verifiedCache.delete(key));
    verifiedCache.set(key, p);
  }
  return verifiedCache.get(key);
}

async function fetchJSON(url, expectHex) {
  const bytes = await fetchVerified(url, expectHex);
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new AvatarError('manifest', `${url} is not JSON`); }
}

/** One Subresource Integrity hash (`sha256-`, `sha384-` or `sha512-` and base64) to hex; null for anything else. */
export function sriToHex(sri) {
  const m = /^(?:sha256-([A-Za-z0-9+/]{43}=)|sha384-([A-Za-z0-9+/]{64})|sha512-([A-Za-z0-9+/]{86}==))$/.exec(typeof sri === 'string' ? sri : '');
  return m && toHex(Uint8Array.from(atob(m[1] || m[2] || m[3]), (c) => c.charCodeAt(0)));
}

/** The hash `integrity` has for a file: null if it lists none, and '' (always refused) if the entry cannot be used. */
function listedHash(manifest, path) {
  const list = manifest.integrity || {};
  return Object.hasOwn(list, path) ? sriToHex(list[path]) || '' : null;
}

/** The image type the bytes really are, or null. SVG is accepted only from a `.svg` path. */
export function sniff(bytes, path) {
  const b = bytes;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (path.endsWith('.svg')) {
    const head = new TextDecoder().decode(b.subarray(0, 512)).replace(/^﻿/, '').trimStart();
    if (head.startsWith('<')) return 'image/svg+xml';
  }
  return null;
}

// Per page, in memory; see the note above bytesCache.
const blobCache = new Map();
function imageBlob(url, path, expectHex) {
  const key = `${url}#${expectHex || ''}`;
  if (!blobCache.has(key)) {
    const p = fetchVerified(url, expectHex).then((bytes) => {
      const type = sniff(bytes, path);
      const ext = (path.split('.').pop() || '').toLowerCase();
      if (!type || (MIME[ext] && MIME[ext] !== type)) throw new AvatarError('sniff', `${path} is not the image its name says`);
      return new Blob([bytes], { type });
    });
    p.catch(() => blobCache.delete(key));
    blobCache.set(key, p);
  }
  return blobCache.get(key);
}

/** The gate every `src` and `stream` URL passes before anything is fetched. Exported for the tests. */
export function checkSameOrigin(raw, what) {
  let url;
  try { url = new URL(raw, document.baseURI); } catch { throw new AvatarError(`${what}-refused`, `${what} is not a URL`); }
  if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) throw new AvatarError(`${what}-refused`, `${what} must be same-origin or relative in this version`);
  return url;
}

function collectPaths(manifest) {
  const out = [];
  for (const level of Object.values(manifest.assets || {})) {
    for (const files of [level && level.files, level && level.small && level.small.files]) {
      for (const v of Object.values(files || {})) out.push(...(Array.isArray(v) ? v : [v]));
    }
  }
  out.push(...Object.keys(manifest.integrity || {}));
  return out;
}

/**
 * The folder in the package that holds its current samples: the one `urls.index` names, if `integrity` has a hash for
 * the index in it, else `samples/`. It is always read from a key of `integrity`, never from the address itself.
 * Exported for the tests.
 */
export function samplesFolder(manifest) {
  const template = manifest.urls && manifest.urls.index, end = '{hash}/index.json';
  if (typeof template !== 'string' || !template.endsWith(end)) return 'samples/';
  const base = `/${template.slice(0, -end.length)}`;
  return Object.keys(manifest.integrity || {})
    .filter((k) => k.startsWith('samples/') && k.endsWith('/index.json') && isSafePath(k))
    .map((k) => k.slice(0, -'index.json'.length))
    .filter((dir) => base.endsWith(`/${dir}`))
    .sort((a, b) => b.length - a.length)[0] || 'samples/';
}

// Per page, in memory; see the note above bytesCache.
const packageCache = new Map();
/** Load and check a package once per URL: manifest shape, safe paths, and for generators the samples index. Exported for the tests. */
export function loadPackage(url) {
  const key = url.href;
  if (!packageCache.has(key)) {
    const p = (async () => {
      const manifest = await fetchJSON(key, null);
      if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw new AvatarError('manifest', 'avatar.json is not an object');
      if (typeof manifest.avatarSpec !== 'string' || !/^0\.\d+$/.test(manifest.avatarSpec)) throw new AvatarError('manifest', 'unsupported avatarSpec version');
      if (manifest.kind !== 'instance' && manifest.kind !== 'generator') throw new AvatarError('manifest', 'kind must be instance or generator');
      if (!Array.isArray(manifest.levels) || !manifest.levels.includes('L0')) throw new AvatarError('manifest', 'levels must include L0');
      if (!manifest.label || typeof manifest.label !== 'object') throw new AvatarError('manifest', 'label is required');
      if (manifest.kind === 'instance' && !(manifest.assets && manifest.assets.L0)) throw new AvatarError('manifest', 'an instance needs assets.L0');
      const bad = collectPaths(manifest).find((p) => !isSafePath(p));
      if (bad !== undefined) throw new AvatarError('path', `unsafe path ${JSON.stringify(bad)}`);
      const root = new URL('.', url);
      const fallbacks = {};
      const known = {};
      for (const kind of ['states', 'moods', 'events']) {
        const block = manifest[kind] && typeof manifest[kind] === 'object' ? manifest[kind] : {};
        known[kind] = Object.keys(block);
        fallbacks[kind] = Object.fromEntries(Object.entries(block).map(([k, v]) => [k, v && v.fallback]));
      }
      const pkg = {
        manifest, root, fallbacks, known,
        levels: manifest.levels.filter((l) => l === 'L0' || l === 'L1'),
        renderer: manifest.renderer && typeof manifest.renderer === 'object' ? manifest.renderer : null,
        module: !!(manifest.renderer && manifest.renderer.type === 'module'),
        ownFiles: false, // whether the pictures are the package's own `assets`, and not samples
        samples: null,
      };
      pkg.ownFiles = manifest.kind === 'instance' || (pkg.module && !!(manifest.assets && manifest.assets.L0));
      if (manifest.kind === 'generator' && !pkg.module) {
        const folder = samplesFolder(manifest), top = `${folder}index.json`;
        const idx = await fetchJSON(new URL(top, root).href, listedHash(manifest, top));
        const avatars = (Array.isArray(idx && idx.avatars) ? idx.avatars : [])
          .filter((a) => a && /^[0-9a-f]{64}$/.test(a.hash) && isSafePath(a.index) && a.index === `${folder}${a.hash}/index.json`);
        if (!avatars.length) throw new AvatarError('manifest', `${top} lists no avatars`);
        pkg.samples = { folder, avatars, byHash: new Map(avatars.map((a) => [a.hash, a])) };
      }
      return pkg;
    })();
    p.catch(() => packageCache.delete(key));
    packageCache.set(key, p);
  }
  return packageCache.get(key);
}

// ---------------------------------------------------------------------------------------------------------
// Shared clocks: one ticker, one loop budget, one visibility observer, one stream per URL.

const live = new Set();
let ticker = null;
function track(el) {
  live.add(el);
  if (!ticker) ticker = setInterval(() => { for (const e of live) e._tick(); }, 1000);
}
function untrack(el) {
  live.delete(el);
  if (!live.size && ticker) { clearInterval(ticker); ticker = null; }
}

let budgetQueued = false;
function scheduleBudget() {
  if (budgetQueued) return;
  budgetQueued = true;
  setTimeout(() => {
    budgetQueued = false;
    const want = [...live].filter((e) => e._loop && e._visible && !document.hidden)
      .sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1)); // 4 = DOCUMENT_POSITION_FOLLOWING
    const granted = new Set(rankLoops(want.map((e) => ({ e, hero: e.hasAttribute('hero') }))).map((c) => c.e));
    for (const e of live) e._grant(granted.has(e));
  }, 0);
}

let observer = null;
function observe(el) {
  if (typeof IntersectionObserver !== 'function') { el._visible = true; return; }
  observer ??= new IntersectionObserver((entries) => {
    for (const en of entries) en.target._visible = en.isIntersecting;
    scheduleBudget();
  });
  observer.observe(el);
}

const STREAM_TYPES = ['snapshot', 'state.changed', 'mood.set', 'mood.cleared', 'event', 'agent.added', 'agent.removed', 'heartbeat']
  .map((t) => `org.avatarspec.${t}`);
const hubs = new Map();

/** One EventSource per stream URL for every avatar on the page (STREAM.md §6.1), with seq ordering (§4). */
function hubFor(url) {
  if (hubs.has(url)) return hubs.get(url);
  const hub = {
    es: null, seq: null, vocabulary: {}, agents: new Map(), subs: new Map(),
    open() {
      this.seq = null;
      // withCredentials: false is the same-origin credentials mode, the same as fetchBytes: the page's own cookies go
      // with this same-origin request (checkSameOrigin has already refused any other origin) and never further.
      this.es = new EventSource(url, { withCredentials: false });
      const on = (ev) => this.frame(ev.data);
      for (const t of STREAM_TYPES) this.es.addEventListener(t, on);
      this.es.addEventListener('message', on);
      this.es.onerror = () => {
        if (this.es.readyState === 2) this.notifyAll((el) => el._fail(new AvatarError('stream', 'the stream closed')));
      };
    },
    reopen() { this.es.close(); this.open(); },
    frame(text) {
      let f;
      try { f = JSON.parse(text); } catch { return; }
      if (!f || typeof f !== 'object' || typeof f.type !== 'string' || !f.data || typeof f.data !== 'object') return;
      const now = Date.now();
      if (f.type === 'org.avatarspec.snapshot') {
        this.seq = Number.isInteger(f.seq) ? f.seq : (Number.isInteger(f.data.seq) ? f.data.seq : 0);
        this.vocabulary = f.data.vocabulary && typeof f.data.vocabulary === 'object' ? f.data.vocabulary : {};
        this.agents.clear();
        for (const a of Array.isArray(f.data.agents) ? f.data.agents : []) {
          if (a && typeof a.agent === 'string') this.agents.set(a.agent, { expression: a.expression, at: now, renewedAt: null, mood: null });
        }
        this.notifyAll((el) => el._fromStream());
        return;
      }
      if (this.seq === null || !Number.isInteger(f.seq) || f.seq <= this.seq) return;
      if (f.seq !== this.seq + 1) { this.reopen(); return; } // a gap: a fresh connection brings a snapshot
      this.seq = f.seq;
      const d = f.data;
      if (f.type === 'org.avatarspec.heartbeat') {
        for (const id of Array.isArray(d.agents) ? d.agents : []) { const r = this.agents.get(id); if (r) r.renewedAt = now; }
        this.notifyAll((el) => el._fromStream());
        return;
      }
      if (typeof f.agent !== 'string') return;
      const rec = this.agents.get(f.agent) ?? { expression: null, at: now, renewedAt: null, mood: null };
      if (f.type === 'org.avatarspec.state.changed') Object.assign(rec, { expression: d, at: now, renewedAt: null });
      else if (f.type === 'org.avatarspec.agent.added') { if (d.expression) Object.assign(rec, { expression: d.expression, at: now }); }
      else if (f.type === 'org.avatarspec.agent.removed') { this.agents.delete(f.agent); this.notify(f.agent); return; }
      else if (f.type === 'org.avatarspec.mood.set') rec.mood = { kind: 'mood', value: d.mood, since: d.since ?? now, ttl: d.ttl, source: d.source, reason: d.reason || RESOLVED_REASON };
      else if (f.type === 'org.avatarspec.mood.cleared') { rec.mood = null; if (rec.expression) rec.expression = { ...rec.expression, mood: null }; }
      else if (f.type === 'org.avatarspec.event') rec.event = { kind: 'event', value: d.event, since: now };
      else return;
      this.agents.set(f.agent, rec);
      this.notify(f.agent);
    },
    claims(agent) {
      const r = this.agents.get(agent);
      if (!r) return [];
      const claims = claimsFromExpression(r.expression, r.at, r.renewedAt);
      if (r.mood && !claims.some((c) => c.kind === 'mood')) claims.push(r.mood);
      if (r.event) claims.push(r.event);
      return claims;
    },
    notify(agent) { for (const el of this.subs.get(agent) ?? []) el._fromStream(); },
    notifyAll(fn) { for (const set of this.subs.values()) for (const el of set) fn(el); },
    subscribe(agent, el) {
      if (!this.subs.has(agent)) this.subs.set(agent, new Set());
      this.subs.get(agent).add(el);
      if (!this.es) this.open();
    },
    unsubscribe(agent, el) {
      this.subs.get(agent)?.delete(el);
      if (![...this.subs.values()].some((s) => s.size)) { this.es?.close(); this.es = null; hubs.delete(url); }
    },
  };
  hubs.set(url, hub);
  return hub;
}

// ---------------------------------------------------------------------------------------------------------
// The element

const CSS = `
:host { display: inline-block; position: relative; vertical-align: middle; width: var(--_size, 64px); height: var(--_size, 64px); contain: layout style; }
:host([hidden]) { display: none; }
.box { position: absolute; inset: 0; border-radius: var(--as-radius, 12%); background: var(--as-bg, transparent); }
.frame { position: absolute; inset: 0; margin: auto; width: var(--_shown, 64px); height: var(--_shown, 64px); border-radius: inherit; }
.stage { position: absolute; inset: 0; border-radius: inherit; overflow: hidden; transform-origin: 50% 70%; }
img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; opacity: 0; transition: opacity 150ms linear; user-select: none; -webkit-user-drag: none; }
img.front { opacity: 1; }
.emoji { position: absolute; inset: 0; display: grid; place-items: center; font-size: calc(var(--_shown, 64px) * 0.62); line-height: 1; color: var(--as-fg, CanvasText); }
.badge { position: absolute; bottom: -8%; right: -8%; box-sizing: border-box; width: var(--_badge, 20px); height: var(--_badge, 20px);
  display: grid; place-items: center; border-radius: 50%; border: max(1px, calc(var(--_badge, 20px) * 0.1)) solid var(--as-bg-ring, Canvas);
  background: var(--as-accent, #c4320a); color: #fff; font: 700 calc(var(--_badge, 20px) * 0.66) / 1 system-ui, sans-serif; }
.badge.error { border-radius: 22%; }
.badge.offline { background: var(--as-muted, #6b7280); font-style: italic; }
[hidden] { display: none !important; }
@media (forced-colors: active) {
  .badge { forced-color-adjust: none; background: Mark; color: MarkText; border-color: CanvasText; }
  .badge.offline { background: Canvas; color: GrayText; border-color: GrayText; }
  .box { border: 1px solid transparent; }
}
`;

let sheet = null;
function styles() {
  if (!sheet) { sheet = new CSSStyleSheet(); sheet.replaceSync(CSS); }
  return sheet;
}

const reducedQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
reducedQuery?.addEventListener?.('change', () => { for (const e of live) { e._moveKey = undefined; e._update(); } });
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', scheduleBudget);

const Base = globalThis.HTMLElement ?? class {};

export class AsAvatar extends Base {
  static get observedAttributes() {
    return ['src', 'seed', 'name', 'state', 'expression', 'mood', 'mood-reason', 'attention', 'level', 'size', 'stream', 'agent', 'trusted', 'hero', 'motion', 'allow-modules'];
  }

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [styles()];
    const box = document.createElement('div');
    box.className = 'box';
    box.setAttribute('part', 'box');
    box.setAttribute('aria-hidden', 'true');
    const frame = document.createElement('div'); // as large as the picture is shown; it keeps the badge on the picture
    frame.className = 'frame';
    this._stage = document.createElement('div');
    this._stage.className = 'stage';
    this._imgs = [0, 1].map(() => {
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      img.draggable = false;
      img.referrerPolicy = 'no-referrer';
      this._stage.append(img);
      return img;
    });
    this._emoji = document.createElement('span');
    this._emoji.className = 'emoji';
    this._emoji.hidden = true;
    this._badge = document.createElement('span');
    this._badge.className = 'badge';
    this._badge.setAttribute('part', 'badge');
    this._badge.hidden = true;
    this._stage.append(this._emoji);
    frame.append(this._stage, this._badge);
    box.append(frame);
    root.append(box);
    this._input = 'attr';   // where claims come from: attr | claims | stream
    this._claims = [];
    this._attrAt = Date.now();
    this._expr = null;
    this._exprKey = '';
    this._renderKey = '';
    this._moveKey = null;
    this._anims = [];
    this._front = 0;
    this._urls = [null, null];
    this._cap = null;       // the largest size, in CSS px, for what is shown now; null is no limit
    this._loop = null;      // the loop this avatar would play if granted
    this._granted = false;
    this._visible = false;
    this._token = 0;
    this._sizeMode = 'normal'; // displayMode() at the last render
    this._showToken = 0;    // which _show() call is the latest; _renderEmoji() advances it too
    this._errors = new Set();
  }

  connectedCallback() {
    if (!this.hasAttribute('role')) this.setAttribute('role', 'img');
    this._applySize();
    track(this);
    observe(this);
    this._connectStream();
    this._update();
  }

  disconnectedCallback() {
    untrack(this);
    observer?.unobserve(this);
    this._disconnectStream();
    this._anims.forEach((a) => a.cancel());
    this._token++; // an _update() still awaiting a fetch stops there: finished while the element is out of the page, it would set the render key for an image that is never drawn, and attached again the element would stay blank
    this._showToken++; // a _show() still in flight must not land after removal; it revokes its own URL instead
    for (const img of this._imgs) img.classList.remove('front'); // src stays as it is: taking it off keeps a removed element in memory in Chromium; without 'front' the image is not shown
    for (const url of this._urls) if (url) URL.revokeObjectURL(url);
    this._urls = [null, null];
    this._renderKey = ''; // attached again, the element draws its image again
    scheduleBudget();
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue) return;
    if (name === 'size') this._applySize();
    if (name === 'src') { this._pkgP = null; this._seedHash = null; }
    if (name === 'seed' || name === 'name') this._seedHash = null;
    if (name === 'stream' || name === 'agent') { this._disconnectStream(); this._input = 'attr'; this._connectStream(); }
    if (name === 'state' || name === 'mood' || name === 'attention' || name === 'mood-reason') { this._input = this.hasAttribute('stream') ? 'stream' : 'attr'; this._attrAt = Date.now(); }
    if (name === 'expression') this._setExpressionAttr(newValue);
    if (name === 'allow-modules' && newValue !== null) this._fail(new AvatarError('unsupported', 'allow-modules is not supported in this version; renderer modules are never run'));
    if (name === 'hero') scheduleBudget();
    if (name === 'motion') this._moveKey = undefined;
    if (this.isConnected) this._update();
  }

  // --- public API ---------------------------------------------------------------------------------------

  /** Drive the avatar from one expression record (SPEC.md §4); TTLs still lapse from its `since`. */
  setExpression(record) {
    this._claims = claimsFromExpression(record, Date.now());
    this._input = 'claims';
    this._update();
  }

  /** Drive the avatar from raw claims, as the resolver takes them (resolver.mjs `resolve`). */
  setClaims(claims) {
    this._claims = Array.isArray(claims) ? claims.slice() : [];
    this._input = 'claims';
    this._update();
  }

  /** The last resolved expression. */
  get expression() { return this._expr ? { ...this._expr } : null; }

  // --- inputs -------------------------------------------------------------------------------------------

  _setExpressionAttr(value) {
    if (value === null) { this._input = this.hasAttribute('stream') ? 'stream' : 'attr'; return; }
    try { this._claims = claimsFromExpression(JSON.parse(value), Date.now()); this._input = 'claims'; } catch { this._fail(new AvatarError('expression', 'the expression attribute is not JSON')); }
  }

  _connectStream() {
    const raw = this.getAttribute('stream');
    const agent = this.getAttribute('agent');
    if (!raw || !agent || !this.isConnected || typeof EventSource !== 'function') return;
    let url;
    try { url = checkSameOrigin(raw, 'stream'); } catch (err) { this._fail(err); return; }
    this._hub = hubFor(url.href);
    this._hubAgent = agent;
    this._input = 'stream';
    this._hub.subscribe(agent, this);
  }

  _disconnectStream() {
    if (this._hub) this._hub.unsubscribe(this._hubAgent, this);
    this._hub = null;
  }

  _fromStream() { if (this._input === 'stream') this._update(); }

  _attrClaims() {
    const at = this._attrAt;
    const claims = [];
    const state = this.getAttribute('state');
    if (state) {
      const c = { kind: 'state', value: state, since: at, source: 'runtime' };
      if (this.hasAttribute('attention')) c.attention = this.getAttribute('attention');
      claims.push(c);
    }
    const mood = this.getAttribute('mood');
    if (mood) claims.push({ kind: 'mood', value: mood, since: at, source: 'operator', reason: this.getAttribute('mood-reason') || mood });
    return claims;
  }

  /** Resolve the current claims. Attribute claims are the page's own and are held at the moment they were set. */
  _resolve(pkg) {
    const vocab = this._hub ? this._hub.vocabulary : {};
    const options = {
      now: this._input === 'attr' ? this._attrAt : Date.now(),
      vocabulary: {
        states: { ...(vocab.states || {}), ...(pkg ? pkg.fallbacks.states : {}) },
        moods: { ...(vocab.moods || {}), ...(pkg ? pkg.fallbacks.moods : {}) },
        events: { ...(vocab.events || {}), ...(pkg ? pkg.fallbacks.events : {}) },
      },
      known: pkg ? pkg.known : undefined,
    };
    const claims = this._input === 'attr' ? this._attrClaims() : this._input === 'stream' && this._hub ? this._hub.claims(this._hubAgent) : this._claims;
    return resolve(claims, options).expression;
  }

  _tick() { if (this._input !== 'attr') this._update(); }

  // --- rendering ----------------------------------------------------------------------------------------

  _applySize() {
    const n = Number.parseFloat(this.getAttribute('size'));
    this._size = Number.isFinite(n) && n > 0 ? Math.min(n, 2048) : 64;
    this.style.setProperty('--_size', `${this._size}px`);
    this._fit();
  }

  /** Size the picture and its badge: the element's own size, or the picture's largest size when that is smaller. */
  _fit() {
    const shown = Math.min(this._size, this._cap ?? Infinity);
    this.style.setProperty('--_shown', `${shown}px`);
    this.style.setProperty('--_badge', `${Math.max(12, Math.round(shown * 0.36))}px`);
  }

  _name() {
    return cleanName(this.getAttribute('name')) || cleanName(this.getAttribute('seed')) || '';
  }

  /** Render the current inputs. Nothing awaits this, so a fault _render() does not expect is reported here, not lost. */
  async _update() {
    if (!this.isConnected) return;
    const token = ++this._token;
    try { await this._render(token); } catch (err) { if (token === this._token) this._fail(err); }
  }

  async _render(token) {
    let pkg = null;
    try {
      const raw = this.getAttribute('src');
      if (!raw) throw new AvatarError('src-refused', 'no src');
      this._pkgP ??= loadPackage(checkSameOrigin(raw, 'src'));
      pkg = await this._pkgP;
    } catch (err) {
      if (token !== this._token) return;
      this._fail(err);
      this._renderEmoji(this._resolve(null), null);
      return;
    }
    if (token !== this._token) return;
    const expr = this._resolve(pkg);
    this._emitState(expr);
    const core = coreStateOf(expr.state, pkg.fallbacks.states);
    const mode = modeFor(expr);
    const modes = [mode, pkg.fallbacks.states[mode] ?? pkg.fallbacks.moods[mode]];
    const disp = displayMode(this._size, pkg.manifest.display);
    this.toggleAttribute('data-below-min', disp.mode !== 'normal');
    if (disp.mode !== this._sizeMode) {
      this._sizeMode = disp.mode;
      if (disp.mode !== 'normal') this.dispatchEvent(new CustomEvent('as-below-min', { detail: { size: this._size, minPx: disp.minPx, below: disp.mode } }));
    }
    if (pkg.module) this._fail(new AvatarError('module-refused', `renderer modules are not run; showing ${pkg.ownFiles ? 'the L0 still' : 'the emoji, because the package has no L0 still'}`));
    if (disp.mode === 'fallback' || (pkg.module && !pkg.ownFiles)) { this._renderEmoji(expr, pkg); return; }

    const reducedMotion = !!(reducedQuery && reducedQuery.matches);
    const motion = this.getAttribute('motion') || 'on';
    const requested = this.getAttribute('level');
    const choice = chooseLevel({ levels: pkg.levels, requested, reducedMotion, motion, core, below: disp.mode !== 'normal', moduleRenderer: pkg.module });
    const opts = { size: this._size, dpr: globalThis.devicePixelRatio || 1, seed: this.getAttribute('seed') || this._name() };
    let still;
    let loop = null;
    try {
      if (pkg.ownFiles) {
        still = this._instanceRef(pkg, instanceAsset(pkg.manifest.assets, 'L0', modes, opts));
        if (choice.level === 'L1') loop = this._instanceRef(pkg, instanceAsset(pkg.manifest.assets, 'L1', modes, opts));
      } else {
        const folder = await this._folder(pkg);
        if (token !== this._token) return;
        const ref = (a) => a && { ...a, url: new URL(`${pkg.samples.folder}${folder.hash}/${a.path}`, pkg.root).href, expect: folder.files[a.path], file: `${pkg.samples.folder}${folder.hash}/${a.path}` };
        still = ref(sampleAsset('L0', modes, opts, folder.files));
        if (choice.level === 'L1') loop = ref(sampleAsset('L1', modes, opts, folder.files));
      }
      if (!still) throw new AvatarError('asset', 'the package has no still for this state or for idle');
    } catch (err) {
      if (token !== this._token) return;
      this._fail(err);
      this._renderEmoji(expr, pkg);
      return;
    }

    const name = this._name() || (pkg.manifest.kind === 'instance' ? cleanName(pkg.manifest.name) : '') || 'Agent';
    this.setAttribute('aria-label', labelFor(pkg.manifest, expr.state, core, name, this.closest('[lang]')?.getAttribute('lang') || globalThis.navigator?.language));
    const badge = badgeFor(expr, core, { trusted: this.hasAttribute('trusted'), hasAsset: !still.fallback });
    this._badge.hidden = !badge;
    if (badge) { this._badge.textContent = badge.glyph; this._badge.className = `badge ${badge.kind}`; }
    this._emoji.hidden = true;
    this._applyMoves(disp.mode === 'normal' ? moveKeyFor(expr) : null, pkg.renderer, reducedMotion || motion === 'off');

    const key = `${still.url}|${loop ? loop.url : ''}`;
    this._still = still;
    this._levelReason = choice.reason;
    const L1 = pkg.manifest.assets && pkg.manifest.assets.L1;
    this._loopLength = (L1 && L1.loop && L1.loop.seconds) || (pkg.renderer && pkg.renderer.bake && pkg.renderer.bake.seconds);
    if (loop && loop.mode !== still.mode) loop = null; // never loop a different state than the still shows
    still.cap = Math.min(still.cap ?? Infinity, loop?.cap ?? Infinity); // one limit for both, so starting a loop never changes the size
    if (loop) loop.cap = still.cap;
    const hadLoop = !!this._loop;
    this._loop = loop;
    if (key !== this._renderKey) {
      this._renderKey = key;
      if (this._granted && loop) this._show(loop, true);
      else this._show(still, false);
    }
    if (hadLoop !== !!loop || loop) scheduleBudget();
  }

  _instanceRef(pkg, asset) {
    if (!asset) return null;
    if (!isSafePath(asset.path)) throw new AvatarError('path', `unsafe path ${JSON.stringify(asset.path)}`);
    const url = new URL(asset.path, pkg.root);
    if (!url.href.startsWith(pkg.root.href)) throw new AvatarError('path', 'a path escapes the package root');
    return { ...asset, url: url.href, expect: listedHash(pkg.manifest, asset.path), file: asset.path };
  }

  /** The sample folder for this avatar's seed; the first sample, marked data-fallback, when the seed has none. */
  async _folder(pkg) {
    if (!this._seedHash) {
      const input = this.getAttribute('seed') ?? this.getAttribute('name') ?? '';
      this._seedHash = deriveSeed(pkg.manifest.seed, input).catch((err) => { this._fail(err); return null; });
    }
    const hash = await this._seedHash;
    let entry = hash && pkg.samples.byHash.get(hash);
    this.toggleAttribute('data-fallback', !entry);
    entry ??= pkg.samples.avatars[0];
    // In a named folder the entry must have a hash; in `samples/` one may be missing, as in earlier versions.
    const idx = await fetchJSON(new URL(entry.index, pkg.root).href, entry.sha256 ?? (pkg.samples.folder === 'samples/' ? null : ''));
    const files = idx && idx.files && typeof idx.files === 'object' ? idx.files : {};
    for (const f of Object.keys(files)) if (!isSafePath(f) || f.includes('/') || !/^[0-9a-f]{64}$/.test(files[f])) throw new AvatarError('path', `bad sample index entry ${JSON.stringify(f)}`);
    return { hash: entry.hash, files };
  }

  /** Budget callback: start or stop this avatar's loop. A first start waits a seeded offset so a crowd is not in step. */
  _grant(on) {
    if (on === this._granted) return;
    this._granted = on;
    clearTimeout(this._startTimer);
    if (!this._loop) return;
    if (on) {
      const seconds = this._loopSeconds();
      const delay = fnv1a(`${this.getAttribute('seed') || this._name()}:loop`) % Math.round(seconds * 1000);
      this._startTimer = setTimeout(() => { if (this._granted && this._loop) this._show(this._loop, true); }, delay);
    } else if (this._still) {
      this._show(this._still, false);
    }
  }

  _loopSeconds() {
    const m = this._loopLength;
    return Number.isFinite(m) && m > 0 ? Math.min(m, 5) : 4;
  }

  /**
   * Swap to a new image through the hidden <img>, then cross-fade (≤ 150 ms). The DOM is never rebuilt. Only the
   * latest call may swap: an older one that finishes or fails later, or that _renderEmoji() has overtaken, changes
   * nothing. (Two overlapping calls for one URL used to share the hidden <img>, and the second hid the image the
   * first had just shown.)
   */
  async _show(asset, isLoop) {
    const token = ++this._showToken;
    try { await this._swap(asset, isLoop, token); } catch (err) { if (token === this._showToken) this._fail(err); } // nobody awaits _show(), so its faults end here
  }

  async _swap(asset, isLoop, token) {
    const blob = await imageBlob(asset.url, asset.path, asset.expect);
    if (token !== this._showToken) return; // a newer call or the emoji fallback took over meanwhile
    const back = 1 - this._front;
    const img = this._imgs[back];
    const objectUrl = URL.createObjectURL(blob); // one URL per avatar, so identical loops do not play in step
    img.src = objectUrl;
    try { await img.decode(); } catch { /* shown anyway; decode() rejects for some animated formats */ }
    if (!this.isConnected || token !== this._showToken) { URL.revokeObjectURL(objectUrl); return; }
    this._cap = asset.cap ?? null;
    this._fit();
    img.classList.add('front');
    this._imgs[this._front].classList.remove('front');
    const old = this._urls[this._front];
    if (old) setTimeout(() => URL.revokeObjectURL(old), 300);
    this._urls[back] = objectUrl;
    this._front = back;
    this._emitLevel(asset, isLoop);
  }

  _renderEmoji(expr, pkg) {
    const core = coreStateOf(expr.state, pkg ? pkg.fallbacks.states : {});
    const mode = modeFor(expr);
    const key = core === 'needs-you' && (expr.attention === 'input' || expr.attention === 'select') ? `needs-you/${expr.attention}` : (EMOJI[mode] ? mode : core);
    this._emoji.textContent = EMOJI[key] ?? EMOJI.idle;
    this._emoji.hidden = false;
    this._cap = null;
    this._fit();
    this._showToken++; // a _show() still in flight must not land its image over the emoji
    this._imgs.forEach((img) => img.classList.remove('front'));
    this._renderKey = '';
    this._loop = null;
    const badge = badgeFor(expr, core, { trusted: false });
    this._badge.hidden = !badge;
    if (badge) { this._badge.textContent = badge.glyph; this._badge.className = `badge ${badge.kind}`; }
    const name = this._name() || 'Agent';
    this.setAttribute('aria-label', pkg ? labelFor(pkg.manifest, expr.state, core, name) : substituteName(core === 'idle' ? '{name}' : `{name}, ${core.replace('-', ' ')}`, name));
    this._emitLevel({ file: null, mode }, false, 'emoji');
  }

  _applyMoves(key, renderer, reducedMotion) {
    if (key === this._moveKey) return;
    this._moveKey = key;
    this._anims.forEach((a) => a.cancel());
    this._anims = [];
    if (!key || typeof this._stage.animate !== 'function') return;
    for (const name of hostMovesFor(key, renderer)) {
      const def = own(HOST_MOVES, name) ? HOST_MOVES[name] : null; // `still` is null: a move that does nothing
      if (!def) continue;
      if (def.loop && (reducedMotion || this._size < (def.minSize || 0))) continue;
      if (!def.hold && !def.loop && reducedMotion) continue; // one-shot moves are dropped; held poses stay
      this._anims.push(this._stage.animate(def.frames, {
        duration: reducedMotion ? 0 : def.duration,
        easing: def.easing,
        fill: def.hold ? 'forwards' : 'none',
        iterations: def.loop ? Infinity : 1,
        composite: 'add',
      }));
    }
  }

  // --- events -------------------------------------------------------------------------------------------

  _emitState(expr) {
    const key = JSON.stringify([expr.state, expr.attention, expr.cause, expr.mood, expr.event, expr.detail, expr.source]);
    this._expr = expr;
    if (key === this._exprKey) return;
    this._exprKey = key;
    this.dispatchEvent(new CustomEvent('as-state', { detail: { ...expr } }));
  }

  _emitLevel(asset, isLoop, reason) {
    const detail = {
      level: isLoop ? 'L1' : 'L0',
      file: asset.file ?? null,
      mode: asset.mode,
      fallback: !!asset.fallback,
      reason: reason ?? (isLoop ? null : this._loop ? 'budget' : this._levelReason),
    };
    const key = JSON.stringify(detail);
    if (key === this._levelKey) return;
    this._levelKey = key;
    this.dispatchEvent(new CustomEvent('as-level', { detail }));
  }

  _fail(err) {
    const code = err instanceof AvatarError ? err.code : 'internal'; // a DOMException has a numeric code of its own
    const message = err && err.message ? String(err.message) : String(err);
    if (this._errors.has(`${code}:${message}`)) return;
    this._errors.add(`${code}:${message}`);
    this.dispatchEvent(new CustomEvent('as-error', { detail: { code, message } }));
  }
}

if (globalThis.customElements && !globalThis.customElements.get('as-avatar')) {
  globalThis.customElements.define('as-avatar', AsAvatar);
}
