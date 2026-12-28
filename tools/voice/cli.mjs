// What the scripts in this folder share: reading their options, and finding Playwright.

import { createRequire } from 'node:module';
import { resolve } from 'node:path';

/** The options after the script's name: `--name value`, or true for a `--name` on its own. Those in `needs` must have a value. */
export function options(needs = [], argv = process.argv.slice(2)) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) throw new Error(`"${argv[i]}" belongs to no option: write --name value`);
    const alone = argv[i + 1] === undefined || argv[i + 1].startsWith('--');
    args[argv[i].slice(2)] = alone ? true : argv[++i];
  }
  for (const name of needs) if (typeof args[name] !== 'string') throw new Error(`--${name} needs a value`);
  return args;
}

/** Which of `names` to run: all of them, or the ones `--only a,b` lists. An unknown name is an error, so a typo never passes. */
export function chosen(only, names) {
  if (only === undefined) return names;
  const picked = String(only).split(','), unknown = picked.filter((name) => !names.includes(name));
  if (unknown.length) throw new Error(`--only takes ${names.join(', ')}; not ${unknown.join(', ')}`);
  return picked;
}

/** Playwright, from the playwright-core folder that --playwright names. */
export const playwright = (args) => createRequire(import.meta.url)(resolve(args.playwright));
