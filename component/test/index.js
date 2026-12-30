// Tests for the pure parts of <as-avatar>, and for its image swap without a browser. Run from the repository root: node --test component/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  deriveSeed, sha256Hex, pickCandidate, fnv1a, chooseLevel, pickSize, instanceAsset, sampleAsset,
  badgeFor, hostMovesFor, displayMode, isSafePath, substituteName, labelFor, modeFor, moveKeyFor,
  coreStateOf, rankLoops, claimsFromExpression, sriToHex, sniff, cleanName, STANDARD_HOST_MOVES, HOST_MOVES, MAX_LOOPS,
  checkSameOrigin, loadPackage, samplesFolder, AsAvatar, EMOJI,
} from '../as-avatar.js';
import { resolve } from '../../resolver/resolver.mjs';
import './dist.js'; // the npm single-file build's checks, so `node --test component/test/` runs them

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const moods = read('../../packages/moods-states/avatar.json');
const minimal = read('../../packages/minimal-l0/avatar.json');
const samples = read('../../packages/moods-states/samples/index.json');
const motion = read('../../registry/motion.json');

test('seed derivation: sha256 of the name, hex, matching the sample folders', async () => {
  for (const a of samples.avatars) assert.equal(await deriveSeed(moods.seed, a.name), a.hash);
});

test('seed derivation: the prefix is hashed before the input', async () => {
  const spec = { input: 'name', derive: 'sha256', prefix: 'example/name/v1:' };
  assert.equal(await deriveSeed(spec, 'scout'), await sha256Hex('example/name/v1:scout'));
  assert.notEqual(await deriveSeed(spec, 'scout'), await deriveSeed({ input: 'name', derive: 'sha256' }, 'scout'));
  assert.match(await deriveSeed(spec, 'scout'), /^[0-9a-f]{64}$/);
});

test('seed derivation: derive none passes a name through, refuses an id, and unknown normalisations are refused', async () => {
  assert.equal(await deriveSeed({ input: 'name', derive: 'none' }, 'scout'), 'scout');
  await assert.rejects(deriveSeed({ input: 'id', derive: 'none' }, 'x'), { code: 'seed' });
  await assert.rejects(deriveSeed({ input: 'name', derive: 'sha256', normalize: 'mystery' }, 'x'), { code: 'seed' });
});

test('candidate pick: stable for one avatar, varied across a crowd', () => {
  const list = ['a.webp', 'b.webp', 'c.webp'];
  assert.equal(pickCandidate('one.webp', 'scout', 'idle'), 'one.webp');
  for (const seed of ['scout', 'nova', 'echo']) {
    assert.equal(pickCandidate(list, seed, 'idle'), pickCandidate(list, seed, 'idle'));
  }
  const picks = new Set(Array.from({ length: 40 }, (_, i) => pickCandidate(list, `agent-${i}`, 'idle')));
  assert.equal(picks.size, 3);
  assert.equal(pickCandidate([], 'x', 'idle'), null);
  assert.equal(fnv1a('scout'), fnv1a('scout'));
});

test('level selection: L1 only when the package, the motion setting and the state allow it', () => {
  const L01 = ['L0', 'L1'];
  assert.deepEqual(chooseLevel({ levels: ['L0'] }), { level: 'L0', reason: 'package' });
  assert.deepEqual(chooseLevel({ levels: L01 }), { level: 'L1', reason: null });
  assert.equal(chooseLevel({ levels: L01, requested: 'L0' }).reason, 'requested');
  assert.equal(chooseLevel({ levels: L01, reducedMotion: true }).reason, 'reduced-motion');
  assert.equal(chooseLevel({ levels: L01, motion: 'off' }).reason, 'motion-off');
  assert.equal(chooseLevel({ levels: L01, motion: 'working', core: 'idle' }).reason, 'motion-working');
  assert.equal(chooseLevel({ levels: L01, motion: 'working', core: 'working' }).level, 'L1');
  assert.equal(chooseLevel({ levels: L01, below: true }).reason, 'below-min');
  assert.equal(chooseLevel({ levels: L01, moduleRenderer: true }).reason, 'module-refused');
});

test('size selection: next size up, never upscaled', () => {
  assert.equal(pickSize([64, 128, 512], 24), 64);
  assert.equal(pickSize([64, 128, 512], 96), 128);
  assert.equal(pickSize([64, 128, 512], 192), 512);
  assert.equal(pickSize([64, 128, 512], 2048), 512);
});

test('instance assets: SVG first by format preference, PNG by size, missing states fall back to idle', () => {
  const a = minimal.assets;
  assert.deepEqual(instanceAsset(a, 'L0', ['working']), { path: 'disc-working.svg', mode: 'working', fallback: false, cap: null });
  const pngOnly = { L0: { formats: ['image/png'], files: { idle: 'x-idle.png' }, sizes: { 'image/png': [64, 512] } } };
  assert.equal(instanceAsset(pngOnly, 'L0', ['idle'], { size: 48, dpr: 2 }).path, 'x-idle-512.png');
  assert.equal(instanceAsset(pngOnly, 'L0', ['idle'], { size: 32, dpr: 1 }).path, 'x-idle-64.png');
  const r = instanceAsset(pngOnly, 'L0', ['error']);
  assert.equal(r.mode, 'idle');
  assert.equal(r.fallback, true);
  assert.equal(instanceAsset(a, 'L1', ['idle']), null);
  const ext = instanceAsset(a, 'L0', ['acme:dancing', 'glad']);
  assert.equal(ext.path, 'disc-glad.svg');
});

test('instance assets: a PNG comes with the largest size it may be shown at', () => {
  const png = (sizes) => ({ L0: { formats: ['image/png'], files: { idle: 'x-idle.png' }, sizes: { 'image/png': sizes } } });
  assert.deepEqual(instanceAsset(png([64]), 'L0', ['idle'], { size: 300 }), { path: 'x-idle-64.png', mode: 'idle', fallback: false, cap: 64 });
  assert.equal(instanceAsset(png([64, 512]), 'L0', ['idle'], { size: 32 }).cap, 512); // the largest, not the one picked
});

