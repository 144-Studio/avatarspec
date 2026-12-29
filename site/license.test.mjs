import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rights } from './gallery/license.mjs';

const { licenses, rights: say } = JSON.parse(readFileSync(new URL('./gallery/words.json', import.meta.url), 'utf8'));
const CC0 = 'CC0-1.0';
const BY = 'CC-BY-4.0';
const step = (license, ...names) => ({ by: names.map((name) => ({ name })), license });
const of = (own, ...steps) => rights({ steps }, own, licenses, say);

test('every step CC0: free, no credit', () => assert.equal(of(CC0, step(CC0, 'A'), step(CC0, 'B')), 'Free to use, change and sell. No credit needed.'));

test('a step asks for credit: everybody it names, once', () => {
  assert.equal(of(BY, step(CC0, 'A'), step(BY, 'B', 'C'), step(BY, 'C')), 'Free to use, change and sell. Credit B and C.');
  assert.match(of(BY, step(BY, 'A', 'B', 'C')), /Credit A, B and C\.$/);
  assert.match(of(BY, step(BY, "$& $'")), /Credit \$& \$'\.$/);
});

test('a step not known, or left out: no promise, even with credit elsewhere', () => {
  for (const l of [null, undefined]) assert.equal(of(BY, step(l, 'A'), step(BY, 'B')), say.unknown);
  assert.equal(of(CC0, step(null, 'A')), say.unknown);
});

test('the history and the license do not agree: stop', () => {
  assert.throws(() => of(CC0, step(BY, 'A'), step(CC0, 'B')), /asks for credit/);
  assert.throws(() => of(CC0, step(null, 'A'), step(BY, 'B'), step(CC0, 'C')), /asks for credit/);
  assert.throws(() => of(CC0, step(BY, 'A')), /its last step says/);
});

test('a license nobody wrote a sentence for: stop', () => {
  assert.throws(() => of(CC0, step('CC-BY-NC-4.0', 'A'), step(CC0, 'B')), /no sentence for CC-BY-NC/);
  assert.throws(() => of('MIT', step('MIT', 'A')), /no sentence for MIT/);
  assert.throws(() => of('constructor', step('constructor', 'A')), /no sentence for constructor/);
});
