// Lists the files of the people's package with their sizes and SHA-256, in demo/worlds/people/files.json. Run it after
// pack-people.mjs and stills.mjs.
//   node tools/worlds/list-people.mjs           writes the list
//   node tools/worlds/list-people.mjs --check   fails if a file is missing, changed or not listed

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PEOPLE = fileURLToPath(new URL('../../demo/worlds/people/', import.meta.url));
const OWN = ['README.md', 'files.json', 'package.json', '.DS_Store'];

/** Every file of the package besides its own description: { path: { bytes, sha256 } }. */
export function filesIn(dir = PEOPLE) {
  const paths = readdirSync(dir, { recursive: true }).filter((p) => statSync(join(dir, p)).isFile()).map((p) => p.split('\\').join('/'));
  return Object.fromEntries(paths.filter((p) => !OWN.includes(p)).sort().map((p) => {
    const data = readFileSync(join(dir, p));
    return [p, { bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') }];
  }));
}

export const listed = () => JSON.parse(readFileSync(join(PEOPLE, 'files.json'), 'utf8')).files;

/** What is wrong with the package on disk, in words. */
export function problems(have = filesIn(), want = listed()) {
  return [...new Set([...Object.keys(have), ...Object.keys(want)])].flatMap((p) => {
    if (!want[p]) return [`${p}: not listed`];
    if (!have[p]) return [`${p}: missing`];
    return have[p].sha256 === want[p].sha256 ? [] : [`${p}: changed`];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const found = problems();
    for (const p of found) console.error(p);
    process.exitCode = found.length ? 1 : 0;
  } else {
    const files = filesIn();
    writeFileSync(join(PEOPLE, 'files.json'), `${JSON.stringify({ license: 'MIT', copyright: 'Copyright (c) 2020 Microsoft', files }, null, 2)}\n`);
    console.log(`${Object.keys(files).length} files, ${(Object.values(files).reduce((n, f) => n + f.bytes, 0) / 1048576).toFixed(1)} MB`);
  }
}
