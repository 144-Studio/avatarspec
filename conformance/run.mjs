// Avatar Spec conformance runner, for version 0.1 of the specification.
// Usage, from the repository root: node conformance/run.mjs (or npm run conformance)
// Zero dependencies: Node 22 built-ins only. It reads the repository and writes nothing.
// One line per check (ok, FAIL, skip, note), then a summary; the exit code is 1 on any failure.
// What it checks, and what it leaves to the implementer: conformance/README.md.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { resolve as resolveClaims } from '../resolver/resolver.mjs';
import { seedsText } from './tools/make-seeds.mjs';

const here = import.meta.dirname; // conformance/
const root = dirname(here); // the repository root
const show = (p) => relative(root, p).split(sep).join('/');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const has = (o, k) => isObj(o) && Object.prototype.hasOwnProperty.call(o, k);
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const statOf = (p) => {
  try {
    return statSync(p);
  } catch {
    return null;
  }
};
const isFile = (p) => statOf(p)?.isFile() === true;
const isDir = (p) => statOf(p)?.isDirectory() === true;

function* filesUnder(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => byCodeUnit(a.name, b.name))) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) yield* filesUnder(p);
    else if (entry.isFile()) yield p;
  }
}

// ------------------------------------------------------------------------------------------------ reporting

const tally = { ok: 0, failed: 0, skipped: 0, notes: 0 };
const SHOWN = 12; // problem lines printed under a failed check

function report(name, problems) {
  if (problems.length === 0) {
    tally.ok += 1;
    console.log(`ok    ${name}`);
    return;
  }
  tally.failed += 1;
  console.log(`FAIL  ${name}`);
  for (const p of problems.slice(0, SHOWN)) console.log(`      ${p}`);
  if (problems.length > SHOWN) console.log(`      … and ${problems.length - SHOWN} more`);
}

/** Runs a check that returns its problems; a throw is a failure of that check, never a crash. */
function check(name, fn) {
  let problems;
  try {
    problems = fn();
  } catch (e) {
    problems = [`threw ${e?.name ?? 'an error'}: ${e?.message ?? String(e)}`];
  }
  report(name, problems);
}

function skip(name, why) {
  tally.skipped += 1;
  console.log(`skip  ${name}: ${why}`);
}

function note(name, text) {
  tally.notes += 1;
  console.log(`note  ${name}: ${text}`);
}

/** Loads a file the runner depends on; a failure is reported and yields null. */
function load(name, fn) {
  try {
    return fn();
  } catch (e) {
    report(`${name} loads`, [e.message]);
    return null;
  }
}

// ------------------------------------------------------------------------------------------------ 1. seeds

// The published derivation, written out again here so that a change to the generator cannot pass unnoticed.
const SEED_PREFIX = 'avatarspec-conformance-0.1:';
const SEED_COUNT = 1000;
const SEED_HEX = 16;

function seedChecks() {
  const seedsPath = join(here, 'seeds.json');
  check('seeds.json regenerates byte-identically from tools/make-seeds.mjs', () => {
    const onDisk = readFileSync(seedsPath);
    const fresh = Buffer.from(seedsText(), 'utf8');
    if (onDisk.equals(fresh)) return [];
    let at = 0;
    while (at < onDisk.length && at < fresh.length && onDisk[at] === fresh[at]) at += 1;
    return [`differs from byte ${at} (file ${onDisk.length} bytes, regenerated ${fresh.length}); run node conformance/tools/make-seeds.mjs`];
  });
  check(`seeds.json holds ${SEED_COUNT} unique seeds, seed i being the first ${SEED_HEX} hex characters of sha256("${SEED_PREFIX}" + i)`, () => {
    const doc = readJson(seedsPath);
    const problems = [];
    if (typeof doc.$comment !== 'string' || !doc.$comment.includes(SEED_PREFIX)) problems.push('$comment does not state the derivation');
    if (!Array.isArray(doc.seeds) || doc.seeds.length !== SEED_COUNT) return [...problems, `seeds is not an array of ${SEED_COUNT}`];
    doc.seeds.forEach((s, i) => {
      const want = createHash('sha256').update(SEED_PREFIX + i, 'utf8').digest('hex').slice(0, SEED_HEX);
      if (s !== want) problems.push(`seeds[${i}] is ${JSON.stringify(s)}, expected "${want}"`);
    });
    if (new Set(doc.seeds).size !== SEED_COUNT) problems.push('two seeds are equal');
    return problems;
  });
}

// ------------------------------------------------------------------------------------------------ 2. cases

const CASE_MEMBERS = ['id', 'title', 'level', 'class', 'requirement', 'procedure', 'pass'];
const LEVELS = ['L0', 'L1', 'L2', 'L3'];
const CLASSES = ['package', 'host', 'generator', 'producer'];
const DOCS = ['SPEC.md', 'STREAM.md'];
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Section numbers that have a heading: "## 3. The core vocabulary" gives "3", "### 3.3 Time to live" gives "3.3". */
function sectionNumbers(doc) {
  const numbers = new Set();
  for (const line of readFileSync(join(root, doc), 'utf8').split('\n')) {
    const m = /^#{2,6} (\d+(?:\.\d+)*)\.?\s/.exec(line);
    if (m) numbers.add(m[1]);
  }
  return numbers;
}

/** Problems with a requirement such as "SPEC.md §7.3, §9.1; STREAM.md §8": the form, and that each section exists. */
function citationProblems(requirement, sections) {
  const problems = [];
  for (const part of requirement.split(';').map((s) => s.trim())) {
    const m = /^(\S+) (§\d+(?:\.\d+)*(?:, §\d+(?:\.\d+)*)*)$/.exec(part);
    if (!m || !DOCS.includes(m[1])) {
      problems.push(`requirement "${part}" is not of the form "SPEC.md §n, §n" or "STREAM.md §n"`);
      continue;
    }
    for (const s of m[2].split(', ')) if (!sections[m[1]].has(s.slice(1))) problems.push(`requirement cites ${m[1]} ${s}, which has no such section`);
  }
  return problems;
}

