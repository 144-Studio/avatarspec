// Fails the build if a record in the built search index would show as anything but text.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { recordsOf, searchProblems } from './lib/search-check.ts';

const records = recordsOf(JSON.parse(readFileSync(join(import.meta.dirname, 'out/search.json'), 'utf8')));
const problems = records.length ? searchProblems(records) : ['the index is empty'];
for (const p of problems) console.error(`search: ${p}`);
if (problems.length) process.exitCode = 1;
else console.log(`search: ${records.length} records, all plain text`);
