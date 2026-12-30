// The only code here that writes files. It never writes through a symbolic link or outside the folder it is given.
import { randomBytes } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, mkdtempSync, openSync, renameSync, rmSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { safePath } from '../../conformance/rules.mjs';

/** Writes a file at a safe relative path in `root`: a new file beside it first, then renamed into place. */
export function writeInto(root, rel, bytes) {
  if (!safePath(root, rel)) throw new Error(`not a safe path: ${JSON.stringify(rel)}`);
  const parts = rel.split('/');
  for (let i = 0; i < parts.length; i++) {
    const dir = join(root, ...parts.slice(0, i));
    if (!lstatSync(dir).isDirectory()) throw new Error(`not a real folder: ${JSON.stringify(parts.slice(0, i).join('/'))}`);
  }
  const folder = join(root, ...parts.slice(0, -1));
  const draft = join(folder, `.avatar-${randomBytes(8).toString('hex')}.tmp`);
  const fd = openSync(draft, 'wx', 0o644); // fails if the name is taken, by a link too
  try {
    try { for (let at = 0; at < bytes.length;) at += writeSync(fd, bytes, at); } finally { closeSync(fd); }
    renameSync(draft, join(folder, parts.at(-1))); // replaces a link itself, never the file it points to
  } catch (e) { rmSync(draft, { force: true }); throw e; }
}

/** Makes a folder that doesn't exist yet. Throws EEXIST when anything has that name, a link too. */
export const makeFolder = (path) => mkdirSync(path);
/** A new, empty folder in the computer's own place for temporary files. */
export const temporaryFolder = (prefix) => mkdtempSync(join(tmpdir(), prefix));
export const removeTemporary = (path) => rmSync(path, { recursive: true, force: true });
