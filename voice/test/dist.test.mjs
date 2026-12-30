// The one-file build (dist/as-talk.js, for other people's pages) must match the source.
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('dist: the committed build is up to date with voice/', () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('../../tools/voice/build.mjs', import.meta.url)), '--check'], { stdio: 'pipe' });
});

test("only outputDelay() asks how late the speakers are: before 164, the question can freeze Firefox on Linux", () => {
  const code = ['*.js', '*.mjs', '*.cjs', '*.ts', '*.tsx', '*.jsx', '*.html', ':!*.test.mjs'];
  const found = execFileSync('git', ['grep', '-lE', 'outputLatency|baseLatency|getOutputTimestamp', '--', ...code], { cwd: fileURLToPath(new URL('../..', import.meta.url)), encoding: 'utf8' });
  assert.deepEqual(found.trim().split('\n'), ['voice/dist/as-talk.js', 'voice/sound.js']);
});
