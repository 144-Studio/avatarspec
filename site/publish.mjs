// Builds the whole site the same way everywhere, and checks that it is the one this commit says it is.
//
//   node site/publish.mjs install   both installs, without running the packages' own scripts
//   node site/publish.mjs build     builds the site into site/dist, then checks it
//   node site/publish.mjs record    builds it, then writes the two files the check reads
//   node site/publish.mjs check     only the check, on the site/dist that is there
//
// The check reads vercel.json at the root of the repository, which holds the addresses and headers the site is served
// with, and site/published.sha256, one hash over every file of the site. A change to the site changes the second file
// and sometimes the first, so run `record` and commit both.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NEXT = ['--prefix', 'site/next'];
const INSTALL = [['ci', '--ignore-scripts'], ['ci', '--ignore-scripts', ...NEXT]];
const BUILD = [['audit', 'signatures', ...NEXT], ['run', 'build:site'], ['run', 'build', ...NEXT], ['run', 'compare', ...NEXT], ['run', 'join:site']];

// What the root vercel.json takes from the built one, and what only it has. Any other key fails the check, except the
// two that Vercel's own upload adds.
const SERVED = ['cleanUrls', 'trailingSlash', 'redirects', 'headers'];
const ADDED_BY_HOST = ['name', 'version'];
const SETTINGS = {
  framework: null,
  installCommand: 'node site/publish.mjs install',
  buildCommand: 'node site/publish.mjs build',
  outputDirectory: 'site/dist',
  git: { deploymentEnabled: { '**': false, main: true } },
};

/** The root vercel.json that belongs to a built one. */
export const rootConfig = (built) => ({ $schema: built.$schema, ...SETTINGS, ...Object.fromEntries(SERVED.map((k) => [k, built[k]])) });

/** Every file under `dir`, one `sha256  path` line each, in byte order of the paths. */
export function listOf(dir) {
  return readdirSync(dir, { recursive: true }).map((f) => String(f).split('\\').join('/')).filter((f) => statSync(join(dir, f)).isFile())
    .sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
    .map((f) => `${sha256(readFileSync(join(dir, f)))}  ${f}\n`).join('');
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
/** The text of site/published.sha256 for a list of files. */
export const recordOf = (list) => `${sha256(list)}  ${list.split('\n').length - 1} files\n`;

/** One line for each file, but for `packages/`, which has most of them, one line for each package. */
export function shortList(list) {
  const packages = new Map(), out = [];
  for (const line of list.split('\n').filter(Boolean)) {
    const name = line.slice(line.indexOf('  ') + 2).match(/^packages\/[^/]+(?=\/)/)?.[0];
    if (name) packages.set(name, `${packages.get(name) ?? ''}${line}\n`);
    else out.push(line);
  }
  return [...out, ...[...packages].map(([name, lines]) => `${recordOf(lines).trim()} in ${name}/`)].join('\n');
}

/** What is wrong with a build, given the two committed files. `onHost` is true while Vercel builds it. */
export function publishProblems({ root, built, list, recorded, onHost = false }) {
  const wanted = rootConfig(built), keys = new Set([...Object.keys(wanted), ...Object.keys(root)]);
  if (onHost) for (const k of ADDED_BY_HOST) keys.delete(k);
  const problems = [...keys].filter((k) => !Object.hasOwn(root, k) || !isDeepStrictEqual(root[k], wanted[k])).map((k) => `vercel.json: "${k}" is not what the build made`);
  if (recordOf(list) !== recorded) problems.push(`the site's files: built ${recordOf(list).trim()}, recorded ${recorded.trim()}`);
  return problems;
}

const FILES = { config: join(ROOT, 'vercel.json'), record: join(ROOT, 'site', 'published.sha256'), dist: join(ROOT, 'site', 'dist') };
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));

function run(commands) {
  for (const args of commands) {
    console.log(`\n== npm ${args.join(' ')}`);
    execFileSync('npm', args, { cwd: ROOT, stdio: 'inherit' });
  }
}

function check() {
  const list = listOf(FILES.dist), root = json(FILES.config);
  console.log(`publish: vercel.json has ${Object.keys(root).join(', ')}`); // the host can add keys of its own
  const problems = publishProblems({ root, built: json(join(FILES.dist, 'vercel.json')), list, recorded: readFileSync(FILES.record, 'utf8'), onHost: process.env.VERCEL === '1' });
  if (!problems.length) return console.log(`publish: the site is the recorded one, ${recordOf(list).trim()}`);
  // The list is here so it can be compared with that of a build that passes.
  console.error(`${shortList(list)}\n\npublish: this is not the recorded site\n${problems.map((p) => `  ${p}`).join('\n')}\nIf the change is meant, run \`npm run site:record\` and commit vercel.json and site/published.sha256.`);
  process.exitCode = 1; // not exit(), which can cut off the text above when it goes to a pipe
}

function record() {
  writeFileSync(FILES.config, `${JSON.stringify(rootConfig(json(join(FILES.dist, 'vercel.json'))), null, 2)}\n`);
  writeFileSync(FILES.record, recordOf(listOf(FILES.dist)));
}

const JOBS = { install: () => run(INSTALL), build: () => { run(BUILD); check(); }, record: () => { run(BUILD); record(); check(); }, check };
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const job = process.argv[2];
  if (!Object.hasOwn(JOBS, job ?? '')) { console.error(`usage: node site/publish.mjs ${Object.keys(JOBS).join(' | ')}`); process.exit(2); }
  JOBS[job]();
}
