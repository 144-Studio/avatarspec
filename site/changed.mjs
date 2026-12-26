// Lists every file that differs between two builds of the site, browser scripts first, and fails if any does.
// Usage: node site/changed.mjs <one build> <another>
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const [one, other] = process.argv.slice(2);
if (!one || !other) {
  console.error('usage: node site/changed.mjs <one build> <another>');
  process.exit(2);
}
const filesIn = (dir) => new Set(readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => !e.isDirectory()).map((e) => relative(dir, join(e.parentPath, e.name))));
const [a, b] = [filesIn(one), filesIn(other)];
if (!a.size || !b.size) {
  console.error('changed: a build is empty');
  process.exit(2);
}
const changes = [...new Set([...a, ...b])].sort().flatMap((f) => {
  if (!b.has(f)) return [`removed  ${f}`];
  if (!a.has(f)) return [`added    ${f}`];
  return readFileSync(join(one, f)).equals(readFileSync(join(other, f))) ? [] : [`changed  ${f}`];
});
const isScript = (line) => /\.m?js$/.test(line);
const scripts = changes.filter(isScript);
if (scripts.length) console.log(['Browser scripts:', ...scripts].join('\n'));
if (changes.length > scripts.length) console.log(['Other files:', ...changes.filter((l) => !isScript(l))].join('\n'));
console.log(`changed: ${changes.length} of ${new Set([...a, ...b]).size} files, ${scripts.length} of them scripts`);
if (changes.length) process.exitCode = 1;
