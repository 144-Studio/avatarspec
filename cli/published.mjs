// Checks that no published version of cli/avatar.mjs changed: every line of cli/versions.json at the given commit is
// still here, with the same hash. CI runs it against main.
// Usage: node cli/published.mjs <commit>
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** The versions that are gone or have another hash now. */
export const changedVersions = (before, now) => Object.keys(before).filter((v) => !Object.hasOwn(now, v) || now[v] !== before[v]);

if (import.meta.main) {
  const ROOT = dirname(import.meta.dirname), ref = process.argv[2] ?? '';
  const git = (...args) => spawnSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' });
  const fail = (message) => { console.error(`cli/published: ${message}`); process.exit(1); };
  const commit = git('rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`).stdout.trim();
  if (!commit) fail(`there is no commit ${JSON.stringify(ref)} to compare with`);
  const FILE = 'cli/versions.json';
  const there = git('ls-tree', '--name-only', commit, '--', FILE);
  if (there.status !== 0) fail(`cannot read ${commit}`);
  if (there.stdout.trim() === '') console.log('no version was published before');
  else {
    const shown = git('show', `${commit}:${FILE}`);
    if (shown.status !== 0) fail(`cannot read ${FILE} at ${commit}`);
    const before = JSON.parse(shown.stdout), changed = changedVersions(before, JSON.parse(readFileSync(join(ROOT, FILE), 'utf8')));
    if (changed.length) fail(`published versions may not change: ${changed.join(', ')}. Put their lines in ${FILE} back, raise VERSION in cli/src/main.mjs and build again.`);
    console.log(`${Object.keys(before).length} published versions unchanged`);
  }
}
