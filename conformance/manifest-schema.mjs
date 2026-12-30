// The manifest schema and the motion registry, which the package rules are read from.
// cli/build.mjs puts the two documents in place of this file when it makes the checker's one file.
import { readFileSync } from 'node:fs';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
export const schema = read('../schema/0.1/avatar.json');
export const motion = read('../registry/motion.json');