function caseFileProblems(file, doc, sections, seen) {
  const stem = basename(file, '.json');
  const idPattern = new RegExp(`^${escapeRe(stem)}/[a-z0-9]+(?:-[a-z0-9]+)*$`);
  if (!isObj(doc)) return ['the file is not a JSON object'];
  const problems = [];
  for (const k of Object.keys(doc)) if (k !== '$comment' && k !== 'cases') problems.push(`unexpected top-level member "${k}"`);
  if (has(doc, '$comment') && typeof doc.$comment !== 'string') problems.push('$comment is not a string');
  if (!Array.isArray(doc.cases) || doc.cases.length === 0) return [...problems, 'cases is not a non-empty array'];
  doc.cases.forEach((c, i) => {
    const at = isObj(c) && typeof c.id === 'string' ? c.id : `cases[${i}]`;
    if (!isObj(c)) {
      problems.push(`${at} is not an object`);
      return;
    }
    for (const k of CASE_MEMBERS) if (typeof c[k] !== 'string' || c[k].trim() === '') problems.push(`${at}: ${k} is missing or empty`);
    for (const k of Object.keys(c)) if (!CASE_MEMBERS.includes(k)) problems.push(`${at}: unexpected member "${k}"`);
    if (typeof c.id === 'string') {
      if (!idPattern.test(c.id)) problems.push(`${at}: id is not "${stem}/<kebab-case slug>"`);
      if (seen.has(c.id)) problems.push(`${at}: id already used in ${seen.get(c.id)}`);
      else seen.set(c.id, file);
    }
    if (typeof c.level === 'string' && !LEVELS.includes(c.level)) problems.push(`${at}: level is not one of ${LEVELS.join(', ')}`);
    if (typeof c.class === 'string' && !CLASSES.includes(c.class)) problems.push(`${at}: class is not one of ${CLASSES.join(', ')}`);
    if (typeof c.requirement === 'string') for (const p of citationProblems(c.requirement, sections)) problems.push(`${at}: ${p}`);
  });
  return problems;
}

function caseChecks() {
  const sections = load('SPEC.md and STREAM.md headings', () => Object.fromEntries(DOCS.map((d) => [d, sectionNumbers(d)])));
  if (!sections) return;
  const casesDir = join(here, 'cases');
  const files = isDir(casesDir) ? readdirSync(casesDir).filter((f) => f.endsWith('.json')).sort(byCodeUnit) : [];
  if (files.length === 0) report('conformance/cases/ holds case files', ['no *.json files found']);
  const seen = new Map();
  let total = 0;
  for (const file of files) {
    let doc;
    try {
      doc = readJson(join(casesDir, file));
    } catch (e) {
      report(`cases/${file} parses as JSON`, [e.message]);
      continue;
    }
    const n = isObj(doc) && Array.isArray(doc.cases) ? doc.cases.length : 0;
    total += n;
    check(`cases/${file}: ${count(n, 'case')}, shape and cited sections`, () => caseFileProblems(file, doc, sections, seen));
  }
  console.log(`      ${count(total, 'case')} in ${count(files.length, 'file')}, ${count(seen.size, 'distinct id')}`);
}

// ------------------------------------------------------------------------------------------------ rules the manifest checks use

const schema = load('schema/0.1/avatar.json', () => readJson(join(root, 'schema', '0.1', 'avatar.json')));
const motion = load('registry/motion.json', () => readJson(join(root, 'registry', 'motion.json')));

// The relative-path rule of SPEC.md §7.1, read from the schema.
const RELATIVE_PATH = schema ? new RegExp(schema.$defs.relativePath.pattern, 'u') : null;
const RELATIVE_PATH_MIN = schema?.$defs.relativePath.minLength ?? 1;
const pathRuleHolds = (p) => typeof p === 'string' && p.length >= RELATIVE_PATH_MIN && RELATIVE_PATH.test(p);

/** Whether p, resolved against the package root, lands inside it. */
function insideRoot(pkgRoot, p) {
  const back = relative(pkgRoot, resolve(pkgRoot, p));
  return back !== '' && back !== '..' && !back.startsWith(`..${sep}`) && !isAbsolute(back);
}
const safePath = (pkgRoot, p) => pathRuleHolds(p) && insideRoot(pkgRoot, p);