test('instance assets: a size that is not a number above zero is ignored, and never becomes the limit', () => {
  const l0 = (sizes) => ({ L0: { formats: ['image/png'], files: { idle: 'x-idle.png' }, sizes: { 'image/png': sizes } } });
  assert.deepEqual(instanceAsset(l0([64, 'big', null, -5, 0]), 'L0', ['idle'], { size: 300 }), { path: 'x-idle-64.png', mode: 'idle', fallback: false, cap: 64 });
  assert.equal(instanceAsset(l0(['big', -5]), 'L0', ['idle'], { size: 300 }).cap, null);
});

test('instance assets: L1 candidates are picked per seed', () => {
  const assets = { L1: { files: { idle: ['a.webp', 'b.webp'] } } };
  const one = instanceAsset(assets, 'L1', ['idle'], { seed: 'scout' }).path;
  assert.equal(instanceAsset(assets, 'L1', ['idle'], { seed: 'scout' }).path, one);
});

test('sample assets: L0 PNG at small sizes, SVG above 64 device px, L1 WebP', () => {
  const files = { 'idle.svg': 'h', 'idle-64.png': 'h', 'idle-512.png': 'h', 'idle-512.webp': 'h', 'working.svg': 'h', 'working-64.png': 'h', 'working-512.webp': 'h' };
  assert.equal(sampleAsset('L0', ['working'], { size: 24, dpr: 2 }, files).path, 'working-64.png');
  assert.equal(sampleAsset('L0', ['working'], { size: 48, dpr: 2 }, files).path, 'working.svg');
  assert.equal(sampleAsset('L1', ['working'], { size: 96 }, files).path, 'working-512.webp');
  const fb = sampleAsset('L1', ['offline'], { size: 96 }, files);
  assert.equal(fb.mode, 'idle');
  assert.equal(fb.fallback, true);
});

test('badge glyph by attention, error and offline', () => {
  assert.deepEqual(badgeFor({ attention: 'input' }, 'needs-you'), { glyph: '?', kind: 'attention' });
  assert.equal(badgeFor({ attention: 'select' }, 'needs-you').glyph, '?');
  for (const a of ['approval', 'auth', 'alert', undefined]) assert.equal(badgeFor({ attention: a }, 'needs-you').glyph, '!');
  assert.deepEqual(badgeFor({}, 'error'), { glyph: '!', kind: 'error' });
  assert.deepEqual(badgeFor({}, 'offline'), { glyph: 'z', kind: 'offline' });
  assert.equal(badgeFor({}, 'working'), null);
  assert.equal(badgeFor({}, 'error', { trusted: true, hasAsset: true }), null);
  assert.equal(badgeFor({}, 'error', { trusted: true, hasAsset: false }).glyph, '!');
});

test('badge: an unknown attention resolves to alert and draws !', () => {
  const { expression } = resolve([{ kind: 'state', value: 'needs-you', attention: 'mystery', since: 0 }], { now: 1000 });
  assert.equal(badgeFor(expression, 'needs-you').glyph, '!');
});

test('host moves: the standard set matches the registry, hostMotion overrides, an empty list switches off', () => {
  assert.deepEqual(STANDARD_HOST_MOVES, motion.standardHostMoves);
  for (const name of Object.keys(motion.hostMoves)) assert.ok(name in HOST_MOVES, `${name} is implemented`);
  for (const [name, move] of Object.entries(motion.hostMoves)) assert.equal(HOST_MOVES[name]?.duration, move.duration, `${name} lasts as long as the registry says`);
  assert.deepEqual(hostMovesFor('thinking', null), ['tilt']);
  assert.deepEqual(hostMovesFor('curious', undefined), ['tilt-6']);
  assert.deepEqual(hostMovesFor('glad', {}), ['bob']);
  assert.deepEqual(hostMovesFor('working', {}), []);
  assert.deepEqual(hostMovesFor('error', moods.renderer), ['slip']);
  assert.deepEqual(hostMovesFor('thinking', { hostMotion: { thinking: [] } }), []);
  assert.equal(HOST_MOVES.tilt.hold, true);
  assert.equal(HOST_MOVES.bob.hold, undefined);
  assert.equal(HOST_MOVES.bob.duration, 500);
});

test('emoji: the component draws the registry\'s fallback', () => {
  assert.deepEqual(EMOJI, read('../../registry/expressions.json').emoji);
});

test('move key: a live event first, then a mood while idle, then the state', () => {
  assert.equal(moveKeyFor({ state: 'idle', event: 'greet', mood: 'glad' }), 'greet');
  assert.equal(moveKeyFor({ state: 'idle', mood: 'curious' }), 'curious');
  assert.equal(moveKeyFor({ state: 'thinking', mood: null }), 'thinking');
  assert.equal(modeFor({ state: 'idle', event: 'celebrate' }), 'glad');
  assert.equal(modeFor({ state: 'working', mood: 'glad' }), 'working');
});

test('display.minPx: badge-over-still or fallback below it, normal at and above it', () => {
  const lorelei = read('../../packages/lorelei-states/avatar.json');
  assert.deepEqual(displayMode(24, lorelei.display), { mode: 'badge', minPx: 48 });
  assert.equal(displayMode(48, lorelei.display).mode, 'normal');
  assert.equal(displayMode(96, lorelei.display).mode, 'normal');
  assert.equal(displayMode(24, { minPx: 48, below: 'fallback' }).mode, 'fallback');
  assert.deepEqual(displayMode(16, undefined), { mode: 'normal', minPx: 16 });
  assert.equal(displayMode(12, undefined).mode, 'badge');
});

test('loop budget: heroes first, then document order, at most 8', () => {
  const list = Array.from({ length: 12 }, (_, i) => ({ id: i, hero: i === 10 }));
  const granted = rankLoops(list).map((c) => c.id);
  assert.equal(MAX_LOOPS, 8);
  assert.deepEqual(granted, [10, 0, 1, 2, 3, 4, 5, 6]);
});

