// The one-file build (dist/as-talk.js, for other people's pages) must match the source.
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('dist: the committed build is up to date with voice/', () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('../../tools/voice/build.mjs', import.meta.url)), '--check'], { stdio: 'pipe' });
});