// The SVG content rule of SPEC.md §7.4, by regex: a conservative screen, not a parser.
const SVG_FORBIDDEN = [
  [/<(?:[\w.-]+:)?script\b/i, 'a <script> element'],
  [/<(?:[\w.-]+:)?foreignObject\b/i, 'a <foreignObject> element'],
  [/<(?:[\w.-]+:)?(?:animate|animateTransform|animateMotion|animateColor|set|discard)\b/i, 'a SMIL animation element'],
  [/@import\b/i, 'a CSS @import'],
  [/<!ENTITY\b[^>]*\b(?:SYSTEM|PUBLIC)\b/i, 'an external entity'],
  [/<\?xml-stylesheet\b/i, 'an xml-stylesheet processing instruction'],
];
const SVG_TAG = /<([A-Za-z][\w:.-]*)((?:\s+[^\s=\/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*\/?>/g;
const SVG_ATTR = /([^\s=\/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi;

/** What breaks the SVG content rule in one SVG document or fragment; empty when it passes. */
function svgProblems(text) {
  const problems = [];
  for (const [re, what] of SVG_FORBIDDEN) if (re.test(text)) problems.push(`contains ${what}`);
  for (const tag of text.matchAll(SVG_TAG)) {
    for (const attr of tag[2].matchAll(SVG_ATTR)) {
      const local = attr[1].split(':').pop().toLowerCase();
      const value = (attr[2] ?? attr[3] ?? attr[4] ?? '').trim();
      if (/^on./.test(local)) problems.push(`<${tag[1]}> carries the event handler ${attr[1]}`);
      if (local === 'href' && !value.startsWith('#') && !/^data:image\//i.test(value)) {
        problems.push(`<${tag[1]}> ${attr[1]}="${value}" is neither a #fragment nor a data: image`);
      }
    }
  }
  for (const u of text.matchAll(CSS_URL)) {
    const value = (u[1] ?? u[2] ?? u[3] ?? '').trim();
    if (!value.startsWith('#')) problems.push(`url(${value}) is not a same-document fragment`);
  }
  return problems;
}

// ------------------------------------------------------------------------------------------------ 3. runner self-checks

function selfChecks() {
  check('the relative-path rule ($defs.relativePath) refuses the unsafe paths of SPEC.md §7.1 and accepts safe ones', () => {
    const unsafe = ['', '.', '..', './a.png', 'a/./b.png', '../a.png', 'a/../b.png', 'a/..', '/a.png', 'https://example.com/a.png',
      'data:image/png;base64,AA', 'C:/a.png', 'a\\b.png', '%2e%2e/a.png', 'a%2Fb.png', 'a b.png'];
    const safe = ['a.png', 'tiles/idle-64.png', 'a..b.png', '..a.png', '.well-known/x.json', 'src/render.js'];
    const box = join(here, 'cases'); // any folder serves as the package root here
    return [
      ...unsafe.filter((p) => safePath(box, p)).map((p) => `accepted the unsafe path ${JSON.stringify(p)}`),
      ...safe.filter((p) => !safePath(box, p)).map((p) => `refused the safe path ${JSON.stringify(p)}`),
    ];
  });
  check('the SVG content rule (SPEC.md §7.4) accepts a clean animated SVG and refuses each forbidden construct', () => {
    const clean = '<?xml version="1.0" encoding="UTF-8"?>' +
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 64 64">' +
      '<style>@keyframes blink{0%{transform:scaleY(1)}50%{transform:scaleY(.1)}}.eye{animation:blink 6.5s infinite}</style>' +
      '<defs><clipPath id="c"><circle cx="32" cy="32" r="30"/></clipPath><linearGradient id="g"/></defs>' +
      '<g clip-path="url(#c)" fill="url( \'#g\' )" data-note="turn on=off"><use href="#e"/><use xlink:href="#e"/>' +
      '<image href="data:image/png;base64,iVBORw0KGgo=" width="8" height="8"/><circle class="eye" id="e" cx="20" cy="30" r="6"/></g>' +
      '<metadata><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/></metadata></svg>';
    const forbidden = [
      ['<svg><script>alert(1)</script></svg>', '<script>'],
      ['<svg><svg:script href="#x"/></svg>', '<script>'],
      ['<svg><rect onclick="go()"/></svg>', 'event handler'],
      ['<svg><rect title="a>b" onload="go()"/></svg>', 'event handler'],
      ['<svg><foreignObject><div/></foreignObject></svg>', '<foreignObject>'],
      ['<svg><animate attributeName="r" to="9"/></svg>', 'SMIL'],
      ['<svg><animateTransform attributeName="transform"/></svg>', 'SMIL'],
      ['<svg><set attributeName="r" to="9"/></svg>', 'SMIL'],
      ['<svg><style>@import "x.css";</style></svg>', '@import'],
      ['<svg><rect style="fill:url(https://example.com/p.svg#x)"/></svg>', 'url('],
      ['<svg><rect fill="url(data:image/png;base64,AA)"/></svg>', 'url('],
      ['<svg><use href="other.svg#a"/></svg>', 'href'],
      ['<svg><use xlink:href="https://example.com/a.svg#b"/></svg>', 'href'],
      ['<svg><a href="javascript:alert(1)"><text>x</text></a></svg>', 'href'],
      ['<!DOCTYPE svg [<!ENTITY e SYSTEM "https://example.com/e">]><svg>&e;</svg>', 'external entity'],
      ['<?xml-stylesheet href="https://example.com/s.css"?><svg/>', 'xml-stylesheet'],
    ];
    const problems = svgProblems(clean).map((p) => `refused the clean SVG: ${p}`);
    for (const [svg, expected] of forbidden) if (!svgProblems(svg).some((p) => p.includes(expected))) problems.push(`did not refuse (${expected}): ${svg}`);
    return problems;
  });
}

// ------------------------------------------------------------------------------------------------ 4. resolver vectors

// deepEqual and subsetMatch are the matcher of resolver/test.mjs, unchanged; importing test.mjs would run it and exit.
function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (typeof a !== 'object') return false;
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  if (ka.length !== kb.length || ka.some((k, i) => k !== kb[i])) return false;
  return ka.every((k) => deepEqual(a[k], b[k]));
}

function subsetMatch(expected, actual, path, problems) {
  for (const key of Object.keys(expected)) {
    const want = expected[key];
    // Own properties only: a key that is merely reachable through the prototype (e.g. "__proto__") must not match.
    const got = actual !== undefined && actual !== null && Object.prototype.hasOwnProperty.call(actual, key) ? actual[key] : undefined;
    if (want !== null && typeof want === 'object' && !Array.isArray(want)) {
      if (got === undefined || got === null || typeof got !== 'object') { problems.push(`${path}${key}: expected object, got ${JSON.stringify(got)}`); continue; }
      if (!deepEqual(want, got)) problems.push(`${path}${key}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
    } else if (!deepEqual(want, got)) {
      problems.push(`${path}${key}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
    }
  }
}

function vectorChecks() {
  const file = load('resolver/vectors.json', () => readJson(join(root, 'resolver', 'vectors.json')));
  if (!file) return;
  for (const v of file.vectors) {
    check(`vector: ${v.name}`, () => {
      const problems = [];
      const result = resolveClaims(v.claims, { now: v.now, ...(v.options || {}) });
      subsetMatch(v.expect.expression || {}, result.expression, 'expression.', problems);
      if (v.expect.suppressedMood) subsetMatch(v.expect.suppressedMood, result.suppressedMood, 'suppressedMood.', problems);
      if (v.expect.sessions) subsetMatch(v.expect.sessions, result.sessions, 'sessions.', problems);
      if (typeof v.expect.warnings === 'number' && result.warnings.length !== v.expect.warnings) {
        problems.push(`warnings: expected ${v.expect.warnings}, got ${result.warnings.length} (${result.warnings.join('; ')})`);
      }
      for (const key of v.expect.absent || []) {
        if (Object.prototype.hasOwnProperty.call(result.expression, key)) problems.push(`expression.${key}: expected absent, got ${JSON.stringify(result.expression[key])}`);
      }
      return problems;
    });
  }
}

// ------------------------------------------------------------------------------------------------ 5. manifests

/** Follows a local $ref ("#/$defs/…") in the manifest schema. */
function deref(node) {
  let n = node;
  for (let hops = 0; isObj(n) && typeof n.$ref === 'string'; hops += 1) {
    if (!n.$ref.startsWith('#/') || hops > 8) throw new Error(`cannot follow $ref ${n.$ref}`);
    n = n.$ref.slice(2).split('/').reduce((at, key) => (isObj(at) ? at[key] : undefined), schema);
  }
  return n;
}

/**
 * Whether a value meets an `if` subschema. Only the keywords the 0.1 schema uses in its conditions are understood;
 * any other throws, so a schema change this runner cannot follow fails loudly instead of passing quietly.
 */
function conditionHolds(cond, value) {
  for (const [kw, arg] of Object.entries(cond)) {
    if (kw === 'required') {
      if (isObj(value) && !arg.every((k) => has(value, k))) return false;
    } else if (kw === 'properties') {
      if (isObj(value) && !Object.entries(arg).every(([k, sub]) => !has(value, k) || conditionHolds(sub, value[k]))) return false;
    } else if (kw === 'const') {
      if (JSON.stringify(value) !== JSON.stringify(arg)) return false;
    } else if (kw === 'enum') {
      if (!arg.some((x) => JSON.stringify(x) === JSON.stringify(value))) return false;
    } else if (kw === 'pattern') {
      if (typeof value === 'string' && !new RegExp(arg, 'u').test(value)) return false;
    } else if (kw === 'contains') {
      if (Array.isArray(value) && !value.some((x) => conditionHolds(arg, x))) return false;
    } else {
      throw new Error(`a schema condition uses "${kw}", which this runner does not interpret`);
    }
  }
  return true;
}

/**
 * Missing members under one schema node: its `required`, an `anyOf` of plain `required` lists, the `if`/`then` rules
 * of its `allOf`, and the same again for every member present under `properties` or `additionalProperties`.
 * Types, formats, patterns and ranges are left to a JSON Schema validator.
 */
function missingMembers(node, value, path, skipMembers = []) {
  const n = deref(node);
  if (!isObj(n) || !isObj(value)) return [];
  const problems = [];
  for (const k of n.required ?? []) if (!has(value, k)) problems.push(`missing ${path}${k}`);
  if (Array.isArray(n.anyOf) && n.anyOf.every((alt) => isObj(alt) && Object.keys(alt).length === 1 && Array.isArray(alt.required))) {
    if (!n.anyOf.some((alt) => alt.required.every((k) => has(value, k)))) {
      const options = n.anyOf.map((alt) => alt.required.map((k) => path + k).join(' + ')).join(' or ');
      problems.push(`${path ? path.slice(0, -1) : 'the manifest'} needs one of: ${options}`);
    }
  }
  for (const rule of n.allOf ?? []) {
    if (isObj(rule) && isObj(rule.if) && conditionHolds(rule.if, value)) problems.push(...missingMembers(rule.then ?? {}, value, path, skipMembers));
  }
  const props = isObj(n.properties) ? n.properties : {};
  for (const [k, v] of Object.entries(value)) {
    if (skipMembers.includes(k)) continue;
    const child = has(props, k) ? props[k] : isObj(n.additionalProperties) ? n.additionalProperties : null;
    if (child) problems.push(...missingMembers(child, v, `${path}${k}.`));
  }
  return problems;
}

/** The members the `if`/`then` rules of a schema node add for this value, e.g. entry, api and integrity for a module. */
function conditionalMembers(node, value) {
  const out = [];
  for (const rule of deref(node).allOf ?? []) if (isObj(rule) && isObj(rule.if) && conditionHolds(rule.if, value)) out.push(...(rule.then?.required ?? []));
  return out;
}

function requiredMemberProblems(m, P) {
  const problems = missingMembers(schema, m, '', ['renderer', 'urls']);
  if (has(m, 'levels')) {
    const lv = P.levels;
    if (!Array.isArray(m.levels)) problems.push('levels is not an array');
    else {
      for (const l of m.levels) if (!lv.items.enum.includes(l)) problems.push(`levels: ${JSON.stringify(l)} is not one of ${lv.items.enum.join(', ')}`);
      if (new Set(m.levels).size !== m.levels.length) problems.push('levels lists a level twice');
      if (!m.levels.includes(lv.contains.const)) problems.push(`levels does not include ${lv.contains.const}`);
    }
  }
  if (has(m, 'kind') && !P.kind.enum.includes(m.kind)) problems.push(`kind ${JSON.stringify(m.kind)} is not one of ${P.kind.enum.join(', ')}`);
  return problems;
}

/** Every file reference in a manifest; `file: false` marks values that may name atlas tags or animations, not files. */
function fileReferences(m) {
  const refs = [];
  const add = (where, path, file = true) => refs.push({ where, path, file });
  const addMap = (where, map, file = true) => {
    if (!isObj(map)) return;
    for (const [k, v] of Object.entries(map)) {
      if (Array.isArray(v)) v.forEach((p, i) => add(`${where}.${k}[${i}]`, p, file));
      else add(`${where}.${k}`, v, file);
    }
  };
  if (isObj(m.assets)) {
    for (const [level, set] of Object.entries(m.assets)) {
      if (!isObj(set)) continue;
      addMap(`assets.${level}.files`, set.files);
      if (isObj(set.small)) addMap(`assets.${level}.small.files`, set.small.files);
    }
  }
  if (isObj(m.integrity)) for (const p of Object.keys(m.integrity)) add(`integrity key ${JSON.stringify(p)}`, p);
  if (isObj(m.renderer)) for (const k of ['entry', 'definition', 'descriptor']) if (has(m.renderer, k)) add(`renderer.${k}`, m.renderer[k]);
  if (isObj(m.body)) {
    if (isObj(m.body.atlas)) for (const k of ['image', 'data']) if (has(m.body.atlas, k)) add(`body.atlas.${k}`, m.body.atlas[k]);
    if (isObj(m.body.model) && has(m.body.model, 'file')) add('body.model.file', m.body.model.file);
    if (has(m.body, 'machine')) add('body.machine', m.body.machine);
    addMap('body.clips', m.body.clips, false);
  }
  // license.marks is a relative file or a URL; only the file form is a path.
  if (isObj(m.license) && typeof m.license.marks === 'string' && !/^[A-Za-z][A-Za-z0-9+.-]*:/.test(m.license.marks)) add('license.marks', m.license.marks);
  return refs;
}

function pathProblems(refs, pkgRoot) {
  const problems = [];
  for (const r of refs) {
    if (!pathRuleHolds(r.path)) problems.push(`${r.where}: ${JSON.stringify(r.path)} breaks the relative-path rule`);
    else if (!insideRoot(pkgRoot, r.path)) problems.push(`${r.where}: ${r.path} resolves outside the package root`);
  }
  return problems;
}

function rendererProblems(r, P) {
  if (!isObj(r)) return ['renderer is not an object'];
  const problems = missingMembers(P.renderer, r, 'renderer.');
  const typeRule = new RegExp(P.renderer.properties.type.pattern, 'u');
  if (typeof r.type === 'string' && !typeRule.test(r.type)) problems.push(`renderer.type ${JSON.stringify(r.type)} does not match ${typeRule.source}`);
  return problems;
}

function urlsProblems(u, P) {
  if (!isObj(u)) return ['urls is not an object'];
  const problems = missingMembers(P.urls, u, 'urls.');
  if (has(u, 'index') && typeof u.index !== 'string') problems.push('urls.index is not a string');
  return problems;
}

function displayProblems(d, P) {
  if (!isObj(d)) return ['display is not an object'];
  const props = P.display.properties;
  const problems = [];
  if (P.display.additionalProperties === false) {
    for (const k of Object.keys(d)) if (!has(props, k)) problems.push(`display.${k} is not a member of display (only ${Object.keys(props).join(' and ')})`);
  }
  if (has(d, 'minPx')) {
    const { minimum, maximum } = props.minPx;
    if (!Number.isInteger(d.minPx) || d.minPx < minimum || d.minPx > maximum) problems.push(`display.minPx ${JSON.stringify(d.minPx)} is not an integer from ${minimum} to ${maximum}`);
  }
  if (has(d, 'below') && !props.below.enum.includes(d.below)) problems.push(`display.below ${JSON.stringify(d.below)} is not one of ${props.below.enum.join(', ')}`);
  return problems;
}

function attentionMarkProblems(marks, attentionKeys) {
  if (!isObj(marks)) return ['renderer.attentionMarks is not an object'];
  const problems = [];
  for (const [k, v] of Object.entries(marks)) {
    if (!attentionKeys.includes(k)) problems.push(`renderer.attentionMarks.${k} is not an attention value (${attentionKeys.join(', ')})`);
    if (!Array.isArray(v) || v.length === 0 || !v.every((x) => typeof x === 'string')) problems.push(`renderer.attentionMarks.${k} is not a non-empty list of mark variant names`);
  }
  return problems;
}

function hostMotionProblems(hm, hostMoves, isTarget) {
  if (!isObj(hm)) return ['renderer.hostMotion is not an object'];
  const problems = [];
  for (const [target, moves] of Object.entries(hm)) {
    if (!isTarget(target)) problems.push(`renderer.hostMotion.${target}: not a core state, mood or event, nor an extension value`);
    if (!Array.isArray(moves)) {
      problems.push(`renderer.hostMotion.${target} is not a list of moves`);
      continue;
    }
    for (const mv of moves) if (!hostMoves.has(mv)) problems.push(`renderer.hostMotion.${target}: ${JSON.stringify(mv)} is not in registry/motion.json hostMoves`);
  }
  return problems;
}

/** Every integrity value: the integrity map, and renderer.integrity, which covers renderer.entry. */
function sriEntries(m, P) {
  const out = [];
  const mapRule = new RegExp(P.integrity.additionalProperties.pattern, 'u');
  const rendererRule = new RegExp(P.renderer.properties.integrity.pattern, 'u');
  if (isObj(m.integrity)) for (const [file, value] of Object.entries(m.integrity)) out.push({ where: `integrity[${JSON.stringify(file)}]`, file, value, rule: mapRule });
  if (isObj(m.renderer) && has(m.renderer, 'integrity')) {
    out.push({ where: 'renderer.integrity', file: typeof m.renderer.entry === 'string' ? m.renderer.entry : null, value: m.renderer.integrity, rule: rendererRule });
  }
  return out;
}

const DIGEST_BYTES = { 256: 32, 384: 48, 512: 64 };

/** Values that match the SRI pattern but cannot be real digests (wrong length), such as "sha256-REPLACE". */
function shortDigests(entries) {
  return entries.filter((e) => {
    if (typeof e.value !== 'string' || !e.rule.test(e.value)) return false;
    const m = /^sha(256|384|512)-(.*)$/.exec(e.value);
    return m !== null && Buffer.from(m[2], 'base64').length !== DIGEST_BYTES[m[1]];
  });
}

function digestProblems(entries, pkgRoot) {
  const problems = [];
  for (const e of entries) {
    const m = typeof e.value === 'string' ? /^sha(256|384|512)-([A-Za-z0-9+/]+={0,2})$/.exec(e.value) : null;
    if (!m) {
      problems.push(`${e.where}: not an SRI digest`);
      continue;
    }
    if (!safePath(pkgRoot, e.file)) {
      problems.push(`${e.where}: ${JSON.stringify(e.file)} is not a safe relative path, so it was not read`);
      continue;
    }
    const file = join(pkgRoot, e.file);
    if (!isFile(file)) {
      problems.push(`${e.where}: ${e.file} is not on disk`);
      continue;
    }
    const actual = createHash(`sha${m[1]}`).update(readFileSync(file)).digest('base64');
    if (actual.replace(/=+$/, '') !== m[2].replace(/=+$/, '')) problems.push(`${e.where}: ${e.file} hashes to sha${m[1]}-${actual}`);
  }
  return problems;
}

/** Every string in a style definition, where its SVG fragments live. */
function stringsIn(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) stringsIn(v, out);
  else if (isObj(value)) for (const v of Object.values(value)) stringsIn(v, out);
  return out;
}

function inspectManifest(path, ctx) {
  const { P } = ctx;
  const name = show(path);
  const pkgRoot = dirname(path);
  const packageFolder = basename(path) === 'avatar.json'; // avatar.json at the root of its own folder (SPEC.md §7.1)
  const fullPackage = name.startsWith('packages/'); // a package that must carry its files
  let m;
  try {
    m = readJson(path);
  } catch (e) {
    report(`${name} parses as JSON`, [e.message]);
    return;
  }
  if (!isObj(m)) {
    report(`${name} is a JSON object`, ['the manifest is not a JSON object']);
    return;
  }

  const notApplicable = [];
  check(`${name}: required members (${typeof m.kind === 'string' ? m.kind : 'no kind'})`, () => requiredMemberProblems(m, P));

  const refs = fileReferences(m);
  if (refs.length) check(`${name}: relative-path rule, resolved inside the package root (${count(refs.length, 'reference')})`, () => pathProblems(refs, pkgRoot));
  else notApplicable.push('relative-path rule (no file references)');

  if (has(m, 'renderer')) {
    const type = isObj(m.renderer) && typeof m.renderer.type === 'string' ? m.renderer.type : 'no type';
    let applied = [];
    try {
      applied = conditionalMembers(P.renderer, m.renderer);
    } catch {
      // the check below reports what the runner could not follow
    }
    check(`${name}: renderer conditionals (${type}${applied.length ? `: ${applied.join(', ')}` : ''})`, () => rendererProblems(m.renderer, P));
  } else notApplicable.push('renderer conditionals (no renderer)');

  if (has(m, 'urls')) check(`${name}: urls has index`, () => urlsProblems(m.urls, P));
  else notApplicable.push('urls index (no urls)');

  if (has(m, 'display')) {
    const d = isObj(m.display) ? m.display : {};
    const props = P.display.properties;
    const label = `minPx ${has(d, 'minPx') ? d.minPx : `${props.minPx.default} by default`}, below ${has(d, 'below') ? d.below : `${props.below.default} by default`}`;
    check(`${name}: display (${label})`, () => displayProblems(m.display, P));
  } else notApplicable.push(`display (absent, so minPx is ${P.display.properties.minPx.default})`);

  const marks = isObj(m.renderer) ? m.renderer.attentionMarks : undefined;
  if (marks !== undefined) check(`${name}: renderer.attentionMarks keys are attention values`, () => attentionMarkProblems(marks, ctx.attentionKeys));
  else notApplicable.push('attentionMarks (absent)');

  const hostMotion = isObj(m.renderer) ? m.renderer.hostMotion : undefined;
  if (hostMotion !== undefined) {
    const moves = isObj(hostMotion) ? Object.values(hostMotion).filter(Array.isArray).reduce((n, list) => n + list.length, 0) : 0;
    check(`${name}: renderer.hostMotion names are registry/motion.json hostMoves (${count(moves, 'move')})`, () => hostMotionProblems(hostMotion, ctx.hostMoves, ctx.isMotionTarget));
    const empty = isObj(hostMotion) ? Object.keys(hostMotion).filter((k) => Array.isArray(hostMotion[k]) && hostMotion[k].length < ctx.hostMotionMinItems) : [];
    if (empty.length) {
      const lists = empty.map((k) => `renderer.hostMotion.${k}`).join(' and ');
      note(name, `${lists} ${empty.length > 1 ? 'are' : 'is'} [], which switches the move off as SPEC.md §7.3 and registry/motion.json allow, ` +
        `but schema/0.1/avatar.json gives hostMotion lists minItems ${ctx.hostMotionMinItems}, so a JSON Schema validator rejects this manifest`);
    }
  } else notApplicable.push('hostMotion (absent)');

  const sris = sriEntries(m, P);
  if (sris.length) {
    check(`${name}: integrity values match the SRI pattern (${sris.length})`, () =>
      sris.filter((e) => typeof e.value !== 'string' || !e.rule.test(e.value)).map((e) => `${e.where}: ${JSON.stringify(e.value)} does not match ${e.rule.source}`));
    const short = shortDigests(sris);
    if (short.length) {
      const one = short.length === 1;
      const values = [...new Set(short.map((e) => e.value))];
      const shown = values.slice(0, 3).map((v) => JSON.stringify(v)).join(', ') + (values.length > 3 ? ', …' : '');
      note(name, `${count(short.length, 'integrity value')} (${shown}) ${one ? 'fits' : 'fit'} the SRI pattern but ` +
        `${one ? 'is not a full-length digest, so no file can match it' : 'are not full-length digests, so no file can match them'}`);
    }
  } else notApplicable.push('integrity values (none declared)');

  if (notApplicable.length) skip(`${name}: not applicable`, notApplicable.join('; '));

  // Checks on the package's files, for packages whose files are on disk.
  const fileRefs = [...new Set(refs.filter((r) => r.file && safePath(pkgRoot, r.path)).map((r) => r.path))];
  const present = fileRefs.filter((p) => isFile(join(pkgRoot, p)));
  if (!fullPackage && present.length === 0) {
    skip(`${name}: file checks`, 'no package files on disk next to the manifest (a manifest-only example), so integrity digests and the SVG content rule were not run');
    return;
  }
  check(`${name}: every referenced file is on disk (${fileRefs.length})`, () => fileRefs.filter((p) => !present.includes(p)).map((p) => `${p} is missing`));

  const digestible = sris.filter((e) => e.file !== null);
  if (digestible.length) check(`${name}: integrity digests match the files (${digestible.length})`, () => digestProblems(digestible, pkgRoot));
  else skip(`${name}: integrity digests`, 'none declared (integrity SHOULD cover every file, SPEC.md §7.4)');

  let svgs;
  try {
    svgs = new Set(present.filter((p) => extname(p).toLowerCase() === '.svg'));
    if (packageFolder) for (const f of filesUnder(pkgRoot)) if (extname(f).toLowerCase() === '.svg') svgs.add(relative(pkgRoot, f).split(sep).join('/'));
  } catch (e) {
    report(`${name}: SVG content rule`, [`could not list the package's files: ${e.message}`]);
    return;
  }
  const definition = isObj(m.renderer) && typeof m.renderer.definition === 'string' && present.includes(m.renderer.definition) ? m.renderer.definition : null;
  if (svgs.size === 0 && !definition) {
    skip(`${name}: SVG content rule`, 'the package has no SVG files and no style definition');
    return;
  }
  check(`${name}: SVG content rule (${count(svgs.size, 'SVG file')}${definition ? `, and the fragments in ${definition}` : ''})`, () => {
    const problems = [];
    for (const p of [...svgs].sort(byCodeUnit)) for (const x of svgProblems(readFileSync(join(pkgRoot, p), 'utf8'))) problems.push(`${p}: ${x}`);
    if (definition) {
      for (const s of stringsIn(readJson(join(pkgRoot, definition)))) {
        if (/<|url\(|@import/i.test(s)) for (const x of svgProblems(s)) problems.push(`${definition}: ${x}`);
      }
    }
    return problems;
  });
}

// Every folder under packages/, at any depth, that holds an avatar.json; node_modules and dist are skipped,
// symbolic links are not followed. A package inside another is found too and is its own package.
function packageRoots() {
  const roots = [];
  const visit = (dir) => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => byCodeUnit(a.name, b.name));
    if (entries.some((e) => e.isFile() && e.name === 'avatar.json')) roots.push(dir);
    for (const e of entries) if (e.isDirectory() && e.name !== 'node_modules' && e.name !== 'dist') visit(join(dir, e.name));
  };
  const packages = join(root, 'packages');
  if (isDir(packages)) visit(packages);
  return roots;
}

function manifestChecks() {
  if (!schema || !motion) return;
  const P = schema.properties;
  const coreValues = new Set([...schema.$defs.coreState.enum, ...schema.$defs.coreMood.enum, ...schema.$defs.coreEvent.enum]);
  const extensionValue = new RegExp(schema.$defs.extensionValue.pattern, 'u');
  const ctx = {
    P,
    attentionKeys: Object.keys(P.renderer.properties.attentionMarks.properties),
    hostMoves: new Set(Object.keys(motion.hostMoves)),
    hostMotionMinItems: P.renderer.properties.hostMotion.additionalProperties.minItems ?? 0,
    isMotionTarget: (v) => coreValues.has(v) || extensionValue.test(v),
  };
  const manifests = [];
  const examples = join(root, 'examples');
  if (isDir(examples)) for (const p of filesUnder(examples)) if (basename(p) === 'avatar.json' || basename(p).endsWith('.avatar.json')) manifests.push(p);
  for (const dir of packageRoots()) manifests.push(join(dir, 'avatar.json'));
  if (manifests.length === 0) report('manifests under examples/ or packages/', ['none found']);
  for (const p of manifests) inspectManifest(p, ctx);
}

// ------------------------------------------------------------------------------------------------ 6. package sweep

// Every file on disk under packages/<name>/ is swept, not only the files a manifest names: a file nothing
// reaches is an orphan, every file an index lists must match its sha256, and the byte budgets of SPEC.md §8.4
// are measured for L0 and L1 as SPEC.md §8.4 reads as of v0.1.0. A file is reached when the manifest names it
// (fileReferences), when a set
// implies it (an SVG's `-<size>.png` siblings for each `sizes['image/png']` entry; for each entry of a set's
// `formats`, the sibling with that format's extension, so an `.apng` beside a `.webp` is reached), when a
// per-avatar index.json lists it, or when it is the manifest or a document at the package root.
// The closed list of root documents: README, LICENCES, LICENSE, THIRD-PARTY or VENDOR as .md or .txt, and checks.json.
const PACKAGE_DOC = /^(avatar\.json|checks\.json|(README|LICENCES|LICENSE|THIRD-PARTY|VENDOR)\.(md|txt))$/i;
const FORMAT_EXT = { 'image/png': '.png', 'image/apng': '.apng', 'image/webp': '.webp', 'image/svg+xml': '.svg', 'image/gif': '.gif', 'image/avif': '.avif', 'application/json': '.json' };
const BUDGET = { stillSmall: 20_000, stillLarge: 100_000, svg: 128_000, l0Set: 512_000, l0All: 2_000_000, loop: 512 * 1024, l1Package: 2_000_000, l1Clips: 12 };
const kb = (n) => `${(n / 1000).toFixed(1)} KB`;
const sha256Hex = (b) => createHash('sha256').update(b).digest('hex');

// Raster facts without a decoder: width from the PNG IHDR or the WebP VP8X/VP8/VP8L header; animation from
// an APNG acTL chunk or a WebP ANIM chunk.
function rasterFacts(b) {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), animated: b.indexOf('acTL', 8, 'latin1') > 0 };
  if (b.length > 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const chunk = b.toString('latin1', 12, 16);
    const animated = b.indexOf('ANIM', 12, 'latin1') > 0;
    if (chunk === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), animated };
    if (chunk === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, animated };
    if (chunk === 'VP8L') return { width: 1 + (b.readUInt16LE(21) & 0x3fff), animated };
    return { width: null, animated };
  }
  return null;
}