test('labels: {name} substituted exactly once and literally', () => {
  assert.equal(substituteName('{name}, working', 'Scout'), 'Scout, working');
  assert.equal(substituteName('{name} {name}', 'A'), 'A {name}');
  assert.equal(substituteName('{name}', '$& $1'), '$& $1');
  assert.equal(labelFor(minimal, 'needs-you', 'needs-you', 'Scout'), 'Scout, needs you');
  assert.equal(labelFor(minimal, 'acme:dancing', 'idle', 'Scout'), 'Scout');
  assert.equal(labelFor({ label: { idle: { en: '{name}', fr: '{name} (fr)' } } }, 'idle', 'idle', 'Scout', 'fr-CA'), 'Scout (fr)');
  assert.equal(cleanName('Sc‮out\u0007'), 'Scout');
});

test('paths: SPEC.md §7.1 safe-path rule', () => {
  for (const ok of ['a.svg', 'samples/x/idle.svg']) assert.ok(isSafePath(ok), ok);
  for (const bad of ['', '/a.svg', '../a.svg', 'a/./b', 'a//b', 'http://x/a', 'a\\b', '%2e%2e/a', 'a:b']) assert.ok(!isSafePath(bad), bad);
});

test('extension states render as their declared core fallback', () => {
  assert.equal(coreStateOf('acme:dancing', { 'acme:dancing': 'working' }), 'working');
  assert.equal(coreStateOf('acme:unknown', {}), 'idle');
  assert.equal(coreStateOf('error', {}), 'error');
});

test('claims from an expression: TTLs lapse, a heartbeat renews, a resolved mood survives without its reason', () => {
  const since = Date.parse('2026-12-23T18:00:00Z');
  const expr = { state: 'working', since: new Date(since).toISOString(), ttl: 120, source: 'runtime' };
  assert.equal(resolve(claimsFromExpression(expr, since), { now: since + 60_000 }).expression.state, 'working');
  assert.equal(resolve(claimsFromExpression(expr, since), { now: since + 121_000 }).expression.state, 'idle');
  assert.equal(resolve(claimsFromExpression(expr, since, since + 100_000), { now: since + 121_000 }).expression.state, 'working');
  const mood = { state: 'idle', mood: 'glad', since: new Date(since).toISOString(), ttl: 600, source: 'agent' };
  assert.equal(resolve(claimsFromExpression(mood, since), { now: since + 1000 }).expression.mood, 'glad');
});

test('invalid values: a claim or manifest value of the wrong type is ignored', () => {
  const object = { toString: 1, valueOf: 1 };
  const nested = JSON.parse('['.repeat(100_000) + ']'.repeat(100_000));
  const now = Date.parse('2026-12-23T18:00:00Z');
  const good = { kind: 'state', value: 'working', since: now };
  const result = (claim) => resolve([claim, good], { now });
  for (const claim of [{ ...good, kind: nested }, { ...good, value: nested }, { ...good, since: nested }, { ...good, session: object }]) {
    assert.equal(result(claim).expression.state, 'working');
    assert.equal(result(claim).warnings.length, 1);
  }
  assert.deepEqual(Object.keys(resolve([{ ...good, session: 7 }], { now }).sessions), ['7']);
  assert.equal(resolve(claimsFromExpression({ state: 'error', since: object, ttl: 60 }, now), { now }).expression.state, 'idle');
  assert.equal(labelFor({ label: { idle: '{name}', working: '{name}, working' }, states: { working: null } }, 'working', 'working', 'Scout'), 'Scout, working');
  for (const name of [object, nested, ['Scout'], null]) assert.equal(cleanName(name), '');
  assert.deepEqual(hostMovesFor('constructor', null), []);
});

test('integrity and sniffing helpers', async () => {
  assert.equal(sriToHex('sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='), await sha256Hex(''));
  for (const [name, hex] of [['sha384', 96], ['sha512', 128]]) {
    const digest = createHash(name).update('x');
    const copy = digest.copy().digest('hex');
    assert.equal(copy.length, hex);
    assert.equal(sriToHex(`${name}-${digest.digest('base64')}`), copy);
  }
  const one = `sha256-${'A'.repeat(43)}=`;
  for (const bad of ['sha384-abc', 'sha256-AAAA', `${one} ${one}`, `sha256-${'_'.repeat(43)}=`, `md5-${'A'.repeat(43)}=`, '', 5, null, undefined, [one]]) assert.equal(sriToHex(bad), null, String(bad));
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(sniff(png, 'a.png'), 'image/png');
  assert.equal(sniff(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'a.svg'), 'image/svg+xml');
  assert.equal(sniff(new TextEncoder().encode('<svg/>'), 'a.png'), null);
});

// Browser globals the fetch path reads, set for one test and restored after it.
function withGlobals(values, fn) {
  const saved = Object.fromEntries(Object.keys(values).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, v] of Object.entries(values)) globalThis[k] = v;
  const restore = () => { for (const [k, d] of Object.entries(saved)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; } };
  let out;
  try { out = fn(); } catch (err) { restore(); throw err; }
  if (out && typeof out.then === 'function') return out.finally(restore);
  restore();
  return out;
}

test('samples: the folder comes from the package, and only one its integrity lists', async () => {
  const at = 'https://avatarspec.org/packages/x/', next = { 'samples/0.3.0/index.json': 'sha256-x', 'samples/0.3.0/aa/index.json': 'sha256-x' };
  const of = (index, integrity) => samplesFolder({ urls: { index }, integrity });
  assert.equal(samplesFolder(moods), 'samples/');
  assert.equal(samplesFolder({}), 'samples/');
  assert.equal(of(`${at}samples/0.3.0/{hash}/index.json`, next), 'samples/0.3.0/');
  assert.equal(of('samples/0.3.0/{hash}/index.json', next), 'samples/0.3.0/', 'a relative address');
  assert.equal(of(`${at}samples/0.3.0/{hash}/index.json`, { ...next, 'samples/index.json': 'sha256-x' }), 'samples/0.3.0/', 'both folders are there');
  assert.equal(of(`${at}samples/{hash}/index.json`, { ...next, 'samples/index.json': 'sha256-x' }), 'samples/');
  for (const [index, integrity] of [
    [`${at}samples/0.4.0/{hash}/index.json`, next], [`${at}other/{hash}/index.json`, { 'other/index.json': 'sha256-x' }],
    [`${at}samples/../{hash}/index.json`, { 'samples/../index.json': 'sha256-x' }], [`${at}samples/0.3.0/{hash}/index.json?v=1`, next], [1, next],
  ]) assert.equal(of(index, integrity), 'samples/', `${index}`);
});

