// Runs the Avatar Spec resolver test vectors. Usage: node resolver/test.mjs
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { resolve } from './resolver.mjs';

const here = dirname(fileURLToPath(import.meta.url));

function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (typeof a !== 'object') return false;
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  if (ka.length !== kb.length || ka.some((k, i) => k !== kb[i])) return false;
  return ka.every((k) => deepEqual(a[k], b[k]));
}

function subsetMatch(expected, actual, path, problems) {
  for (const key of Object.keys(expected)) {
    const want = expected[key];
    // Own properties only: a key that is merely reachable through the prototype (e.g. "__proto__") must not match.
    const got = actual !== undefined && actual !== null && Object.prototype.hasOwnProperty.call(actual, key) ? actual[key] : undefined;
    if (want !== null && typeof want === 'object' && !Array.isArray(want)) {
      if (got === undefined || got === null || typeof got !== 'object') { problems.push(`${path}${key}: expected object, got ${JSON.stringify(got)}`); continue; }
      if (!deepEqual(want, got)) problems.push(`${path}${key}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
    } else if (!deepEqual(want, got)) {
      problems.push(`${path}${key}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
    }
  }
}

/** What a resolver gets wrong on one vector: an empty list when it passes. */
export function vectorProblems(v, resolver = resolve) {
  const problems = [];
  const result = resolver(v.claims, { now: v.now, ...(v.options || {}) });
  subsetMatch(v.expect.expression || {}, result.expression, 'expression.', problems);
  if (v.expect.suppressedMood) subsetMatch(v.expect.suppressedMood, result.suppressedMood, 'suppressedMood.', problems);
  if (v.expect.sessions) subsetMatch(v.expect.sessions, result.sessions, 'sessions.', problems);
  if (typeof v.expect.warnings === 'number' && result.warnings.length !== v.expect.warnings) {
    problems.push(`warnings: expected ${v.expect.warnings}, got ${result.warnings.length} (${result.warnings.join('; ')})`);
  }
  for (const key of v.expect.absent || []) {
    if (Object.prototype.hasOwnProperty.call(result.expression, key)) problems.push(`expression.${key}: expected absent, got ${JSON.stringify(result.expression[key])}`);
  }
  return problems;
}

function run() {
  const { vectors } = JSON.parse(readFileSync(join(here, 'vectors.json'), 'utf8'));
  let failed = 0;
  for (const v of vectors) {
    const problems = vectorProblems(v);
    if (problems.length) {
      failed += 1;
      console.log(`FAIL  ${v.name}`);
      for (const p of problems) console.log(`      ${p}`);
    } else {
      console.log(`ok    ${v.name}`);
    }
  }
  console.log(`\n${vectors.length - failed} of ${vectors.length} vectors pass`);
  process.exit(failed ? 1 : 0);
}

// Run only when started directly: conformance/run.mjs imports vectorProblems.
function runDirectly() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (runDirectly()) run();