const siblingWith = (p, ext) => p.slice(0, p.length - extname(p).length) + ext;

// A raster is a loop by its role: a file of an L1 set (or its implied sibling), or in a generator's samples a file
// with the extension of urls.L1 or an .apng. A loop that holds one frame may encode as a single still page, so the
// animation chunk alone cannot decide it; any other raster with an acTL or ANIM chunk is a loop too.
const isLoop = (f) => f.loop || (['.png', '.apng', '.webp'].includes(extname(f.rel).toLowerCase()) && rasterFacts(f.bytes)?.animated === true);

/** One file's §8.4 budget: SVG ≤ 128 KB; a loop ≤ 512 KiB; a still ≤ 20 KB at 64 px or less, else ≤ 100 KB. */
function fileBudgetProblem(f) {
  const { rel, bytes: b } = f;
  const ext = extname(rel).toLowerCase();
  if (ext === '.svg') return b.length > BUDGET.svg ? `${rel}: SVG ${kb(b.length)} is over 128 KB` : null;
  const r = ['.png', '.apng', '.webp'].includes(ext) ? rasterFacts(b) : null;
  if (!r) return null;
  if (isLoop(f)) return b.length > BUDGET.loop ? `${rel}: loop ${kb(b.length)} is over 512 KiB` : null;
  const small = r.width !== null && r.width <= 64;
  const limit = small ? BUDGET.stillSmall : BUDGET.stillLarge;
  return b.length > limit ? `${rel}: still ${kb(b.length)} at ${r.width ?? '?'} px is over ${small ? '20' : '100'} KB` : null;
}