test('samples: a package with its samples in a named folder loads from it, checked by hash', async () => {
  const hash = 'a'.repeat(64), root = 'https://host.example/packages/named/', saved = globalThis.fetch;
  const top = JSON.stringify({ avatars: [{ name: 'scout', hash, index: `samples/0.3.0/${hash}/index.json`, sha256: 'x' }, { name: 'old', hash: 'b'.repeat(64), index: `samples/${'b'.repeat(64)}/index.json`, sha256: 'x' }] });
  const sri = (text) => `sha256-${createHash('sha256').update(text).digest('base64')}`;
  const manifest = (integrity) => JSON.stringify({ avatarSpec: '0.1', kind: 'generator', levels: ['L0'], label: {}, urls: { index: `${root}samples/0.3.0/{hash}/index.json` }, integrity: { 'samples/0.3.0/index.json': integrity } });
  const files = { [`${root}avatar.json`]: manifest(sri(top)), [`${root}bad.json`]: manifest(sri('other')), [`${root}samples/0.3.0/index.json`]: top }, asked = [];
  globalThis.fetch = async (url) => { asked.push(url); return new Response(files[url] ?? '', { status: files[url] ? 200 : 404 }); };
  try {
    const pkg = await loadPackage(new URL(`${root}avatar.json`));
    assert.equal(pkg.samples.folder, 'samples/0.3.0/');
    assert.deepEqual(pkg.samples.avatars.map((a) => a.name), ['scout'], 'an entry in another folder is left out');
    assert.deepEqual(asked, [`${root}avatar.json`, `${root}samples/0.3.0/index.json`]);
    await assert.rejects(loadPackage(new URL(`${root}bad.json`)), { code: 'integrity' });
  } finally { globalThis.fetch = saved; }
});

test('hashes: sha256, sha384 and sha512 are checked, and a hash that cannot be checked is refused when its file loads', async () => {
  const hash = 'a'.repeat(64), saved = globalThis.fetch, sri = (name, text) => `${name}-${createHash(name).update(text).digest('base64')}`;
  const index = JSON.stringify({ files: { 'idle.svg': hash } });
  let n = 0;
  const load = async (folder, integrity, entry = {}) => {
    const root = `https://host.example/hashes/${n++}/`, top = JSON.stringify({ avatars: [{ name: 'scout', hash, index: `${folder}${hash}/index.json`, ...entry }] });
    const manifest = { avatarSpec: '0.1', kind: 'generator', levels: ['L0'], label: {}, urls: { index: `${root}${folder}{hash}/index.json` }, integrity: integrity(top) };
    const files = { [`${root}avatar.json`]: JSON.stringify(manifest), [`${root}${folder}index.json`]: top, [`${root}${folder}${hash}/index.json`]: index };
    globalThis.fetch = async (url) => new Response(files[url] ?? '', { status: files[url] ? 200 : 404 });
    const pkg = await loadPackage(new URL(`${root}avatar.json`));
    return AsAvatar.prototype._folder.call({ _seedHash: hash, toggleAttribute() {} }, pkg);
  };
  const right = createHash('sha256').update(index).digest('hex'), refused = { code: 'integrity' };
  try {
    for (const folder of ['samples/', 'samples/0.3.0/']) {
      const key = `${folder}index.json`;
      for (const name of ['sha256', 'sha384', 'sha512']) {
        assert.equal((await load(folder, (top) => ({ [key]: sri(name, top) }), { sha256: right })).hash, hash, `${folder} ${name}`);
        await assert.rejects(load(folder, () => ({ [key]: sri(name, 'other') }), { sha256: right }), refused, `${folder} wrong ${name}`);
      }
      for (const bad of ['', 5, null, 'sha256-AAAA', `${sri('sha256', 'a')} ${sri('sha256', 'b')}`]) await assert.rejects(load(folder, () => ({ [key]: bad }), { sha256: right }), refused, `${folder} ${bad}`);
      for (const bad of ['', 'x', 5, '0'.repeat(64)]) await assert.rejects(load(folder, (top) => ({ [key]: sri('sha256', top) }), { sha256: bad }), refused, `${folder} entry ${bad}`);
      // An entry for a file that is never loaded refuses nothing.
      assert.equal((await load(folder, (top) => ({ [key]: sri('sha256', top), 'other.glb': 'sha256-' }), { sha256: right })).hash, hash);
    }
    await assert.rejects(load('samples/0.3.0/', (top) => ({ 'samples/0.3.0/index.json': sri('sha256', top) })), refused, 'a named folder needs a hash for each avatar');
    assert.equal((await load('samples/', (top) => ({ 'samples/index.json': sri('sha256', top) }))).hash, hash, 'samples/ with no hash for an avatar, as before');
    assert.equal((await load('samples/', () => ({}), { sha256: right })).hash, hash, 'no integrity entry, as before');
    const ref = (integrity) => AsAvatar.prototype._instanceRef({ root: new URL('https://host.example/p/'), manifest: { integrity } }, { path: 'a.svg' }).expect;
    assert.deepEqual([ref(undefined), ref({}), ref({ 'a.svg': 'sha384-' }), ref({ 'a.svg': sri('sha512', 'x') })], [null, null, '', createHash('sha512').update('x').digest('hex')]);
  } finally { globalThis.fetch = saved; }
});

