// The checker's own schema check gives the same answer as ajv, a full JSON Schema validator, on every sample manifest
// and on many small changes to each.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { schema } from '../../conformance/manifest-schema.mjs';
import { shapeProblems } from '../src/shape.mjs';

const ROOT = join(import.meta.dirname, '../..');
const ajv = new Ajv2020({ strict: false });
addFormats(ajv);
const valid = ajv.compile(schema);
const under = (dir) => readdirSync(join(ROOT, dir), { recursive: true }).map(String).filter((f) => f.endsWith('avatar.json') && !f.includes('node_modules')).map((f) => join(ROOT, dir, f));
const manifests = [...under('examples'), ...under('packages')].map((f) => JSON.parse(readFileSync(f, 'utf8')));

/** The manifest without most of its hashes, which are all alike. */
const small = (m) => (m.integrity ? { ...m, integrity: Object.fromEntries(Object.entries(m.integrity).slice(0, 2)) } : m);
const VALUES = [null, true, 0, -1, 1.5, 100000, '', 'x', 'a b', '../x', 'needs_you', 'image/png', 'L0', 'instance', 'generator', 'module', 'id', '0.1', 'sha256-AA==', '#F2C14E', 'x'.repeat(2001), [], ['x'], ['L0'], ['L0', 'L2'], ['L0', 'L0'], [null], {}, { x: 'x' }, { seed: 1 }];
/** Each way to change one member: take it out, put another value there, or add a member with an odd name. */
function* changes(value, put) {
  for (const v of VALUES) yield put(v);
  if (Array.isArray(value)) {
    for (const [i, x] of value.slice(0, 2).entries()) yield* changes(x, (v) => put(value.with(i, v)));
  } else if (value && typeof value === 'object') {
    for (const k of ['needs_you', 'acme:dancing', 'extra', 'a b']) for (const v of ['a.png', { x: 1 }]) yield put({ ...value, [k]: v });
    const members = Object.entries(value);
    const alike = members.length > 4 && members.every(([, x]) => typeof x === 'string'); // labels, files and the like
    for (const [k, x] of alike ? members.slice(0, 3) : members) {
      const { [k]: _, ...rest } = value;
      yield put(rest);
      yield* changes(x, (v) => put({ ...value, [k]: v }));
    }
  }
}

test('every sample manifest: the same answer as ajv, which is yes', () => {
  assert.ok(manifests.length > 30);
  for (const m of manifests) { assert.ok(valid(m), m.id); assert.deepEqual(shapeProblems(schema, m), [], m.id); }
});

test('thousands of changed manifests: the same answer as ajv', () => {
  // One manifest of each make-up: samples that differ only in their values would repeat the same cases.
  const kinds = new Map(manifests.map((m) => [JSON.stringify([m.kind, m.levels, Object.keys(m).sort(), m.renderer?.type]), m]));
  let tried = 0, refused = 0;
  for (const m of kinds.values()) for (const changed of changes(small(m), (v) => v)) {
    const wanted = valid(changed), problems = shapeProblems(schema, changed);
    tried += 1;
    if (!wanted) refused += 1;
    if ((problems.length === 0) !== wanted) assert.fail(`ajv says ${wanted ? 'valid' : JSON.stringify(valid.errors)}, the checker ${JSON.stringify(problems)}\n${JSON.stringify(changed).slice(0, 1500)}`);
    for (const p of problems) assert.ok(Array.isArray(p.path) && p.problem && p.expected && p.fix, JSON.stringify(p));
  }
  assert.ok(tried > 5000 && refused > 2000, `${tried} tried, ${refused} refused`);
});

test('a schema keyword it does not know is an error, not a pass', () => {
  assert.throws(() => shapeProblems({ type: 'string', contentEncoding: 'x' }, 'a'), /does not know/);
});
