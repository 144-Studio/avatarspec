// The only code here that starts another program: rsvg-convert, which turns an SVG into a PNG. The SVG goes in as the
// exact bytes that were checked, through standard input, from an empty folder and without a shell.
import { spawnSync } from 'node:child_process';
import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { delimiter, isAbsolute, join, relative, sep } from 'node:path';
import { rasterFacts } from '../../conformance/rules.mjs';
import { removeTemporary, temporaryFolder } from './disk.mjs';

const CONVERTER = 'rsvg-convert';
export const GET_CONVERTER = 'Ask the person you work for before installing it. On a Mac with Homebrew: brew install librsvg. On Debian or Ubuntu: sudo apt install librsvg2-bin.';
const TIME_LIMIT = 10_000; // ms for one picture
const WHOLE_LIMIT = 120_000; // ms for every picture of one run
// The first fixed release of each version line with a known memory bug. Every line after 2.63 has the fix.
const FIXED = { 57: 5, 60: 3, 61: 5, 62: 4, 63: 2 };

/** The converter's full path from PATH, never from inside the avatar's folder, or null. */
export function findConverter(root, path = process.env.PATH ?? '') {
  for (const dir of path.split(delimiter)) {
    if (!isAbsolute(dir)) continue;
    try {
      const file = realpathSync(join(dir, process.platform === 'win32' ? `${CONVERTER}.exe` : CONVERTER));
      const back = relative(root, file);
      const inside = back !== '..' && !back.startsWith(`..${sep}`) && !isAbsolute(back);
      if (inside || !statSync(file).isFile()) continue;
      accessSync(file, constants.X_OK);
      return file;
    } catch { /* not in this folder */ }
  }
  return null;
}

/** Whether a version such as "2.62.3" has the known memory bug. Unknown counts as fine: this only adds a note. */
export function isOldConverter(version) {
  const [, major, minor, patch] = (/(\d+)\.(\d+)\.(\d+)/.exec(version) ?? []).map(Number);
  if (major !== 2) return false;
  return minor <= 63 && !(patch >= FIXED[minor]);
}

/** Starts the converter's work: { toPng(svgBytes, width, height), old, close }. After `whole` ms, toPng throws OutOfTime. */
export function startConverter(file, whole = WHOLE_LIMIT) {
  const end = performance.now() + whole;
  const cwd = temporaryFolder('avatar-convert-');
  const call = (args, input, timeout = TIME_LIMIT) => spawnSync(file, args, { input, cwd, shell: false, timeout, killSignal: 'SIGKILL', maxBuffer: 32 * 1024 * 1024, windowsHide: true });
  return {
    old: isOldConverter(String(call(['--version'], '').stdout ?? '')),
    toPng(svg, width, height = width) {
      const left = Math.floor(end - performance.now());
      if (left <= 0) throw new OutOfTime();
      const r = call(['--format', 'png', '--width', String(width), '--height', String(height)], svg, Math.min(TIME_LIMIT, left));
      if (r.error?.code === 'ETIMEDOUT' && left < TIME_LIMIT) throw new OutOfTime();
      if (r.error?.code === 'ETIMEDOUT') throw new ConvertError(`took longer than ${TIME_LIMIT / 1000} seconds to draw`);
      const facts = r.status === 0 ? rasterFacts(r.stdout) : null;
      if (facts?.kind !== 'png' || facts.width !== width || facts.height !== height) throw new ConvertError(`can’t be drawn by ${CONVERTER}`);
      return r.stdout;
    },
    close: () => removeTemporary(cwd),
  };
}
export class ConvertError extends Error {}
export class OutOfTime extends ConvertError { constructor() { super(`took longer than ${WHOLE_LIMIT / 60_000} minutes in all`); } }
