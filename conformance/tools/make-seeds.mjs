// Regenerates conformance/seeds.json byte-identically: the 1,000 test seeds of SPEC.md §7.3 rule (a) and §9.1.
// Usage, from the repository root: node conformance/tools/make-seeds.mjs
// Zero dependencies: Node 22 built-ins only. conformance/run.mjs imports seedsText() to check the file.
import { createHash } from 'node:crypto';
import { realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PREFIX = 'avatarspec-conformance-0.1:';
const COUNT = 1000;
const HEX = 16;

const COMMENT =
  'The 1,000 test seeds of the Avatar Spec conformance suite (SPEC.md §7.3 rule (a), §9.1). ' +
  'Seed i, for i = 0 to 999 in this order, is the first 16 characters of the lowercase hexadecimal SHA-256 digest ' +
  'of the UTF-8 string "avatarspec-conformance-0.1:" followed by i in decimal with no padding. ' +
  'The first 16 seeds are the sample seeds of the cases judged by eye. ' +
  'Regenerate byte-identically with node conformance/tools/make-seeds.mjs; node conformance/run.mjs checks it.';

/** Seed i: the first 16 hex characters of sha256("avatarspec-conformance-0.1:" + i). */
export function seed(i) {
  return createHash('sha256').update(PREFIX + String(i), 'utf8').digest('hex').slice(0, HEX);
}

/** The exact text of seeds.json: two-space JSON, one seed per line, a final newline. */
export function seedsText() {
  const seeds = Array.from({ length: COUNT }, (_, i) => seed(i));
  return JSON.stringify({ $comment: COMMENT, seeds }, null, 2) + '\n';
}

// Write only when run directly, never when imported.
function runDirectly() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(import.meta.filename);
  } catch {
    return false;
  }
}

if (runDirectly()) {
  writeFileSync(join(import.meta.dirname, '..', 'seeds.json'), seedsText());
  console.log(`wrote conformance/seeds.json: ${COUNT} seeds`);
}
