#!/usr/bin/env node
// Stream-adapter conformance runner (proposed). Feeds each vector's fixture to the named adapter and checks the
// sequence of distinct resolved states against the vector. Needs Node 22 and nothing else; reads the repository
// and writes nothing. Prints one line per vector, a summary, and exits 1 on any failure.
//
//   node conformance/streams/run.mjs [--adapters <path to an adapters index.mjs>] [--vectors <path>]
//
// The adapters default to the path named in vectors.json. An implementer checks their own adapter by pointing
// --adapters at a module that exports ADAPTERS = { name: (emit) => ({ feed, onPermissionRequest?, ... }) }.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const args = Object.fromEntries(process.argv.slice(2).map((a, i, all) => a.startsWith('--') ? [a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true'] : []).filter(Boolean));

const vectorsFile = path.resolve(root, args.vectors ?? 'conformance/streams/vectors.json');
const spec = JSON.parse(await readFile(vectorsFile, 'utf8'));
const adaptersPath = path.resolve(root, args.adapters ?? spec.adapters);
const { ADAPTERS } = await import(pathToFileURL(adaptersPath).href);

const HOST = {
  permissionRequest: (a, ev) => a.onPermissionRequest?.(ev.tool),
  permissionResolved: (a, ev) => a.onPermissionResolved?.(ev.allowed !== false),
  question: (a, ev) => a.onQuestion?.(ev.kind),
  completed: (a, ev) => a.onCompleted?.(Array.from({ length: Number(ev.interruptions ?? 0) }, (_, i) => i)),
  resumed: (a, ev) => a.onResumed?.(ev.approved !== false),
  error: (a, ev) => a.onError?.({ name: ev.name ?? 'Error' }),
  approvalResolved: (a) => a.onApprovalResolved?.(),
};

function distinct(claims) {
  const out = [];
  for (const c of claims) {
    if (!c.state) continue;
    const k = c.state + (c.attention ? `/${c.attention}` : '') + (c.cause ? `/${c.cause}` : '');
    if (out[out.length - 1] !== k) out.push(k);
  }
  return out;
}

let fails = 0, oks = 0;
for (const v of spec.vectors) {
  const problems = [];
  try {
    const factory = ADAPTERS[v.adapter];
    if (!factory) throw new Error(`no adapter named ${v.adapter}`);
    const claims = [];
    const adapter = factory((c) => claims.push(c));
    const lines = (await readFile(path.resolve(root, v.fixture), 'utf8')).split('\n').filter((l) => l.trim());
    for (const line of lines) {
      const ev = JSON.parse(line);
      if ('__wait' in ev) continue;
      if ('__host' in ev) { if (!HOST[ev.__host]) throw new Error(`unknown host call ${ev.__host}`); HOST[ev.__host](adapter, ev); continue; }
      adapter.feed(ev);
    }
    const states = distinct(claims);
    if (v.expected && JSON.stringify(states) !== JSON.stringify(v.expected)) problems.push(`states ${states.join(' → ')} ≠ expected ${v.expected.join(' → ')}`);
    if (v.first && states[0] !== v.first) problems.push(`first state ${states[0]} ≠ ${v.first}`);
    if (v.last && states.at(-1) !== v.last) problems.push(`last state ${states.at(-1)} ≠ ${v.last}`);
    for (const s of v.contains ?? []) if (!states.includes(s)) problems.push(`missing ${s}`);
    for (const s of v.never ?? []) if (states.some((x) => x === s || x.startsWith(s + '/'))) problems.push(`must never claim ${s}`);
    for (const e of v.events ?? []) if (!claims.some((c) => c.event === e.event && (!e.target || c.target === e.target))) problems.push(`missing event ${e.event}${e.target ? ' → ' + e.target : ''}`);
  } catch (err) {
    problems.push(String(err.message));
  }
  if (problems.length) { fails++; console.log(`FAIL  ${v.id}: ${problems.join('; ')}`); }
  else { oks++; console.log(`ok    ${v.id}`); }
}
console.log(`\nStream vectors: ${oks} ok, ${fails} failed`);
process.exit(fails ? 1 : 0);