/**
 * One avatar's set (mode → files) against the set budgets of SPEC.md §8.4 as of v0.1.0: the L0 set of the eight
 * core states per format (mood and event stills are extra, a note when they push the total past 512 KB), the whole
 * L0 set per format at most 2 MB (with mood, event and extension stills, which no count limits), the L1
 * set per format, at most 12 state and mood clips, and at most one clip per event. A clip is one animated file
 * stem, so the .webp and .apng of the same loop are one clip.
 */
function setBudgetProblems(label, files, coreStates, coreEvents, notes) {
  const problems = [];
  const l0 = new Map(), l0All = new Map(), l1 = new Map(), clips = new Map(); // clips: mode → set of stems
  for (const f of files) {
    const { mode, rel, bytes } = f;
    const ext = extname(rel).toLowerCase();
    const r = ['.png', '.apng', '.webp'].includes(ext) ? rasterFacts(bytes) : null;
    if (r && isLoop(f)) {
      l1.set(ext, (l1.get(ext) ?? 0) + bytes.length);
      if (!clips.has(mode)) clips.set(mode, new Set());
      clips.get(mode).add(rel.slice(0, rel.length - ext.length));
      continue;
    }
    if (ext !== '.svg' && !r) continue;
    l0All.set(ext, (l0All.get(ext) ?? 0) + bytes.length);
    if (coreStates.has(mode)) l0.set(ext, (l0.get(ext) ?? 0) + bytes.length);
  }
  for (const [ext, n] of l0) if (n > BUDGET.l0Set) problems.push(`${label}: L0 set over the core states (${ext}) is ${kb(n)}, over 512 KB`);
  for (const [ext, n] of l0All) if (n > BUDGET.l0All) problems.push(`${label}: whole L0 set (${ext}) is ${kb(n)}, over 2 MB`);
  for (const [ext, n] of l0All) if (n > BUDGET.l0Set && n <= BUDGET.l0All && (l0.get(ext) ?? 0) <= BUDGET.l0Set) notes.push(`${label}: L0 set with moods and events (${ext}) is ${kb(n)}; the 512 KB budget counts the core states`);
  for (const [ext, n] of l1) if (n > BUDGET.l1Package) problems.push(`${label}: L1 set (${ext}) is ${kb(n)}, over 2 MB`);
  const stateMoodClips = [...clips].filter(([mode]) => !coreEvents.has(mode)).reduce((n, [, stems]) => n + stems.size, 0);
  if (stateMoodClips > BUDGET.l1Clips) problems.push(`${label}: ${stateMoodClips} state and mood clips, over 12`);
  for (const [mode, stems] of clips) if (coreEvents.has(mode) && stems.size > 1) problems.push(`${label}: ${stems.size} clips for the event ${mode}, over 1`);
  return problems;
}

