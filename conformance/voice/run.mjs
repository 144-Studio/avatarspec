#!/usr/bin/env node
// Voice conformance runner (draft). Gives a voice player the files and messages in vectors.json and compares what it
// says with the answers there (VOICE.md §12). Needs Node 22 and nothing else, reads the repository and writes nothing.
// Prints one line per vector, a summary, and exits 1 on any failure.
//
//   node conformance/voice/run.mjs [--player <path to a module like player.mjs>] [--only good,bad,live,addresses,sets,unknown]

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url)), args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const player = await import(pathToFileURL(resolve(args.player ?? join(here, 'player.mjs'))).href);
const vectors = JSON.parse(readFileSync(join(here, 'vectors.json'), 'utf8'));
const GROUPS = ['good', 'bad', 'live', 'addresses', 'sets', 'unknown'], only = args.only?.split(',') ?? GROUPS;
const refused = only.filter((name) => !GROUPS.includes(name));
if (refused.length) { console.error(`--only takes ${GROUPS.join(', ')}, not ${refused.join(', ')}`); process.exit(2); }

let oks = 0, fails = 0;
/** Runs one vector. `run` returns a list of what went wrong. */
function vector(id, run) {
  let problems;
  try { problems = run(); } catch (e) { problems = [`it threw: ${e.message}`]; }
  if (problems.length) fails++; else oks++;
  console.log(problems.length ? `FAIL  ${id}: ${problems.join('; ')}` : `ok    ${id}`);
}
const say = (x) => JSON.stringify(x) ?? 'nothing';
const same = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 0.001 : isDeepStrictEqual(a, b));
const compare = (session, checks) => checks.flatMap(({ agent, ms, expect }) => {
  const got = session.at(agent, ms);
  return Object.entries(expect).filter(([k, v]) => !same(got[k], v)).map(([k, v]) => `${agent} at ${ms}: ${k} is ${say(got[k])}, expected ${say(v)}`);
});
const read = (v) => readFileSync(join(here, v.file), 'utf8');

if (only.includes('good')) for (const v of vectors.good) vector(`good/${v.id}`, () => compare(player.openFile(read(v)), v.checks));
if (only.includes('bad')) for (const v of vectors.bad) vector(`bad/${v.id}`, () => { try { player.openFile(read(v)); } catch { return []; } return ['the file was accepted']; });
if (only.includes('live')) for (const v of vectors.live) vector(`live/${v.id}`, () => {
  const session = player.openLive();
  const taken = v.messages.flatMap(({ message, used, why }, i) => { const got = session.take(message); return got === used ? [] : [`message ${i} was ${got ? 'used' : 'ignored'}${why ? ` (${why})` : ''}`]; });
  return [...taken, ...compare(session, v.checks)];
});
if (only.includes('addresses')) for (const v of vectors.addresses) vector(`address/${JSON.stringify(v.audio)} (${v.why})`, () => { const got = player.address(v.audio, v.file, v.allow); return got === v.result ? [] : [`gave ${say(got)}, expected ${say(v.result)}`]; });
if (only.includes('sets')) for (const [set, map] of Object.entries(vectors.sets)) vector(`set/${set}`, () => Object.entries(map).filter(([viseme, shape]) => !isDeepStrictEqual(player.reduce(set, viseme), shape)).map(([viseme, shape]) => `${viseme} is ${say(player.reduce(set, viseme))}, expected ${say(shape)}`));
if (only.includes('unknown')) for (const v of vectors.unknown) vector(`unknown/${v.id}`, () => { const got = player.played(v.set, v.pictures); return got === v.played ? [] : [`it plays ${say(got)}, expected ${say(v.played)}`]; });

console.log(`\nVoice vectors: ${oks} ok, ${fails} failed`);
process.exit(fails ? 1 : 0);
