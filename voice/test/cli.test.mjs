import assert from 'node:assert/strict';
import test from 'node:test';
import { chosen, options } from '../../tools/voice/cli.mjs';

test('tools: an option on its own is on, wherever it stands, and never takes the next one as its value', () => {
  assert.deepEqual(options([], ['--check']), { check: true });
  assert.deepEqual(options([], ['--check', '--out', 'dir']), { check: true, out: 'dir' });
  assert.deepEqual(options([], ['--check', 'yes', '--delay', '-20']), { check: 'yes', delay: '-20' });
});

test('tools: a missing value or a stray word stops the script', () => {
  assert.throws(() => options(['out'], []), /--out needs a value/);
  assert.throws(() => options(['out'], ['--out']), /--out needs a value/);
  assert.throws(() => options([], ['check']), /belongs to no option/);
});

test('tools: --only runs what it names, and an unknown name is an error', () => {
  assert.deepEqual(chosen(undefined, ['a', 'b']), ['a', 'b']);
  assert.deepEqual(chosen('b', ['a', 'b']), ['b']);
  assert.throws(() => chosen('a,c', ['a', 'b']), /not c/);
  assert.throws(() => chosen(true, ['a', 'b']), /--only takes a, b/);
});