function sweepPackage(dir, coreStates, coreEvents, nested) {
  const name = show(dir);
  const m = readJson(join(dir, 'avatar.json'));
  // A package inside this one owns its own files.
  const inner = nested.map((d) => relative(dir, d).split(sep).join('/') + '/');
  const onDisk = [...filesUnder(dir)].map((f) => relative(dir, f).split(sep).join('/')).filter((p) => !inner.some((d) => p.startsWith(d)));
  const reached = new Set(onDisk.filter((p) => !p.includes('/') && PACKAGE_DOC.test(p)));
  for (const r of fileReferences(m)) if (r.file && safePath(dir, r.path)) reached.add(r.path);
  const setFiles = []; // { mode, rel, bytes } of instance sets, for the budgets
  if (isObj(m.assets)) {
    for (const level of ['L0', 'L1']) {
      const set = m.assets[level];
      if (!isObj(set)) continue;
      for (const s of [set, set.small].filter(isObj)) {
        for (const [mode, v] of Object.entries(s.files ?? {})) {
          for (const p of Array.isArray(v) ? v : [v]) {
            if (typeof p !== 'string' || !safePath(dir, p)) continue;
            const implied = [p];
            if (extname(p).toLowerCase() === '.svg') for (const px of s.sizes?.['image/png'] ?? set.sizes?.['image/png'] ?? []) implied.push(siblingWith(p, `-${px}.png`));
            for (const f of s.formats ?? set.formats ?? []) if (FORMAT_EXT[f]) implied.push(siblingWith(p, FORMAT_EXT[f]));
            for (const q of implied) {
              reached.add(q);
              if (s === set && isFile(join(dir, q))) setFiles.push({ mode, rel: q, bytes: readFileSync(join(dir, q)), loop: level === 'L1' });
            }
          }
        }
      }
    }
  }

  // Generator samples: the per-avatar indexes are the integrity keys that fit the local form of urls.index.
  const indexProblems = [];
  const avatarSets = [];
  const l1Ext = typeof m.urls?.L1 === 'string' ? extname(m.urls.L1.replace(/[?#].*$/, '')).toLowerCase() : null;
  const localIndex = typeof m.urls?.index === 'string' ? m.urls.index.replace(/^.*?\/packages\/[^/]+\//, '') : null;
  if (localIndex && localIndex !== m.urls.index) {
    const rule = new RegExp(`^${escapeRe(localIndex).replace(/\\\{[a-z]+\\\}/g, '[^/]+')}$`);
    for (const key of Object.keys(m.integrity ?? {}).filter((k) => rule.test(k) && safePath(dir, k) && isFile(join(dir, k)))) {
      const folder = dirname(key);
      const idx = readJson(join(dir, key));
      const files = [];
      for (const [f, hex] of Object.entries(idx.files ?? {})) {
        const rel = folder === '.' ? f : `${folder}/${f}`;
        if (!safePath(dir, rel)) { indexProblems.push(`${key}: ${JSON.stringify(f)} breaks the relative-path rule`); continue; }
        reached.add(rel);
        if (!isFile(join(dir, rel))) { indexProblems.push(`${key} lists ${rel}, which is missing`); continue; }
        const bytes = readFileSync(join(dir, rel));
        if (sha256Hex(bytes) !== String(hex).toLowerCase()) indexProblems.push(`${rel}: sha256 does not match ${key}`);
        const ext = extname(f).toLowerCase();
        files.push({ mode: f.replace(/(-\d+)?\.[A-Za-z]+$/, ''), rel, bytes, loop: ext === '.apng' || ext === l1Ext });
      }
      avatarSets.push({ label: folder, files });
    }
    // A top-level index lists the per-avatar indexes with their sha256.
    for (const key of Object.keys(m.integrity ?? {}).filter((k) => basename(k) === 'index.json' && !rule.test(k) && safePath(dir, k) && isFile(join(dir, k)))) {
      const top = readJson(join(dir, key));
      for (const a of Array.isArray(top.avatars) ? top.avatars : []) {
        if (typeof a.index !== 'string' || !safePath(dir, a.index) || !isFile(join(dir, a.index))) { indexProblems.push(`${key}: avatar index ${JSON.stringify(a.index)} is missing`); continue; }
        if (sha256Hex(readFileSync(join(dir, a.index))) !== String(a.sha256).toLowerCase()) indexProblems.push(`${a.index}: sha256 does not match ${key}`);
      }
    }
  }

  check(`${name}: no orphan files (${onDisk.length} on disk)`, () => onDisk.filter((p) => !reached.has(p)).map((p) => `${p} is reached by nothing in avatar.json, its sets or its indexes`));
  if (avatarSets.length) check(`${name}: every file an index lists is present and matches its sha256 (${avatarSets.reduce((n, a) => n + a.files.length, 0)})`, () => indexProblems);
  const notes = [];
  const sets = [...avatarSets, ...(setFiles.length ? [{ label: 'assets', files: setFiles }] : [])];
  if (sets.length) {
    check(`${name}: §8.4 budgets for L0 and L1 (${count(sets.length, 'set')})`, () => {
      const problems = [];
      for (const s of sets) {
        for (const f of s.files) { const p = fileBudgetProblem(f); if (p) problems.push(p); }
        problems.push(...setBudgetProblems(s.label, s.files, coreStates, coreEvents, notes));
      }
      return problems;
    });
    if (notes.length) note(name, `${notes[0]}${notes.length > 1 ? ` (and ${notes.length - 1} more set(s) like it)` : ''}`);
  } else skip(`${name}: §8.4 budgets`, 'no L0 or L1 set and no sample indexes');
}

function sweepChecks() {
  if (!schema) return;
  const packages = join(root, 'packages');
  if (!isDir(packages)) { skip('package sweep', 'no packages/ folder'); return; }
  const coreStates = new Set(schema.$defs.coreState.enum);
  const coreEvents = new Set(schema.$defs.coreEvent.enum);
  const roots = packageRoots();
  for (const e of readdirSync(packages, { withFileTypes: true }).sort((a, b) => byCodeUnit(a.name, b.name))) {
    const dir = join(packages, e.name);
    if (e.isDirectory() && !roots.some((r) => r === dir || r.startsWith(dir + sep))) report(`${show(dir)}: package sweep`, ['no avatar.json in this folder or any folder under it']);
  }
  for (const dir of roots) {
    const nested = roots.filter((r) => r.startsWith(dir + sep));
    try { sweepPackage(dir, coreStates, coreEvents, nested); } catch (err) { report(`${show(dir)}: package sweep`, [`threw ${err?.name ?? 'an error'}: ${err?.message ?? String(err)}`]); }
  }
}

// ------------------------------------------------------------------------------------------------ run

console.log('Avatar Spec conformance runner (0.1)');
console.log('\nSeeds (conformance/seeds.json)');
seedChecks();
console.log('\nCases (conformance/cases/*.json)');
caseChecks();
if (schema) {
  console.log('\nRunner self-checks');
  selfChecks();
}
console.log('\nResolver vectors (host-resolve/vectors: resolver/vectors.json against resolver/resolver.mjs, matched as resolver/test.mjs does)');
vectorChecks();
console.log('\nManifests (static parts of package-manifest/schema-valid, paths-safe and integrity, and of package-assets/svg-content)');
manifestChecks();
console.log('\nPackage sweep (every file under packages/: package-assets/no-orphans, package-assets/index-integrity, and the byte budgets of package-assets/budget-l0 and budget-l1)');
sweepChecks();

console.log(`\nSummary: ${tally.ok} ok, ${tally.failed} failed, ${tally.skipped} skipped, ${count(tally.notes, 'note')}`);
process.exitCode = tally.failed ? 1 : 0;
