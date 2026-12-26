// The single-file build (dist/as-avatar.js, published to npm) must match the source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as source from '../as-avatar.js';
import * as dist from '../dist/as-avatar.js';

test('dist: the committed build is up to date with the component and the resolver', () => {
  const script = fileURLToPath(new URL('../../tools/build-component.mjs', import.meta.url));
  execFileSync(process.execPath, [script, '--check'], { stdio: 'pipe' });
});

test('dist: same exports as the source, and the same pure results', () => {
  assert.deepEqual(Object.keys(dist).sort(), Object.keys(source).sort());
  assert.equal(dist.VERSION, source.VERSION);
  assert.deepEqual(dist.HOST_MOVES, source.HOST_MOVES);
  const expr = { state: 'needs-you', attention: 'approval', mood: null, event: null };
  assert.deepEqual(dist.badgeFor(expr, 'needs-you'), source.badgeFor(expr, 'needs-you'));
  assert.equal(dist.fnv1a('scout'), source.fnv1a('scout'));
});