test('fetching: a same-origin package is fetched with the page\'s own credentials, same-origin mode, no redirects and no referrer', async () => {
  const calls = [];
  await withGlobals({
    fetch: async (url, init) => { calls.push({ url: String(url), init }); return new Response(JSON.stringify(minimal), { status: 200 }); },
  }, async () => {
    const pkg = await loadPackage(new URL('https://host.example/packages/minimal-l0/avatar.json'));
    assert.equal(pkg.manifest.kind, 'instance');
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://host.example/packages/minimal-l0/avatar.json');
  assert.deepEqual(calls[0].init, { credentials: 'same-origin', mode: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer' });
});

test('fetching: a cross-origin src is refused before anything is fetched', () => {
  let fetched = 0;
  withGlobals({
    fetch: () => { fetched += 1; throw new Error('must not fetch'); },
    document: { baseURI: 'https://host.example/app/' },
    location: { origin: 'https://host.example' },
  }, () => {
    const refused = [
      'https://other.example/pkg/avatar.json', '//other.example/pkg/avatar.json', 'http://host.example/pkg/avatar.json',
      'https://host.example:8443/pkg/avatar.json', 'file:///pkg/avatar.json', 'data:application/json,{}', 'https://',
    ];
    for (const bad of refused) assert.throws(() => checkSameOrigin(bad, 'src'), { code: 'src-refused' }, bad);
    assert.equal(checkSameOrigin('packages/minimal-l0/avatar.json', 'src').href, 'https://host.example/app/packages/minimal-l0/avatar.json');
    assert.equal(checkSameOrigin('/packages/minimal-l0/avatar.json', 'src').href, 'https://host.example/packages/minimal-l0/avatar.json');
  });
  assert.equal(fetched, 0);
});

// --- The image swap, without a browser -------------------------------------------------------------------------
// Node has no HTMLElement, so the component's base class is empty there. FakeAvatar adds the few members of it that
// the constructor, the swap, removal and a render use, FakeNode stands in for the <div>, <img> and <span> children,
// and document and CSSStyleSheet exist only while the element is constructed.

class FakeNode {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.classes = new Set();
    this.style = { setProperty() {} };
    this.hidden = false;
    this.textContent = '';
    this.decode = () => Promise.resolve();
  }
  get classList() {
    const c = this.classes;
    return { add: (k) => c.add(k), remove: (k) => c.delete(k), toggle: (k, on) => (on ? c.add(k) : c.delete(k)), contains: (k) => c.has(k) };
  }
  append(...nodes) { this.children.push(...nodes); }
  setAttribute() {}
  removeAttribute(k) { delete this[k]; }
}

class FakeAvatar extends AsAvatar {
  get isConnected() { return true; }
  get style() { const p = (this.props ??= new Map()); return { setProperty: (k, v) => p.set(k, v) }; }
  attachShadow() { this.shadowRoot = new FakeNode('#shadow-root'); return this.shadowRoot; }
  setAttribute(k, v) { (this.attrs ??= new Map()).set(k, String(v)); }
  getAttribute(k) { return this.attrs?.get(k) ?? null; }
  hasAttribute(k) { return !!this.attrs?.has(k); }
  toggleAttribute() {}
  closest() { return null; }
  dispatchEvent(ev) { (this.events ??= []).push(ev); return true; }
}

const makeAvatar = () => withGlobals({ document: { createElement: (tag) => new FakeNode(tag) }, CSSStyleSheet: class { replaceSync() {} } }, () => new FakeAvatar());
const nodes = (n) => n.children.flatMap((c) => [c, ...nodes(c)]);
const imgs = (el) => nodes(el.shadowRoot).filter((n) => n.tag === 'img');
const front = (el) => imgs(el).filter((img) => img.classList.contains('front'));
const emoji = (el) => nodes(el.shadowRoot).find((n) => n.className === 'emoji');
const details = (el, type) => (el.events ?? []).filter((e) => e.type === type).map((e) => e.detail);
const levels = (el) => details(el, 'as-level').map((d) => d.file);
const errors = (el) => details(el, 'as-error').map((d) => d.code);

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ok = () => new Response(PNG, { status: 200 });
const missing = () => new Response('', { status: 404 });
const asset = (name) => ({ url: `https://host.example/pkg/${name}.png`, path: `${name}.png`, expect: null, file: `${name}.png`, mode: 'idle', fallback: false });
const defer = () => { const d = {}; d.promise = new Promise((resolve) => { d.resolve = resolve; }); return d; };
/** A fetch that answers per URL: each route returns the Response, after a gate the test opens if it likes. */
const routed = (routes) => async (url) => {
  const route = routes[String(url)];
  if (!route) throw new Error(`unexpected fetch of ${url}`);
  return route();
};
/** URL with its object URL calls recorded: `made` and `revoked` list them in order; the real calls still run. */
const recordingURL = () => {
  const made = [];
  const revoked = [];
  const Recording = class extends URL {
    static createObjectURL(blob) { const url = super.createObjectURL(blob); made.push(url); return url; }
    static revokeObjectURL(url) { revoked.push(url); super.revokeObjectURL(url); }
  };
  return { URL: Recording, made, revoked };
};

test('host moves: `still` and unknown names play nothing, and the moves beside them still play', () => {
  const el = makeAvatar();
  const played = [];
  el._stage.animate = (frames) => { played.push(frames); return { cancel() {} }; };
  el._applyMoves('working', { hostMotion: { working: ['still', 'constructor', 'no-such-move'] } }, false);
  assert.equal(played.length, 0);
  el._applyMoves('thinking', { hostMotion: { thinking: ['still', 'bob'] } }, false);
  assert.deepEqual(played, [HOST_MOVES.bob.frames]);
});

// --- Which input drives the avatar (README.md, Attributes) -----------------------------------------------------

/** Runs `fn` with one avatar and a stream that says `working` for the agent `scout`. */
const withStream = (fn) => {
  class FakeSource {
    addEventListener(type, on) {
      if (type === 'org.avatarspec.snapshot') on({ data: JSON.stringify({ type, seq: 1, data: { agents: [{ agent: 'scout', expression: { state: 'working', since: Date.now() } }] } }) });
    }
    close() {}
  }
  const el = makeAvatar();
  const set = (name, value) => {
    const old = el.getAttribute(name);
    if (value === null) el.attrs?.delete(name); else el.setAttribute(name, value);
    el.attributeChangedCallback(name, old, value);
  };
  const connect = () => { set('agent', 'scout'); set('stream', '/stream'); };
  return withGlobals({ document: { baseURI: 'https://host.example/' }, location: { origin: 'https://host.example' }, EventSource: FakeSource },
    () => { try { fn({ el, set, connect, state: () => el._resolve(null).state }); } finally { el._disconnectStream(); } });
};

test('inputs: a stream keeps control when state is set after it or before it', () => {
  withStream(({ set, connect, state }) => { connect(); set('state', 'error'); assert.equal(state(), 'working'); });
  withStream(({ set, connect, state }) => { set('state', 'error'); assert.equal(state(), 'error'); connect(); assert.equal(state(), 'working'); });
});

test('inputs: removing the stream hands control to the state attribute', () => {
  withStream(({ set, connect, state }) => { set('state', 'error'); connect(); set('stream', null); assert.equal(state(), 'error'); });
});

test('inputs: setExpression, setClaims and expression take over from a stream until state changes or the stream is set again', () => {
  const now = Date.now();
  const takeovers = [
    ({ el }) => el.setExpression({ state: 'speaking', since: now }),
    ({ el }) => el.setClaims([{ kind: 'state', value: 'speaking', since: now }]),
    ({ set }) => set('expression', JSON.stringify({ state: 'speaking', since: now })),
  ];
  for (const take of takeovers) {
    withStream((t) => { t.connect(); take(t); assert.equal(t.state(), 'speaking'); t.set('state', 'error'); assert.equal(t.state(), 'working'); });
    withStream((t) => { t.connect(); take(t); t.set('stream', '/stream?again'); assert.equal(t.state(), 'working'); });
    withStream((t) => { take(t); t.set('state', 'error'); assert.equal(t.state(), 'error'); });
  }
});

test('inputs: removing expression hands control back to the stream, or to the state attribute without one', () => {
  withStream(({ set, connect, state }) => { set('state', 'error'); connect(); set('expression', '{"state":"speaking"}'); assert.equal(state(), 'speaking'); set('expression', null); assert.equal(state(), 'working'); });
  withStream(({ set, state }) => { set('state', 'error'); set('expression', '{"state":"speaking"}'); set('expression', null); assert.equal(state(), 'error'); });
});

test('image swap: two overlapping requests for one image leave it showing, not a blank tile', async () => {
  const el = makeAvatar();
  const still = asset('race-idle');
  await withGlobals({ fetch: routed({ [still.url]: ok }) }, () => Promise.all([el._show(still, false), el._show(still, false)]));
  assert.equal(front(el).length, 1);
  assert.deepEqual(levels(el), [still.file]);
  assert.deepEqual(errors(el), []);
});

test('image swap: an outdated request that fails reports no error and leaves the newer image in place', async () => {
  const el = makeAvatar();
  const slow = asset('slow-idle');   // asked for first, answers last, and with an error
  const quick = asset('quick-idle'); // asked for second, answers first
  const gate = defer();
  await withGlobals({ fetch: routed({ [slow.url]: () => gate.promise.then(missing), [quick.url]: ok }) }, async () => {
    const first = el._show(slow, false);
    await el._show(quick, false);
    assert.equal(front(el).length, 1);
    gate.resolve();
    await first;
  });
  assert.equal(front(el).length, 1);
  assert.deepEqual(levels(el), [quick.file]);
  assert.deepEqual(errors(el), []);
});

test('image swap: a request still fetching when the emoji fallback renders puts nothing over the emoji', async () => {
  const el = makeAvatar();
  const late = asset('late-idle');
  const gate = defer();
  await withGlobals({ fetch: routed({ [late.url]: () => gate.promise.then(ok) }) }, async () => {
    const pending = el._show(late, false);
    el._renderEmoji({ state: 'error' }, null);
    gate.resolve();
    await pending;
  });
  assert.equal(emoji(el).hidden, false);
  assert.equal(emoji(el).textContent, '⚠️');
  assert.equal(front(el).length, 0);
  assert.deepEqual(levels(el), [null]);
});

test('image swap: a request still decoding when the emoji fallback renders puts nothing over the emoji', async () => {
  const el = makeAvatar();
  const late = asset('decoding-idle');
  const reached = defer(); // opens when the request hands its image to decode()
  const gate = defer();    // the decode the test holds back
  for (const img of imgs(el)) img.decode = () => { reached.resolve(); return gate.promise; };
  await withGlobals({ fetch: routed({ [late.url]: ok }) }, async () => {
    const pending = el._show(late, false);
    await reached.promise;
    el._renderEmoji({ state: 'error' }, null);
    gate.resolve();
    await pending;
  });
  assert.equal(emoji(el).hidden, false);
  assert.equal(front(el).length, 0);
  assert.deepEqual(levels(el), [null]);
});

test('removal: disconnectedCallback() revokes both object URLs, takes both images out of front and forgets what was drawn', async () => {
  const { URL: recording, made, revoked } = recordingURL();
  const el = makeAvatar();
  const first = asset('removed-first-idle');
  const second = asset('removed-second-working');
  await withGlobals({ fetch: routed({ [first.url]: ok, [second.url]: ok }), URL: recording }, async () => {
    await el._show(first, false);
    await el._show(second, false);
    assert.equal(made.length, 2);
    assert.equal(front(el).length, 1);
    el.disconnectedCallback();
  });
  assert.deepEqual([...revoked].sort(), [...made].sort());
  assert.deepEqual(el._urls, [null, null]);
  assert.equal(front(el).length, 0);
  assert.ok(imgs(el).every((img) => img.src)); // src is left alone: taking it off keeps a removed element in memory in Chromium
  assert.equal(el._renderKey, '');
});

test('removal: a request still decoding when the element is removed puts nothing in front and frees its URL', async () => {
  const { URL: recording, made, revoked } = recordingURL();
  const el = makeAvatar();
  const late = asset('removed-decoding-idle');
  const reached = defer(); // opens when the request hands its image to decode()
  const gate = defer();    // the decode the test holds back
  for (const img of imgs(el)) img.decode = () => { reached.resolve(); return gate.promise; };
  await withGlobals({ fetch: routed({ [late.url]: ok }), URL: recording }, async () => {
    const pending = el._show(late, false);
    await reached.promise;
    el.disconnectedCallback();
    gate.resolve();
    await pending;
  });
  assert.equal(made.length, 1);
  assert.deepEqual(revoked, made);
  assert.equal(front(el).length, 0);
  assert.deepEqual(el._urls, [null, null]);
  assert.deepEqual(levels(el), []);
});

test('removal: attached again, a render with the same inputs draws the image again', async () => {
  const el = makeAvatar();
  const shows = []; // one promise per _show() call, so the test can wait for each draw
  const show = el._show;
  el._show = (...args) => { const p = show.apply(el, args); shows.push(p); return p; };
  el.setAttribute('src', 'https://host.example/reattach/avatar.json');
  el.setAttribute('state', 'idle');
  const svg = readFileSync(new URL('../../packages/minimal-l0/disc-idle.svg', import.meta.url));
  await withGlobals({
    fetch: routed({
      'https://host.example/reattach/avatar.json': () => new Response(JSON.stringify(minimal), { status: 200 }),
      'https://host.example/reattach/disc-idle.svg': () => new Response(svg, { status: 200 }),
    }),
    document: { baseURI: 'https://host.example/app/' },
    location: { origin: 'https://host.example' },
  }, async () => {
    el._applySize();
    await el._update();
    await Promise.all(shows);
    assert.equal(shows.length, 1);
    assert.equal(front(el).length, 1);
    el.disconnectedCallback();
    await el._update();
    await Promise.all(shows);
  });
  assert.equal(shows.length, 2);
  assert.equal(front(el).length, 1);
  assert.deepEqual(errors(el), []);
});

test('removal: a render still pending when the element is removed draws nothing, and attached again the element draws', async () => {
  const el = makeAvatar();
  let connected = true;
  Object.defineProperty(el, 'isConnected', { get: () => connected });
  const shows = []; // one promise per _show() call, so the test can wait for each draw
  const show = el._show;
  el._show = (...args) => { const p = show.apply(el, args); shows.push(p); return p; };
  el.setAttribute('src', 'https://host.example/pending/avatar.json');
  el.setAttribute('state', 'idle');
  const svg = readFileSync(new URL('../../packages/minimal-l0/disc-idle.svg', import.meta.url));
  const gate = defer(); // the package fetch the test holds back
  await withGlobals({
    fetch: routed({
      'https://host.example/pending/avatar.json': () => gate.promise.then(() => new Response(JSON.stringify(minimal), { status: 200 })),
      'https://host.example/pending/disc-idle.svg': () => new Response(svg, { status: 200 }),
    }),
    document: { baseURI: 'https://host.example/app/' },
    location: { origin: 'https://host.example' },
  }, async () => {
    el._applySize();
    const pending = el._update(); // waits for the package
    connected = false;
    el.disconnectedCallback();    // removed while the render is pending
    gate.resolve();
    await pending;                // the pending render finishes with the element out of the page
    await Promise.all(shows);
    assert.equal(front(el).length, 0);
    assert.equal(el._renderKey, ''); // nothing was drawn, so nothing is remembered as drawn
    connected = true;
    await el._update();           // attached again
    await Promise.all(shows);
  });
  assert.equal(shows.length, 1);
  assert.equal(front(el).length, 1);
  assert.deepEqual(levels(el), ['disc-idle.svg']);
  assert.deepEqual(errors(el), []);
});

// --- Errors and size -------------------------------------------------------------------------------------------

/** One connected avatar showing the minimal package at 64 px, whose display.minPx is `minPx`. */
const withPackage = async (folder, minPx, fn) => {
  const el = makeAvatar();
  const base = `https://host.example/${folder}/`;
  const svg = readFileSync(new URL('../../packages/minimal-l0/disc-idle.svg', import.meta.url));
  el.setAttribute('src', `${base}avatar.json`);
  el.setAttribute('state', 'idle');
  await withGlobals({
    fetch: routed({
      [`${base}avatar.json`]: () => new Response(JSON.stringify({ ...minimal, display: { minPx } }), { status: 200 }),
      [`${base}disc-idle.svg`]: () => new Response(svg, { status: 200 }),
    }),
    document: { baseURI: 'https://host.example/app/' },
    location: { origin: 'https://host.example' },
  }, () => fn(el));
};

test('errors: an unexpected fault while rendering is reported once as internal, not lost', async () => {
  await withPackage('fault', 16, async (el) => {
    el._applySize();
    el.closest = () => { throw new DOMException('no such luck', 'SyntaxError'); }; // its code is a number
    await el._update();
    await el._update();
    assert.deepEqual(details(el, 'as-error'), [{ code: 'internal', message: 'no such luck' }]);
  });
});

test('errors: a fault while an image is swapped in is reported too', async (t) => {
  await withPackage('swap-fault', 16, async (el) => {
    t.mock.method(URL, 'createObjectURL', () => { throw new TypeError('no room for the image'); });
    el._applySize();
    await el._update();
    for (let i = 0; i < 100 && !errors(el).length; i++) await new Promise((r) => { setTimeout(r, 1); }); // _update() does not wait for the image
    assert.deepEqual(details(el, 'as-error'), [{ code: 'internal', message: 'no room for the image' }]);
  });
});

test('errors: a fault in the emoji fallback is reported too', async () => {
  const el = makeAvatar();
  el._renderEmoji = () => { throw new TypeError('fallback fault'); };
  await el._update(); // no src, so the fallback renders
  assert.deepEqual(errors(el), ['src-refused', 'internal']);
});

test('size: as-below-min fires each time the element becomes smaller than display.minPx', async () => {
  await withPackage('small', 32, async (el) => {
    for (const size of [24, 20, 64, 24]) {
      el.setAttribute('size', size);
      el._applySize();
      await el._update();
    }
    assert.deepEqual(details(el, 'as-below-min'), [24, 24].map((size) => ({ size, minPx: 32, below: 'badge' })));
  });
});

// --- Packages drawn by a renderer module, and PNGs smaller than the element --------------------------------------

/** Renders one made-up package whose files are all `files`, waits for its image, and hands over the element. */
const renderPackage = async (folder, manifest, files, attrs = {}) => {
  const el = makeAvatar();
  const base = `https://host.example/${folder}/`;
  const shows = [];
  const show = el._show;
  el._show = (...args) => { const p = show.apply(el, args); shows.push(p); return p; };
  for (const [k, v] of Object.entries({ src: `${base}avatar.json`, state: 'idle', ...attrs })) el.setAttribute(k, v);
  await withGlobals({
    fetch: routed({
      [`${base}avatar.json`]: () => new Response(JSON.stringify(manifest), { status: 200 }),
      ...Object.fromEntries(Object.entries(files).map(([name, bytes]) => [base + name, () => new Response(bytes, { status: 200 })])),
    }),
    document: { baseURI: 'https://host.example/app/' },
    location: { origin: 'https://host.example' },
  }, async () => {
    el._applySize();
    await el._update();
    await Promise.all(shows);
  });
  return el;
};
const moduleDemo = read('../../examples/module-demo/avatar.json');
const moduleStill = readFileSync(new URL('../../examples/module-demo/idle.svg', import.meta.url));

test('modules: a generator drawn by a module shows its L0 still, in every state, and never fetches the module', async () => {
  for (const state of ['idle', 'working', 'needs-you']) {
    const el = await renderPackage(`module-still-${state}`, moduleDemo, { 'idle.svg': moduleStill }, { state, name: 'Scout' });
    assert.deepEqual(levels(el), ['idle.svg'], state);
    assert.equal(front(el).length, 1, state);
    assert.equal(emoji(el).hidden, true, state);
    assert.deepEqual(details(el, 'as-error'), [{ code: 'module-refused', message: 'renderer modules are not run; showing the L0 still' }], state);
    assert.equal(el._badge.hidden, state !== 'needs-you', state);
  }
});

test('modules: a generator drawn by a module that has no still shows the emoji', async () => {
  const { assets, integrity, ...bare } = moduleDemo;
  const el = await renderPackage('module-bare', bare, {});
  assert.deepEqual(levels(el), [null]);
  assert.equal(front(el).length, 0);
  assert.equal(emoji(el).hidden, false);
  assert.deepEqual(errors(el), ['module-refused']);
});

/** How large the picture and its badge are shown, in px. */
const shownAt = (el) => ['--_shown', '--_badge'].map((k) => Number.parseFloat(el.props.get(k)));
/** A character whose only PNGs are `sizes`, and the files it needs. */
const pngCharacter = (sizes, more = {}) => ({ ...minimal, ...more, assets: { L0: { formats: ['image/png'], files: { idle: 'x-idle.png' }, sizes: { 'image/png': sizes } }, ...more.assets } });

test('image size: a PNG smaller than the element is shown at its own size, with a badge that fits it', async () => {
  for (const state of ['idle', 'needs-you', 'error', 'offline']) {
    const el = await renderPackage(`png-large-${state}`, pngCharacter([64]), { 'x-idle-64.png': PNG }, { size: 300, state });
    assert.equal(front(el).length, 1, state);
    assert.deepEqual(shownAt(el), [64, 23], state);
  }
  // The badge and the pictures share one frame, so the badge sits on the picture and not in the element's corner.
  const el = await renderPackage('png-frame', pngCharacter([64]), { 'x-idle-64.png': PNG }, { size: 300 });
  const frame = nodes(el.shadowRoot).find((n) => n.className === 'frame');
  assert.ok(frame.children.includes(el._badge) && imgs(el).every((img) => nodes(frame).includes(img)));
  const small = await renderPackage('png-small', pngCharacter([64]), { 'x-idle-64.png': PNG }, { size: 48 });
  assert.deepEqual(shownAt(small), [48, 17]);
});

test('image size: the limit still holds when `size` changes, in both directions', async () => {
  const el = await renderPackage('png-resize', pngCharacter([64]), { 'x-idle-64.png': PNG }, { size: 48 });
  for (const [size, shown] of [[300, [64, 23]], [40, [40, 14]], [64, [64, 23]], [2000, [64, 23]]]) {
    el.setAttribute('size', size);
    el._applySize(); // what the element does first when `size` changes; the file stays the same, so no new image loads
    assert.deepEqual(shownAt(el), shown, `size ${size}`);
  }
});

test('image size: a loop is held to the still\'s limit, and a still to the loop\'s', async () => {
  const webp = new Uint8Array([...Buffer.from('RIFF'), 4, 0, 0, 0, ...Buffer.from('WEBP')]);
  const manifest = pngCharacter([64], { levels: ['L0', 'L1'], assets: { L1: { formats: ['image/webp'], files: { idle: 'x-idle.webp' } } } });
  const el = await renderPackage('png-loop', manifest, { 'x-idle-64.png': PNG }, { size: 300 });
  assert.deepEqual(shownAt(el), [64, 23]);
  await withGlobals({ fetch: routed({ [el._loop.url]: () => new Response(webp, { status: 200 }) }) }, () => el._show(el._loop, true));
  assert.equal(levels(el).at(-1), 'x-idle.webp');
  assert.deepEqual(shownAt(el), [64, 23]);
  // A sample's loop is 512 px, so its SVG still stops there too.
  assert.equal(sampleAsset('L1', ['idle'], { size: 800 }, { 'idle-512.webp': 'h' }).cap, 512);
  assert.equal(sampleAsset('L0', ['idle'], { size: 800 }, { 'idle.svg': 'h' }).cap, null);
  assert.equal(sampleAsset('L0', ['idle'], { size: 800 }, { 'idle-512.png': 'h' }).cap, 512);
});

test('image size: the emoji fills the element after a small picture', async () => {
  const el = await renderPackage('png-emoji', pngCharacter([64]), { 'x-idle-64.png': PNG }, { size: 300 });
  el._renderEmoji({ state: 'idle' }, null);
  assert.deepEqual(shownAt(el), [300, 108]);
});

test('errors: a request that never gets an answer is reported as fetch', async () => {
  const el = makeAvatar();
  el.setAttribute('src', 'https://host.example/offline/avatar.json');
  await withGlobals({
    fetch: async () => { throw new TypeError('Failed to fetch'); },
    document: { baseURI: 'https://host.example/app/' },
    location: { origin: 'https://host.example' },
  }, () => el._update());
  assert.deepEqual(errors(el), ['fetch']);
});
