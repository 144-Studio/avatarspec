// Avatar Spec conformance runner, for version 0.1 of the specification.
// Usage, from the repository root: node conformance/run.mjs (or npm run conformance)
// Zero dependencies: Node 22 built-ins only. It reads the repository and writes nothing.
// One line per check (ok, FAIL, skip, note), then a summary; the exit code is 1 on any failure.
// What it checks, and what it leaves to the implementer: conformance/README.md.

import { createHash } from 'node:crypto';
import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { vectorProblems } from '../resolver/test.mjs';
import { seedsText } from './tools/make-seeds.mjs';

const here = import.meta.dirname; // conformance/
const root = dirname(here); // the repository root
const show = (p) => relative(root, p).split(sep).join('/');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** The mouth pictures' file. mouth is experimental (SPEC.md §7.10): one that names no .json file is ignored, and accounts for no file. */
const mouthFile = (m) => (isObj(m.mouth) && typeof m.mouth.file === 'string' && m.mouth.file.endsWith('.json') ? m.mouth.file : null);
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
// A symbolic link is never a file to the runner: it is not read, and under packages/ it is a failure.
const isFile = (p) => {
  try {
    return lstatSync(p).isFile();
  } catch {
    return false;
  }
};
const isDir = (p) => statOf(p)?.isDirectory() === true;
/** A regular file at a safe relative path of a package, with no symbolic link in any folder on the way to it. */
const isPackageFile = (pkgRoot, rel) => {
  const parts = rel.split('/');
  try {
    for (let i = 1; i < parts.length; i++) if (!lstatSync(join(pkgRoot, ...parts.slice(0, i))).isDirectory()) return false;
  } catch {
    return false;
  }
  return isFile(join(pkgRoot, rel));
};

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
const DOCS = ['SPEC.md', 'STREAM.md', 'VOICE.md', 'PERFORMANCE.md'];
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
      problems.push(`requirement "${part}" is not of the form "SPEC.md §n, §n", with one of ${DOCS.join(', ')}`);
      continue;
    }
    for (const s of m[2].split(', ')) if (!sections[m[1]].has(s.slice(1))) problems.push(`requirement cites ${m[1]} ${s}, which has no such section`);
  }
  return problems;
}

function caseFileProblems(file, doc, sections, seen, { stem = basename(file, '.json'), members = CASE_MEMBERS } = {}) {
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
    for (const k of members) if (typeof c[k] !== 'string' || c[k].trim() === '') problems.push(`${at}: ${k} is missing or empty`);
    for (const k of Object.keys(c)) if (!members.includes(k)) problems.push(`${at}: unexpected member "${k}"`);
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
  const sections = load('the headings of the cited documents', () => Object.fromEntries(DOCS.map((d) => [d, sectionNumbers(d)])));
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
  // The stream and voice suites keep their cases beside their own runners. A voice case has no level.
  for (const [file, options] of [['streams/cases.json', { stem: 'stream-adapter' }], ['voice/cases.json', { stem: 'voice-player', members: CASE_MEMBERS.filter((k) => k !== 'level') }]]) {
    if (!isFile(join(here, file))) { skip(file, 'not in this checkout'); continue; }
    const doc = load(file, () => readJson(join(here, file)));
    if (!doc) continue;
    const n = Array.isArray(doc.cases) ? doc.cases.length : 0;
    total += n;
    files.push(file);
    check(`${file}: ${count(n, 'case')}, shape and cited sections`, () => caseFileProblems(file, doc, sections, seen, options));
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
  [/<!(?:ENTITY|ATTLIST)\b/i, 'an entity or attribute declaration'],
  [/<!DOCTYPE\b[^<>\[]*\[/i, 'a DOCTYPE with an internal subset'],
  [/&(?!(?:lt|gt|amp|quot|apos);|#)[a-z]/i, 'an entity that XML does not define'],
  [/<\?xml-stylesheet\b/i, 'an xml-stylesheet processing instruction'],
  [/<\?xml\b[^<>]*\bencoding\s*=\s*["'](?!utf-8["'])/i, 'an encoding other than UTF-8'],
  [/[\0\x1b\uFFFD]/, 'bytes that are not UTF-8 text'],
];
const CSS_FORBIDDEN = [
  [/@import\b/i, 'a CSS @import'],
  [/(?<![\w-])(?:-\w+-)?(?:image-set|image|src)\(/i, 'a CSS function that loads a file'],
];
const XHTML = 'http://www.w3.org/1999/xhtml';
const XML_ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
// Sticky and without nested repeats, so that the screen reads any text in linear time.
const SVG_TAG_NAME = /[^\s\/>"'=]+/y;
const SVG_ATTR = /[\s\/]*([^\s=\/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/y;
const SVG_TAG_END = /[\s\/]*>/y;
const CSS_URL = /url\(\s*(["']?)\s*([^\s"')]*)/gi;
const CSS_URL_END = /\s*(?:(["'])\s*)?\)/y;

/** Whether the text after a `<` is a start tag, not an end tag, comment, declaration or plain text. */
const isTag = (segment) => segment !== '' && !/^[\s\/!?=\d]/.test(segment);

/**
 * The start tags of an SVG text as { name, attrs: [[name, value]], empty, after }, with `broken: true` for one that does
 * not parse; `empty` is true for <tag/>, and `after` is the text up to the next `<`. Every `<` starts a new tag, in comments and CDATA too: XML allows no `<` inside a tag or an attribute
 * value, so a tag that is not closed before the next `<` is broken, and no text can hide a tag from the screen.
 */
function* svgTags(text) {
  for (const segment of text.split('<').slice(1)) {
    if (!isTag(segment)) continue;
    const at = (re, from) => { re.lastIndex = from; return re.exec(segment); };
    const name = at(SVG_TAG_NAME, 0)?.[0] ?? '';
    const attrs = [];
    let pos = name.length;
    for (let a; !at(SVG_TAG_END, pos) && (a = at(SVG_ATTR, pos)); pos = SVG_ATTR.lastIndex) attrs.push([a[1], (a[2] ?? a[3] ?? a[4] ?? '').trim()]);
    const end = at(SVG_TAG_END, pos);
    yield { name, attrs, broken: name === '' || !end, empty: /\/\s*>$/.test(end?.[0] ?? ''), after: end ? segment.slice(pos + end[0].length) : '' };
  }
}

const codePoint = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '\uFFFD');
/** A text with its XML character references read, as a browser reads them before it looks at any CSS. */
const readRefs = (text) => text.replace(/&(?:#x([\da-f]+)|#(\d+)|(lt|gt|amp|quot|apos));?/gi,
  (all, hex, dec, name) => (name ? XML_ENTITIES[name.toLowerCase()] : codePoint(hex ? parseInt(hex, 16) : Number(dec))));
/** A CSS text with its escapes read. */
const readEscapes = (css) => css.replace(/\\(?:([\da-f]{1,6})(?:\r\n|[ \t\n\r\f])?|\r\n|[\n\r\f]|([^]))/gi, (all, hex, char) => (hex ? codePoint(parseInt(hex, 16)) : char ?? ''));

/** What breaks the SVG content rule in one CSS text, read as it stands. */
function cssProblems(css) {
  const problems = CSS_FORBIDDEN.filter(([re]) => re.test(css)).map(([, what]) => `contains ${what}`);
  for (const u of css.matchAll(CSS_URL)) {
    CSS_URL_END.lastIndex = u.index + u[0].length;
    const end = CSS_URL_END.exec(css);
    const closed = end !== null && (end[1] ?? '') === u[1]; // the same quote, or none, then the bracket
    if (!closed || !/^#[^(]*$/.test(u[2])) problems.push(`url(${u[2].slice(0, 200)}) is not a same-document fragment`);
  }
  return problems;
}
const cssProblemsRead = (text) => [readRefs(text), readEscapes(readRefs(text))].flatMap(cssProblems);

/** What breaks the SVG content rule in the attributes of one tag. */
function attrProblems(name, attrs) {
  const problems = [];
  for (const [attr, value] of attrs) {
    const local = attr.split(':').pop().toLowerCase();
    if (/^on/.test(local)) problems.push(`<${name}> carries the event handler ${attr}`);
    if (local === 'href' && !value.startsWith('#') && !/^data:image\//i.test(value)) {
      problems.push(`<${name}> ${attr}="${value}" is neither a #fragment nor a data: image`);
    }
    if (readRefs(value).toLowerCase().includes(XHTML)) problems.push(`<${name}> ${attr} names the XHTML namespace`);
    problems.push(...cssProblemsRead(value));
  }
  return problems;
}

/** What breaks the SVG content rule in one SVG document or fragment; empty when it passes. */
function svgProblems(text) {
  const problems = SVG_FORBIDDEN.filter(([re]) => re.test(text)).map(([, what]) => `contains ${what}`);
  let style = null; // the text of a <style> that has not ended yet
  const endStyle = (closed) => {
    if (!closed) problems.push('<style> holds more than text, so it cannot be screened');
    problems.push(...cssProblemsRead(style));
    style = null;
  };
  const tags = svgTags(text);
  for (const segment of text.split('<').slice(1)) {
    if (style !== null) {
      const cdata = /^!\[CDATA\[([^]*)\]\]>\s*$/.exec(segment);
      if (cdata && style.trim() === '' && !cdata[1].includes(']]>')) { style = cdata[1]; continue; }
      endStyle(segment.startsWith('/'));
    }
    if (!isTag(segment)) continue;
    const tag = tags.next().value;
    if (tag.broken) problems.push(`<${tag.name.slice(0, 40)}> is not a well-formed tag, so it cannot be screened`);
    problems.push(...attrProblems(tag.name, tag.attrs));
    if (tag.name.split(':').pop().toLowerCase() === 'style' && !tag.empty) style = tag.after;
  }
  if (style !== null) endStyle(false);
  return [...new Set([...problems, ...cssProblems(text)])];
}

/**
 * What breaks the SVG content rule in a style definition: in each of its strings, and in the elements that it holds as
 * { type: "element", name, attributes, children }, which are no text to screen until a renderer writes them.
 */
function definitionProblems(node) {
  if (typeof node === 'string') return node.includes('<') ? svgProblems(node) : [...cssProblems(node), ...cssProblemsRead(node)];
  if (Array.isArray(node)) return node.flatMap(definitionProblems);
  if (!isObj(node)) return [];
  const problems = Object.values(node).flatMap(definitionProblems);
  const name = typeof node.name === 'string' ? node.name : '';
  if (node.type === 'element') {
    if (!/^[\w:.-]+$/.test(name)) problems.push(`${JSON.stringify(name.slice(0, 40))} is not an element name`);
    problems.push(...svgProblems(`<${name}/>`));
    if (/^(?:.*:)?style$/i.test(name)) {
      const texts = [node.children ?? []].flat();
      if (!texts.every((c) => isObj(c) && c.type === 'text' && typeof c.value === 'string')) problems.push('<style> holds more than text, so it cannot be screened');
      problems.push(...cssProblemsRead(texts.map((c) => stringsIn(c?.value).join('')).join('')));
    }
  }
  if (isObj(node.attributes)) {
    const attrs = Object.entries(node.attributes).map(([k, v]) => [k, stringsIn(v).join('').trim()]);
    for (const [k] of attrs) if (!/^[\w:.-]+$/.test(k)) problems.push(`${JSON.stringify(k.slice(0, 40))} is not an attribute name`);
    problems.push(...attrProblems(name, attrs));
  }
  return problems;
}

/** How many drawings a mouth file may hold: the reference voice player's own limit. */
const MOUTH_DRAWINGS = 100;

/**
 * What breaks the SVG content rule in a mouth file (SPEC.md §7.10); empty when it passes. Each drawing is screened as the
 * reference voice player puts it together, because one piece alone is not a whole picture. A file with no drawing passes.
 */
function mouthProblems(data) {
  const problems = new Set();
  const { pre, post, rest, listening, lid, mouths, turn } = data;
  if ((lid ?? null) !== null && !(typeof lid === 'string' && /^[\w\s:;.,%()-]*$/.test(lid) && !/url\s*\(/i.test(lid) && cssProblems(lid).length === 0)) {
    problems.add('lid is not plain CSS declarations without an address');
  }
  const drawings = [rest, listening].filter((d) => (d ?? null) !== null).map((d) => [d]);
  if (mouths !== undefined) {
    if (!isObj(mouths)) problems.add('mouths is not an object, so it was not screened');
    else for (const d of Object.values(mouths).flat()) drawings.push([pre, d, post]);
  }
  if (turn !== undefined) {
    const own = isObj(turn) ? turn.own ?? {} : null;
    if (!isObj(own) || !Array.isArray(turn.parts)) problems.add('turn has no list of parts, so it was not screened');
    else {
      const head = Object.entries(own).map(([k, v]) => ` ${k}="${v}"`).join('');
      for (const part of turn.parts) drawings.push([`<svg${head}>`, part?.art, '</svg>']);
    }
  }
  if (drawings.length > MOUTH_DRAWINGS) return [...problems, `${drawings.length} drawings, over ${MOUTH_DRAWINGS}, so they were not screened`];
  for (const pieces of drawings) {
    if (!pieces.every((d) => typeof d === 'string')) { problems.add('a drawing is not text, so it was not screened'); continue; }
    const svg = pieces.join('');
    // Eyes open, and shut. What lid may hold is checked above, so any value shows where it lands.
    for (const drawn of [svg.replaceAll(' data-lid', ''), svg.replaceAll('data-lid', 'style="opacity:0"')]) for (const x of svgProblems(drawn)) problems.add(x);
  }
  return [...problems];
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
      '<style><![CDATA[a>b{fill:url(#g)}]]></style><style/><text>a &lt; b &amp; c &#169; &#x201C;d&#x201D;</text><desc>A small\\image</desc>' +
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
      ['<!DOCTYPE svg [<!ENTITY e SYSTEM "https://example.com/e">]><svg>&e;</svg>', 'entity or attribute declaration'],
      ['<?xml-stylesheet href="https://example.com/s.css"?><svg/>', 'xml-stylesheet'],
    ];
    forbidden.push(
      ['<svg><!-- <x a=" --><rect onload="go()"/></svg>', 'event handler'],
      ['<svg><a b="<rect onload="go()"/></svg>', 'event handler'],
      ['<svg xmlns:_s="http://www.w3.org/2000/svg"><_s:rect onload="go()"/></svg>', 'event handler'],
      ['<svg><rect/onload="go()"/></svg>', 'event handler'],
      ['<svg><rect a="1"onload="go()"/></svg>', 'event handler'],
      ['<svg><rect fill="url(https://example.com/p"/></svg>', 'url('],
      ['<svg><rect fill="url(#a url(https://example.com/p)"/></svg>', 'url('],
      ['<svg><rect width="8"', 'not a well-formed tag'],
      ['<svg><rect fill="&#117;rl(https://example.com/p)"/></svg>', 'url('],
      ['<svg><rect fill="&#x0075;rl(https://example.com/p)"/></svg>', 'url('],
      ['<svg><rect style="fill:u\\72l(https://example.com/p)"/></svg>', 'url('],
      ['<svg><rect style="fill:u&#92;72 l(https://example.com/p)"/></svg>', 'url('],
      ['<svg><style>a{fill:u\\72 l(https://example.com/p)}</style></svg>', 'url('],
      ['<svg><style>&#64;import "x.css";</style></svg>', '@import'],
      ['<svg><style>a{background:\\\n&#105;mage-set("https://example.com/a.png" 1x)}</style></svg>', 'loads a file'],
      ['<svg><style><![CDATA[@\\69mport "x.css";]]></style></svg>', '@import'],
      ['<svg><style>a{fill:u<!-- -->rl(https://example.com/p)}</style></svg>', 'more than text'],
      ['<svg><style><![CDATA[a{fill:u]]>rl(https://example.com/p)}</style></svg>', 'more than text'],
      ['<svg><style>a{fill:red}', 'more than text'],
      ['<svg><style>a{background:image-set("https://example.com/a.png" 1x)}</style></svg>', 'loads a file'],
      ['<svg><style>a{--x:"https://example.com/a.png";background:-webkit-image-set(var(--x) 1x)}</style></svg>', 'loads a file'],
      ['<svg><style>a{background:image("https://example.com/a.png")}</style></svg>', 'loads a file'],
      ['<svg><style>a{background:src("https://example.com/a.png")}</style></svg>', 'loads a file'],
      ['<!DOCTYPE svg [<!ENTITY u "ur">]><svg><rect fill="&u;l(#a)"/></svg>', 'entity or attribute declaration'],
      ['<!DOCTYPE svg [<!ATTLIST rect onload CDATA "go()">]><svg><rect/></svg>', 'entity or attribute declaration'],
      ['<!DOCTYPE svg [ ]><svg/>', 'internal subset'],
      ['<svg><rect fill="url&lpar;https://example.com/p)"/></svg>', 'entity that XML does not define'],
      ['<svg><h:img xmlns:h="http://www.w3.org/1999/xhtml" src="https://example.com/a.png"/></svg>', 'XHTML'],
      ['<svg><h:img xmlns:h="http://www.w3.org/1999/&#120;html" src="https://example.com/a.png"/></svg>', 'XHTML'],
      ['<?xml version="1.0" encoding="ISO-2022-JP"?><svg/>', 'encoding'],
      ['<svg>\uFFFD</svg>', 'not UTF-8'],
      ['<svg>\0</svg>', 'not UTF-8'],
    );
    const problems = svgProblems(clean).map((p) => `refused the clean SVG: ${p}`);
    // Texts that make a backtracking screen quadratic; each is 128 KB, and a linear one reads it in milliseconds.
    for (const part of ['<a ', '<a b', '<a b="', 'url(', 'url( ', 'url(#a ', 'url(#a' + ' '.repeat(128_000), '<!ENTITY ', '<a' + ' '.repeat(500), ' =', '/', '<style>', '<style><![CDATA[', '&#', '&#1', '&#x', '\\', '\\6', '-a', 'image(', '<!DOCTYPE ', '<?xml ', '<a b="&#117;rl("/>']) {
      const start = performance.now();
      svgProblems('<svg ' + part.repeat(Math.ceil(128_000 / part.length)));
      const ms = performance.now() - start;
      if (ms > 2_000) problems.push(`took ${Math.round(ms)} ms over 128 KB of ${JSON.stringify(part.slice(0, 12))}`);
    }
    for (const [svg, expected] of forbidden) if (!svgProblems(svg).some((p) => p.includes(expected))) problems.push(`did not refuse (${expected}): ${svg}`);
    return problems;
  });
  check('the SVG content rule covers the elements and strings of a style definition (SPEC.md §7.3, §7.4)', () => {
    const definition = (node) => ({ canvas: { elements: [{ type: 'element', name: 'g', children: [node] }] } });
    const element = (name, attributes, children) => definition({ type: 'element', name, attributes, children });
    const clean = [
      element('path', { d: 'M0 0h9', fill: { type: 'color', name: 'skin' }, 'clip-path': 'url(#c)' }), element('use', { href: '#c' }),
      element('style', {}, [{ type: 'text', value: '.eye{fill:red}' }]), element('text', {}, [{ type: 'text', value: 'a & b' }]),
    ];
    const refused = {
      'a script': element('script'), 'a <foreignObject>': element('foreignObject'), 'a SMIL element': element('animate'), 'an event handler': element('rect', { onload: 'go()' }),
      'a file in href': element('image', { href: 'https://example.com/a.png' }), 'an address': element('rect', { fill: 'url(https://example.com/p)' }),
      'an escaped address': element('rect', { fill: 'u\\72l(https://example.com/p)' }), 'an address by reference': element('rect', { fill: '&#117;rl(https://example.com/p)' }),
      'an address in parts': element('rect', { fill: ['ur', 'l(https://example.com/p)'] }), 'an @import in parts': element('style', {}, [{ type: 'text', value: '@imp' }, { type: 'text', value: 'ort "x.css";' }]),
      'a component in <style>': element('style', {}, [{ type: 'text', value: 'a{fill:red}' }, { type: 'component', name: 'eyes' }]), 'a variable in <style>': element('style', {}, [{ type: 'text', value: { type: 'variable', name: 'fontFamily' } }]),
      'the XHTML namespace': element('img', { xmlns: 'http://www.w3.org/1999/xhtml' }), 'an element name that is none': element('rect x="1"'), 'an attribute name that is none': element('rect', { 'x="1" onload': 'go()' }),
      'an event handler on a component': definition({ type: 'component', name: 'eyes', attributes: { onclick: 'go()' } }),
      'a fragment': definition('<svg><script>1</script></svg>'), 'a CSS value': definition('image-set("https://example.com/a.png" 1x)'),
    };
    return [
      ...clean.flatMap((d, i) => definitionProblems(d).map((p) => `refused clean definition ${i + 1}: ${p}`)),
      ...Object.entries(refused).filter(([, d]) => definitionProblems(d).length === 0).map(([what]) => `did not refuse ${what}`),
    ];
  });
  check('the SVG content rule covers every drawing in a mouth file (SPEC.md §7.10)', () => {
    const face = (over) => ({ pre: '<svg xmlns="http://www.w3.org/2000/svg"><g data-lid><circle r="4"/></g>', post: '</svg>', rest: '<svg/>', listening: '<svg/>',
      lid: 'transform-box:fill-box;transform-origin:50% 50%;transform:scaleY(.1)', mouths: { closed: '<path d="M0 0h9"/>', open: ['<path d="M0 0h8"/>', '<path d="M0 0h7"/>'] },
      turn: { own: { fill: 'none' }, parts: [{ art: '<path d="M0 0h6"/>' }] }, ...over });
    const bad = '<image href="https://example.com/a.png"/>', clean = [face({}), {}, face({ lid: null, listening: null }),face({ lid: 'opacity:0', turn: undefined }), face({ mouths: Object.fromEntries(Array.from({ length: 97 }, (_, i) => [`m${i}`, ''])) })];
    const refused = {
      'rest': { rest: `<svg>${bad}</svg>` }, 'listening': { listening: `<svg>${bad}</svg>` }, 'pre': { pre: `<svg>${bad}` }, 'post': { post: `${bad}</svg>` },
      'a mouth': { mouths: { open: bad } }, 'a mouth in a list': { mouths: { open: ['', bad] } }, 'a part': { turn: { parts: [{ art: bad }] } },
      'own': { turn: { own: { onload: 'go()' }, parts: [{ art: '' }] } }, 'a script': { mouths: { open: '<script>1</script>' } }, 'an event handler': { mouths: { open: '<g onclick="go()"/>' } },
      'pieces that join up': { pre: '<svg><scr', mouths: { open: 'ipt>1</script>' } }, 'pieces that join up without data-lid': { mouths: { open: '<scr data-lidipt>1</script>' } },
      'an address in lid': { lid: 'fill:url(a.svg)' }, 'a quoted address in lid': { lid: 'background:image-set("https://example.com/a.png" 1x)' }, 'a file function in lid': { lid: 'background:image-set(var(--x) 1x)' }, 'src() in lid': { lid: 'fill:src(var(--x))' }, 'an escape in lid': { lid: 'fill:u\\72l(a.svg)' }, 'a lid that is no text': { lid: 1 },
      'a drawing that is no text': { mouths: { open: 1 } }, 'mouths that are no object': { mouths: 'x' }, 'a turn without parts': { turn: {} }, 'a turn that is null': { turn: null }, 'a missing pre': { pre: undefined },
      'over 100 drawings': { mouths: { open: Array(98).fill('') } },
    };
    return [
      ...clean.flatMap((f, i) => mouthProblems(f).map((p) => `refused clean face ${i + 1}: ${p}`)),
      ...Object.entries(refused).filter(([, over]) => mouthProblems(face(over)).length === 0).map(([what]) => `did not refuse ${what}`),
    ];
  });
  check('only LICENSES, tools, .git and .github may hold no package at the root of packages/', () => {
    const at = (...parts) => join(root, 'packages', ...parts);
    const names = ['.git', '.gitea', '.github', '.github2', '.hidden', 'LICENSES', 'Tools', 'a', 'b', 'empty', 'licenses', 'tools', 'tools2'];
    const found = foldersWithoutPackage(names, at(), [at('a'), at('b', 'inner'), at('empty2')]);
    const expected = ['.gitea', '.github2', '.hidden', 'Tools', 'empty', 'licenses', 'tools2'];
    return found.join() === expected.join() ? [] : [`expected ${expected.join(', ')}; got ${found.join(', ')}`];
  });
  check('a file under packages/ that belongs to no package is found', () => {
    const at = (...parts) => join(root, 'packages', ...parts);
    const files = ['README.md', '.git', 'tools', 'evil.svg', 'readme.md', 'a/README.md', 'a/x/y.svg', 'b/evil.svg', 'b/inner/ok.svg', 'b/inner2/evil.svg', 'tools/x.mjs', 'LICENSES/t.txt', '.git/HEAD', '.github/workflows/ci.yml', '.github', 'b/.github/x.yml', 'empty/x.svg'];
    const found = strayFiles(files, at(), [at('a'), at('b', 'inner')]);
    const expected = ['tools', 'evil.svg', 'readme.md', 'b/evil.svg', 'b/inner2/evil.svg', '.github', 'b/.github/x.yml'];
    return found.join() === expected.join() ? [] : [`expected ${expected.join(', ')}; got ${found.join(', ')}`];
  });
  check('the package sweep measures every file and fails what it cannot measure (SPEC.md §8.4 as of v0.1.0; tamper cases, in memory)', () => {
    const coreStates = new Set(schema.$defs.coreState.enum);
    const coreEvents = new Set(schema.$defs.coreEvent.enum);
    const box = join(here, 'cases'); // any folder serves as the package root here
    const chunk = (type, data) => {
      const head = Buffer.alloc(8);
      head.writeUInt32BE(data.length, 0);
      head.write(type, 4, 'latin1');
      return Buffer.concat([head, data, Buffer.alloc(4)]);
    };
    // A PNG of n bytes: IHDR with the width, then the given chunks, then an IDAT that pads it out, then IEND.
    const png = (width, n, chunks = [], height = width) => {
      const ihdr = Buffer.alloc(13);
      ihdr.writeUInt32BE(width, 0);
      ihdr.writeUInt32BE(height, 4);
      const start = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), ...chunks.map(([t, d]) => chunk(t, d))]);
      return Buffer.concat([start, chunk('IDAT', Buffer.alloc(Math.max(0, n - start.length - 24))), chunk('IEND', Buffer.alloc(0))]);
    };
    const actl = Buffer.alloc(8, 1);
    // A WebP of n bytes: VP8X with the animation flag as given, or a simple VP8 still whose data holds the bytes ANIM.
    const webp = (width, n, kind) => {
      const b = Buffer.alloc(n);
      b.write('RIFF', 0, 'latin1');
      b.writeUInt32LE(n - 8, 4);
      b.write('WEBP', 8, 'latin1');
      if (kind === 'still') {
        b.write('VP8 ', 12, 'latin1');
        b.set([0x9d, 0x01, 0x2a], 23);
        b.writeUInt16LE(width, 26);
        b.writeUInt16LE(width, 28);
        b.write('ANIM', 40, 'latin1');
      } else {
        b.write('VP8X', 12, 'latin1');
        b[20] = kind === 'animated' ? 0x02 : 0;
        b.writeUIntLE(width - 1, 24, 3);
        b.writeUIntLE(width - 1, 27, 3);
      }
      return b;
    };
    // A JPEG of n bytes: an APP0 segment, then a baseline frame header with the width.
    const jpeg = (width, n) => {
      const b = Buffer.alloc(n);
      b.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], 0);
      b.set([0xff, 0xc0, 0x00, 0x11, 0x08], 20);
      b.writeUInt16BE(width, 25);
      b.writeUInt16BE(width, 27);
      return b;
    };
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8"/></svg>';
    const sri = (b) => 'sha256-' + createHash('sha256').update(b).digest('base64');
    // A clean L0 package of eight SVG core states; edit adds to the manifest and the files.
    const l1 = (m, files) => { m.assets.L1 = { formats: ['image/webp', 'image/apng'], files }; };
    // A generator with one sample folder of eight .png core stills, its index and the integrity key that names it.
    const samples = (m, f, size = 10_000, edit = () => {}) => {
      delete m.assets;
      for (const s of coreStates) { delete f[`${s}.svg`]; f[`samples/a/${s}.png`] = png(256, size); }
      const idx = { files: Object.fromEntries([...coreStates].map((s) => [`${s}.png`, sha256Hex(f[`samples/a/${s}.png`])])) };
      m.urls = { index: 'https://example.com/packages/probe/samples/{hash}/index.json' };
      edit(m, f, idx);
      f['samples/a/index.json'] = JSON.stringify(idx);
      m.integrity = Object.fromEntries(Object.keys(f).map((p) => [p, sri(Buffer.from(f[p]))]));
    };
    // Files only the integrity map names; a still that sizes implies; samples named by size; an L3 body of two models.
    const listed = (m, f, n, stem, ext, bytes) => { m.integrity = {}; for (let i = 0; i < n; i++) { const p = `${stem}${i}${ext}`; f[p] = bytes(i); m.integrity[p] = sri(f[p]); } };
    const sized = (m, f, px, actual) => { m.assets.L0.sizes = { 'image/png': [px] }; f[`idle-${px}.png`] = png(actual, 1_000); };
    const named = (px) => (m, f, idx) => {
      m.urls.L0 = 'https://example.com/packages/probe/samples/{hash}/{mode}-{size}.png';
      f[`samples/a/glad-${px}.png`] = png(256, 1_000);
      idx.files[`glad-${px}.png`] = sha256Hex(f[`samples/a/glad-${px}.png`]);
    };
    const model = (m, f, tier, size) => {
      m.body = { model: { file: 'a.glb' } };
      m.budget = { L3: { tier } };
      f['a.glb'] = Buffer.alloc(size);
      f['b.glb'] = Buffer.alloc(size);
      m.integrity = { 'b.glb': 'sha256-' };
    };
    const signed = (signature, n) => { const b = Buffer.alloc(n); b.write(signature, 0, 'latin1'); return b; };
    let noted = 0; // the notes on optional L1 formats, from the last sweep
    const sweep = (edit = () => {}, links = []) => {
      const files = {};
      const m = { assets: { L0: { formats: ['image/svg+xml', 'image/png'], files: {} } } };
      for (const s of coreStates) { m.assets.L0.files[s] = `${s}.svg`; files[`${s}.svg`] = svg; }
      edit(m, files);
      const r = sweepTree(m, memoryTree(files, links), box, coreStates, coreEvents);
      noted = r.uncapped.length;
      return [...r.links, ...r.orphans, ...r.index, ...r.budget];
    };
    const stills = (m, f, n, bytes, prefix = 'x') => {
      m.assets.L0.formats = ['image/png'];
      for (let i = 0; i < n; i++) { m.assets.L0.files[`${prefix}${i}`] = `${prefix}${i}.png`; f[`${prefix}${i}.png`] = bytes(i); }
    };
    const fails = [
      ['a small set is budgeted', (m, f) => { m.assets.L0.small = { files: { idle: 'small/idle.png' } }; f['small/idle.png'] = png(32, 3_000_000); }],
      ['a small set is budgeted as a set', (m, f) => { m.assets.L0.small = { files: {} }; for (const s of coreStates) { m.assets.L0.small.files[s] = `small/${s}.png`; f[`small/${s}.png`] = png(256, 64_001); } }],
      ['a file reached only by an integrity key is budgeted', (m, f) => { const b = png(32, 3_000_000); m.integrity = { 'extra.png': sri(b) }; f['extra.png'] = b; }],
      ['a renderer file with a raster extension is budgeted', (m, f) => { m.renderer = { definition: 'def.png' }; f['def.png'] = png(512, 150_000); }],
      ['a JPEG named .png fails', (m, f) => { m.assets.L0.files.idle = 'idle.png'; f['idle.png'] = jpeg(64, 10_000); }],
      ['a .png the runner cannot read fails', (m, f) => { m.assets.L0.files.idle = 'idle.png'; const b = Buffer.alloc(3_000, 0xff); f['idle.png'] = b; }],
      ['a JPEG still is budgeted', (m, f) => { m.assets.L0.formats = ['image/png', 'image/jpeg']; m.assets.L0.files.glad = 'glad.jpg'; f['glad.jpg'] = jpeg(64, 25_000); }],
      ['a JPEG with no frame header fails', (m, f) => { m.assets.L0.files.glad = 'glad.jpeg'; f['glad.jpeg'] = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]); }],
      ['a GIF fails', (m, f) => { m.assets.L0.files.glad = 'glad.gif'; f['glad.gif'] = Buffer.from('GIF89a\x10\x00\x10\x00', 'latin1'); }],
      ['an AVIF fails', (m, f) => { m.assets.L0.files.glad = 'glad.avif'; const b = Buffer.alloc(32); b.write('ftypavif', 4, 'latin1'); f['glad.avif'] = b; }],
      ['a set file of no measurable format fails', (m, f) => { m.assets.L0.files.glad = 'glad.bin'; f['glad.bin'] = 'x'; }],
      ['acTL inside a text chunk does not make a still a loop', (m, f) => { m.assets.L0.files.idle = 'idle.png'; f['idle.png'] = png(64, 400_000, [['tEXt', Buffer.from('acTL', 'latin1')]]); }],
      ['an animated APNG in an L0 set fails', (m, f) => { m.assets.L0.files.idle = 'idle.png'; f['idle.png'] = png(64, 10_000, [['acTL', actl]]); }],
      ['an animated WebP in an L0 set fails', (m, f) => { m.assets.L0.files.idle = 'idle.webp'; f['idle.webp'] = webp(64, 10_000, 'animated'); }],
      ['samples over the core-state cap fail', (m, f) => samples(m, f, 64_001)],
      ['urls.index that fits no per-avatar index fails', (m, f) => samples(m, f, 10_000, (x) => { x.urls.index += '?v=1'; })],
      ['urls.index naming a folder whose index integrity does not list fails', (m, f) => {
        samples(m, f, 10_000, (x, y) => { x.urls.index = 'https://example.com/packages/probe/samples/1.0.0/{hash}/index.json'; for (const s of coreStates) { y[`samples/1.0.0/a/${s}.png`] = y[`samples/a/${s}.png`]; delete y[`samples/a/${s}.png`]; } });
        f['samples/1.0.0/a/index.json'] = f['samples/a/index.json'];
        delete f['samples/a/index.json'];
        m.integrity = Object.fromEntries(Object.keys(f).map((p) => [p, sri(Buffer.from(f[p]))]));
      }],
      ['urls.index on a path outside packages/ fails', (m, f) => samples(m, f, 10_000, (x) => { x.urls.index = 'https://example.com/{hash}.json'; })],
      ['urls.index with no samples in the package fails', (m) => { m.urls = { index: 'https://example.com/packages/probe/samples/{hash}/index.json' }; }],
      ['an index that lists nothing fails', (m, f) => samples(m, f, 10_000, (x, y, idx) => { idx.files = {}; })],
      ['an index alone in its folder that lists nothing fails', (m, f) => samples(m, f, 10_000, (x, y, idx) => { for (const s of coreStates) delete y[`samples/a/${s}.png`]; idx.files = {}; })],
      ['a sample its index leaves out fails', (m, f) => samples(m, f, 10_000, (x, y, idx) => { delete idx.files['idle.png']; })],
      ['a sample with a stale sha256 fails', (m, f) => samples(m, f, 10_000, (x, y, idx) => { idx.files['idle.png'] = '0'.repeat(64); })],
      ['urls.L1 naming .png does not make stills loops', (m, f) => samples(m, f, 64_001, (x) => { x.urls.L1 = 'https://example.com/packages/probe/samples/{hash}/{state}.png'; })],
      ['300 stills only integrity names fail', (m, f) => listed(m, f, 300, 'e', '.png', () => png(256, 99_000))],
      ['unlisted images over 2 MB together fail', (m, f) => { listed(m, f, 20, 'e', '.png', () => png(256, 100_000)); f['e.svg'] = svg; m.integrity['e.svg'] = sri(Buffer.from(svg)); }],
      ['an unlisted animated image over the still cap fails', (m, f) => listed(m, f, 1, 'e', '.png', () => png(64, 20_001, [['acTL', actl]]))],
      ['a file of no member fails', (m, f) => listed(m, f, 1, 'x', '.bin', () => png(64, 1_000))],
      ['two 60 MB models fail their tier', (m, f) => model(m, f, 'rich', 60_000_000)],
      ['model files over their tier together fail', (m, f) => model(m, f, 'lite', 2_500_001)],
      ['a model with no tier fails', (m, f) => model(m, f, undefined, 1_000)],
      ['a model with no body.model fails', (m, f) => { model(m, f, 'rich', 1_000); delete m.body; }],
      ['an atlas and its data over 2 MB together fail', (m, f) => { m.body = { atlas: { image: 'a.png', data: 'a.json' } }; f['a.png'] = png(2048, 1_900_000); f['a.json'] = Buffer.alloc(100_001, ' '); }],
      ['an atlas that is no raster fails', (m, f) => { m.body = { atlas: { image: 'a.bin' } }; f['a.bin'] = 'x'; }],
      ['a machine over 50 KB fails', (m, f) => { m.body = { machine: 'm.json' }; f['m.json'] = Buffer.alloc(50_001, ' '); }],
      ['a mouth over 128 KB fails', (m, f) => { m.mouth = { set: 'shapes-6', file: 'mouth.json' }; f['mouth.json'] = Buffer.from('{}'.padEnd(128_001)); }],
      ...['page.html', 'x.js', 'mouth.json.html'].map((file) => [`a mouth file named ${file} fails`, (m, f) => { m.mouth = { set: 'shapes-6', file }; m.integrity = { [file]: 'sha256-' }; f[file] = '{}'; }]),
      ...['<script>1</script>', '[]', 'null', ''].map((body) => [`a mouth file holding ${JSON.stringify(body)} fails`, (m, f) => { m.mouth = { set: 'shapes-6', file: 'mouth.json' }; f['mouth.json'] = body; }]),
      ['a mouth file no mouth member names fails', (m, f) => listed(m, f, 1, 'mouth', '.json', () => Buffer.from('{}'))],
      ['a 90 KB still of 50,000 px fails', (m, f) => { m.assets.L0.files.glad = 'glad.png'; f['glad.png'] = png(50_000, 90_000); }],
      ['a still 2049 px high fails', (m, f) => { m.assets.L0.files.glad = 'glad.png'; f['glad.png'] = png(64, 10_000, [], 2049); }],
      ['a loop over 2048 px fails', (m, f) => { l1(m, { idle: 'l.webp' }); f['l.webp'] = webp(2049, 1_000, 'animated'); }],
      ['an atlas over 2048 px fails', (m, f) => { m.body = { atlas: { image: 'a.png' } }; f['a.png'] = png(2049, 1_000); }],
      ['a still of another size than its name and sizes say fails', (m, f) => sized(m, f, 64, 63)],
      ['a still as wide as its name says but not as high fails', (m, f) => { sized(m, f, 64, 64); f['idle-64.png'] = png(64, 1_000, [], 65); }],
      ['a sample of another size than its name says fails', (m, f) => samples(m, f, 10_000, named(512))],
      ['an SVG over 128 KB fails', (m, f) => { f['idle.svg'] = Buffer.alloc(128_001, ' '); }],
      ['a loop over 512 KiB fails', (m, f) => { l1(m, { idle: 'l.webp' }); f['l.webp'] = webp(256, 512 * 1024 + 1, 'animated'); }],
      ['an L1 set over 2 MB fails', (m, f) => { l1(m, {}); for (let i = 0; i < 5; i++) { m.assets.L1.files[`x-${i}`] = `l${i}.webp`; f[`l${i}.webp`] = webp(256, i === 4 ? 400_001 : 400_000, 'animated'); } }],
      ['a Lottie file over 64 KB fails', (m, f) => { l1(m, { idle: 'l.json' }); f['l.json'] = Buffer.alloc(64_001, ' '); }],
      ['Lottie files over 2 MB in an L1 set fail', (m, f) => { l1(m, {}); for (let i = 0; i < 32; i++) { m.assets.L1.files[`x-${i}`] = `l${i}.json`; f[`l${i}.json`] = Buffer.alloc(62_501, ' '); } }],
      ['Rive files over 2 MB fail, in and out of sets together', (m, f) => { l1(m, { idle: 'l.riv' }); f['l.riv'] = signed('RIVE', 1_000_000); f['extra.riv'] = signed('RIVE', 1_000_001); m.integrity = { 'extra.riv': sri(f['extra.riv']) }; }],
      ['a dotLottie file over 2 MB fails', (m, f) => { l1(m, { idle: 'l.lottie' }); f['l.lottie'] = signed('PK\x03\x04', 2_000_001); }],
      ['a misnamed .riv fails', (m, f) => { l1(m, { idle: 'l.riv' }); f['l.riv'] = png(64, 1_000); }],
      ['a .lottie the runner cannot read fails', (m, f) => { l1(m, { idle: 'l.lottie' }); f['l.lottie'] = ''; }],
      ['a Rive file in an L0 set fails', (m, f) => { m.assets.L0.files.idle = 'l.riv'; f['l.riv'] = signed('RIVE', 1_000); }],
      ['an atlas over 2 MB fails', (m, f) => { m.body = { atlas: { image: 'atlas.png' } }; f['atlas.png'] = png(2048, 2_000_001); }],
      ['ANIM inside a WebP still does not make it a loop', (m, f) => { m.assets.L0.formats = ['image/png', 'image/webp']; m.assets.L0.files.idle = 'idle.webp'; f['idle.webp'] = webp(64, 400_000, 'still'); }],
      ['a symbolic link fails', () => {}, ['stray.txt']],
      ['a still over 20 KB at 64 px fails', (m, f) => { m.assets.L0.files.idle = 'big.png'; f['big.png'] = png(64, 20_001); delete f['idle.svg']; }],
      ['a core-state set over 512 KB fails', (m, f) => { for (const s of coreStates) { m.assets.L0.files[s] = `${s}.png`; f[`${s}.png`] = png(256, 64_001); delete f[`${s}.svg`]; } }],
      ['a whole L0 set over 2 MB fails', (m, f) => stills(m, f, 25, (i) => png(256, i === 24 ? 80_001 : 80_000))],
      ['13 state and mood clips fail', (m, f) => { m.assets.L1 = { formats: ['image/webp'], files: {} }; for (let i = 0; i < 13; i++) { m.assets.L1.files[`x-${i}`] = `l${i}.webp`; f[`l${i}.webp`] = webp(256, 1_000, 'animated'); } }],
      ['two clips for one event fail', (m, f) => { m.assets.L1 = { formats: ['image/webp'], files: { greet: ['g1.webp', 'g2.webp'] } }; f['g1.webp'] = webp(256, 1_000, 'animated'); f['g2.webp'] = webp(256, 1_000, 'animated'); }],
    ];
    const passes = [
      ['the clean package', () => {}],
      ['a whole L0 set of exactly 2 MB, each file counted once', (m, f) => stills(m, f, 25, () => png(256, 80_000))],
      ['1.14 MB of .png stills named in a set whose formats imply .png', (m, f) => stills(m, f, 12, () => png(256, 95_000))],
      ['a JPEG still of 20 KB at 64 px', (m, f) => { m.assets.L0.formats = ['image/png', 'image/jpeg']; m.assets.L0.files.glad = 'glad.jpg'; f['glad.jpg'] = jpeg(64, 20_000); }],
      ['small L0 stills whose data spells acTL or ANIM are stills', (m, f) => { m.assets.L0.formats.push('image/webp'); f['idle.png'] = png(64, 10_000, [['tEXt', Buffer.from('acTL', 'latin1')]]); f['idle.webp'] = webp(64, 10_000, 'still'); }],
      ['a small L0 still with acTL after its IDAT is a still', (m, f) => { const b = png(64, 1_000); f['idle.png'] = Buffer.concat([b.subarray(0, b.length - 12), chunk('acTL', actl), b.subarray(b.length - 12)]); }],
      ['an APNG with acTL before IDAT is a loop', (m, f) => { l1(m, { idle: 'l.apng' }); f['l.apng'] = png(64, 512 * 1024, [['acTL', actl]]); }],
      ['20 unlisted stills of exactly 2 MB', (m, f) => listed(m, f, 20, 'e', '.png', () => png(256, 100_000))],
      ['a raster of 2048 px', (m, f) => { m.assets.L0.files.glad = 'glad.png'; f['glad.png'] = png(2048, 90_000); }],
      ['a still with the pixels its name says', (m, f) => sized(m, f, 64, 64)],
      ['samples with the pixels their names say', (m, f) => samples(m, f, 10_000, named(256))],
      ['an L3 package at its tier cap', (m, f) => model(m, f, 'lite', 2_500_000)],
      ['an L2 body with its atlas at 2 MB and its machine at 50 KB', (m, f) => { m.body = { atlas: { image: 'a.png', data: 'a.json' }, machine: 'm.json' }; f['a.png'] = png(2048, 1_900_000); f['a.json'] = Buffer.alloc(100_000, ' '); f['m.json'] = Buffer.alloc(50_000, ' '); }],
      ['a mouth at 128 KB', (m, f) => { m.mouth = { set: 'shapes-6', file: 'mouth.json' }; f['mouth.json'] = Buffer.from('{}'.padEnd(128_000)); }],
      ['a mouth of another shape is ignored', (m) => { m.mouth = 'smile'; }],
      ['a generator whose index lists its samples', (m, f) => samples(m, f, 64_000)],
      ['an SVG, an L1 set, a Lottie file and an atlas at their exact caps', (m, f) => { f['idle.svg'] = Buffer.alloc(128_000, ' '); l1(m, { greet: 'l.json' }); f['l.json'] = Buffer.alloc(64_000, ' '); for (let i = 0; i < 5; i++) { m.assets.L1.files[`x-${i}`] = `l${i}.webp`; f[`l${i}.webp`] = webp(256, 400_000, 'animated'); } m.body = { atlas: { image: 'atlas.png' } }; f['atlas.png'] = png(2048, 2_000_000); }],
      ['an animated WebP (VP8X flag) is a loop', (m, f) => { m.assets.L1 = { formats: ['image/webp'], files: { idle: 'idle.webp' } }; f['idle.webp'] = webp(256, 400_000, 'animated'); }],
      ['12 state and mood clips and one per event', (m, f) => { m.assets.L1 = { formats: ['image/webp'], files: { greet: 'g.webp' } }; f['g.webp'] = webp(256, 1_000, 'animated'); for (let i = 0; i < 12; i++) { m.assets.L1.files[`x-${i}`] = `l${i}.webp`; f[`l${i}.webp`] = webp(256, 1_000, 'animated'); } }],
    ];
    const problems = [];
    // An orphan left by an edit is not the failure a case is about, so it does not count as one.
    for (const [name, edit, links] of fails) if (sweep(edit, links).every((p) => p.includes('is reached by nothing'))) problems.push(`passed, should fail: ${name}`);
    for (const [name, edit] of passes) { const p = sweep(edit); if (p.length) problems.push(`failed, should pass: ${name} (${p[0]})`); }
    const both = sweep((m, f) => {
      l1(m, { idle: 'l.webp' });
      m.assets.L1.formats.push('application/zip+dotlottie', 'application/x-rive');
      f['l.webp'] = webp(256, 1_000, 'animated');
      f['l.lottie'] = signed('PK\x03\x04', 2_000_000);
      f['l.riv'] = signed('RIVE', 2_000_000);
    });
    const bothNoted = noted;
    sweep((m, f) => { l1(m, { idle: 'l.json' }); f['l.json'] = '{}'; });
    if (noted !== 1) problems.push('a Lottie file should get the note that its content is not screened');
    if (both.length || bothNoted !== 2) problems.push(`dotLottie and Rive siblings at exactly 2 MB each should pass with a note per format (${both[0] ?? `${bothNoted} notes`})`);
    return problems;
  });
}

// ------------------------------------------------------------------------------------------------ 4. resolver vectors

function vectorChecks() {
  const file = load('resolver/vectors.json', () => readJson(join(root, 'resolver', 'vectors.json')));
  if (!file) return;
  for (const v of file.vectors) {
    check(`vector: ${v.name}`, () => vectorProblems(v));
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
  if (mouthFile(m)) add('mouth.file', m.mouth.file);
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
    if (!isPackageFile(pkgRoot, e.file)) {
      problems.push(`${e.where}: ${e.file} is not on disk`);
      continue;
    }
    const size = lstatSync(file).size;
    if (size > READ_LIMIT) {
      problems.push(`${e.where}: ${e.file} is ${kb(size)}, over the ${kb(READ_LIMIT)} the runner reads, so it was not hashed`);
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
  const present = fileRefs.filter((p) => isPackageFile(pkgRoot, p));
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
  const mouth = present.includes(mouthFile(m)) ? mouthFile(m) : null;
  if (svgs.size === 0 && !definition && !mouth) {
    skip(`${name}: SVG content rule`, 'the package has no SVG files, no style definition and no mouth file');
    return;
  }
  check(`${name}: SVG content rule (${count(svgs.size, 'SVG file')}${definition ? `, and the fragments in ${definition}` : ''}${mouth ? `, and the drawings in ${mouth}` : ''})`, () => {
    const problems = [];
    for (const p of [...svgs].sort(byCodeUnit)) {
      const { size } = lstatSync(join(pkgRoot, p));
      if (size > BUDGET.svg) problems.push(`${p}: ${kb(size)} is over the 128 KB an SVG may be, so it was not screened`);
      else for (const x of svgProblems(readFileSync(join(pkgRoot, p), 'utf8'))) problems.push(`${p}: ${x}`);
    }
    if (definition && lstatSync(join(pkgRoot, definition)).size > READ_LIMIT) problems.push(`${definition}: over the ${kb(READ_LIMIT)} the runner reads, so it was not screened`);
    else if (definition) {
      for (const x of new Set(definitionProblems(readJson(join(pkgRoot, definition))))) problems.push(`${definition}: ${x}`);
    }
    if (mouth && lstatSync(join(pkgRoot, mouth)).size > BUDGET.mouth) problems.push(`${mouth}: over 128 KB, so it was not screened`);
    else if (mouth) {
      const data = readJson(join(pkgRoot, mouth));
      problems.push(...(isObj(data) ? mouthProblems(data) : ['does not hold a JSON object']).map((x) => `${mouth}: ${x}`));
    }
    return problems;
  });
}

/** Whether path is git's own folder at the root of packages/. No walk enters it: a branch is stored there as a file of its name. */
const isGitFolder = (packages, path) => path === join(packages, '.git');

// Every folder under packages/, at any depth, that holds an avatar.json; node_modules and dist are skipped,
// symbolic links are not followed. A package inside another is found too and is its own package.
function packageRoots() {
  const roots = [];
  const packages = join(root, 'packages');
  const visit = (dir) => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => byCodeUnit(a.name, b.name));
    if (entries.some((e) => e.isFile() && e.name === 'avatar.json')) roots.push(dir);
    for (const e of entries) if (e.isDirectory() && e.name !== 'node_modules' && e.name !== 'dist' && !isGitFolder(packages, join(dir, e.name))) visit(join(dir, e.name));
  };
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
// are measured for L0 and L1 as SPEC.md §8.4 reads as of v0.1.0, over every file. A file is reached when the
// manifest names it (fileReferences), when a set implies it (a file's `-<size>.png` siblings for each
// `sizes['image/png']` entry; for each entry of a set's `formats`, the sibling with that format's extension, so
// an `.apng` beside a `.webp` is reached), when a per-avatar index.json lists it, or when it is the manifest or a
// document at the package root. A symbolic link anywhere under packages/ is a failure, and is never followed.
// The closed list of root documents: README, LICENCES, LICENSE, THIRD-PARTY or VENDOR as .md or .txt, and checks.json.
const PACKAGE_DOC = /^(avatar\.json|checks\.json|(README|LICENCES|LICENSE|THIRD-PARTY|VENDOR)\.(md|txt))$/i;
const FORMAT_EXT = { 'image/png': '.png', 'image/apng': '.apng', 'image/webp': '.webp', 'image/jpeg': '.jpg', 'image/svg+xml': '.svg', 'image/gif': '.gif', 'image/avif': '.avif', 'application/json': '.json', 'application/json+lottie': '.json', 'application/zip+dotlottie': '.lottie', 'application/x-rive': '.riv' };
const BUDGET = { stillSmall: 20_000, stillLarge: 100_000, svg: 128_000, l0Set: 512_000, l0All: 2_000_000, loop: 512 * 1024, lottie: 64_000, l1Package: 2_000_000, l1Clips: 12, atlas: 2_000_000, machine: 50_000, mouth: 128_000, unlisted: 2_000_000, side: 2048 };
const L3_DOWNLOAD = { lite: 5_000_000, standard: 10_000_000, rich: 50_000_000 }; // by budget.L3.tier
const MODEL_EXT = ['.glb', '.gltf', '.vrm', '.vrma']; // a model, its variants and its animation files
// The raster extensions and the format their bytes must be. GIF and AVIF are formats of no L0 or L1 set and the
// runner has no reader for them, so a file with either extension fails.
const RASTER_EXT = { '.png': 'png', '.apng': 'png', '.webp': 'webp', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.gif': 'gif', '.avif': 'avif' };
// The optional L1 formats (SPEC.md §6.1) that 0.1 gives no per-file cap: the signature their bytes must start with.
// Their files count toward 2 MB per format over the whole package, and a note says that no per-file cap applies.
const UNCAPPED_L1 = { '.lottie': { name: 'dotLottie', signature: 'PK\x03\x04' }, '.riv': { name: 'Rive', signature: 'RIVE' } };
const HEAD_BYTES = 256 * 1024; // the bytes read to size a raster; a header that does not fit in them cannot be read
const READ_LIMIT = 64 * 1024 * 1024; // a file larger than this fails by its size and is never read
const kb = (n) => `${(n / 1000).toFixed(1)} KB`;
const sha256Hex = (b) => createHash('sha256').update(b).digest('hex');
const extOf = (p) => extname(p).toLowerCase();

// Raster facts without a decoder, from the first bytes of a file: its format by signature, its pixel width and height, and
// whether it is animated. PNG: IHDR must be the first chunk; the chunks are walked by length and type, and the
// file is animated only when an acTL chunk comes before the first IDAT (bytes that spell acTL inside another
// chunk are skipped over). WebP: the width from the VP8X, VP8 or VP8L header; animated only when the VP8X
// animation flag is set. JPEG: the width from the first start-of-frame segment, found by walking the segments;
// never animated. GIF and AVIF are recognised by signature only. Anything else yields null.
function pngFacts(b) {
  if (b.length < 33 || b.readUInt32BE(8) !== 13 || b.toString('latin1', 12, 16) !== 'IHDR') return null;
  const width = b.readUInt32BE(16), height = b.readUInt32BE(20);
  let animated = false;
  for (let at = 8; at + 8 <= b.length;) {
    const type = b.toString('latin1', at + 4, at + 8);
    if (!/^[A-Za-z]{4}$/.test(type) || type === 'IDAT' || type === 'IEND') break;
    if (type === 'acTL') { animated = true; break; }
    at += 12 + b.readUInt32BE(at);
  }
  return width > 0 && height > 0 ? { kind: 'png', width, height, animated } : null;
}
function webpFacts(b) {
  if (b.length < 30) return null;
  const chunk = b.toString('latin1', 12, 16);
  if (chunk === 'VP8X') return { kind: 'webp', width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3), animated: (b[20] & 0x02) !== 0 };
  if (chunk === 'VP8 ' && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
    const width = b.readUInt16LE(26) & 0x3fff, height = b.readUInt16LE(28) & 0x3fff;
    return width > 0 && height > 0 ? { kind: 'webp', width, height, animated: false } : null;
  }
  if (chunk === 'VP8L' && b[20] === 0x2f) return { kind: 'webp', width: 1 + (b.readUInt16LE(21) & 0x3fff), height: 1 + ((b.readUInt32LE(21) >>> 14) & 0x3fff), animated: false };
  return null;
}
const JPEG_SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
function jpegFacts(b) {
  for (let at = 2; at + 4 <= b.length;) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1];
    if (marker === 0xff) { at += 1; continue; } // fill byte
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { at += 2; continue; } // markers with no length
    if (marker === 0xd9 || marker === 0xda) return null; // end of image or start of scan before any frame header
    const length = b.readUInt16BE(at + 2);
    if (length < 2) return null;
    if (JPEG_SOF.has(marker)) {
      if (at + 9 > b.length) return null;
      const width = b.readUInt16BE(at + 7), height = b.readUInt16BE(at + 5);
      return width > 0 && height > 0 ? { kind: 'jpeg', width, height, animated: false } : null;
    }
    at += 2 + length;
  }
  return null;
}
function rasterFacts(b) {
  if (b.length >= 8 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) return pngFacts(b);
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return webpFacts(b);
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return jpegFacts(b);
  if (b.length >= 6 && /^GIF8[79]a$/.test(b.toString('latin1', 0, 6))) return { kind: 'gif' };
  if (b.length >= 12 && b.toString('latin1', 4, 8) === 'ftyp' && /^avi[fs]$/.test(b.toString('latin1', 8, 12))) return { kind: 'avif' };
  return null;
}

const isImage = (p) => extOf(p) === '.svg' || Object.hasOwn(RASTER_EXT, extOf(p));
const siblingWith = (p, ext) => p.slice(0, p.length - extname(p).length) + ext;

/**
 * One file's §8.4 budget, by its role and extension: SVG ≤ 128 KB; a loop ≤ 512 KiB; a still ≤ 20 KB at 64 px or
 * less, else ≤ 100 KB; a Lottie file in an L1 set ≤ 64 KB. A loop is a file of an L1 set or a sample with the
 * extension of urls.L1 (.webp or .apng) or .apng (a loop that holds one frame may encode as a single still page, so
 * the header cannot decide it). An animated file with the role of a still is a failure, and an image outside every
 * set is held to the caps of a still. A file with a raster extension, or any file of a set or an index, that the
 * runner cannot measure is a failure: a header it cannot read (dotLottie and Rive files, which have no per-file cap,
 * must carry their signature), bytes of another format than the extension says, GIF or AVIF, or a set file of a
 * format with no byte budget here. Returns { problem, facts }, facts null when the file is not a measured raster.
 */
function fileBudget(f) {
  const { rel, size } = f;
  const ext = extOf(rel);
  if (size > READ_LIMIT) return { problem: `${rel}: ${kb(size)} is over the ${kb(READ_LIMIT)} the runner reads, so it was not measured`, facts: null };
  if (f.role === 'atlas' && !Object.hasOwn(RASTER_EXT, ext)) return { problem: `${rel}: body.atlas.image is not a raster the runner can measure`, facts: null };
  if (ext === '.svg') return { problem: size > BUDGET.svg ? `${rel}: SVG ${kb(size)} is over 128 KB` : null, facts: null };
  const inSet = f.role === 'still' || f.role === 'loop';
  if (Object.hasOwn(UNCAPPED_L1, ext)) {
    const { name, signature } = UNCAPPED_L1[ext];
    if (f.role === 'still') return { problem: `${rel}: ${name} is an L1 format, not one of an L0 set`, facts: null };
    const signed = f.head().toString('latin1', 0, signature.length) === signature;
    return { problem: signed ? null : `${rel}: named ${ext} but its bytes are not ${name}, so it cannot be measured`, facts: null };
  }
  if (!Object.hasOwn(RASTER_EXT, ext)) {
    if (f.role === 'loop' && ext === '.json') return { problem: size > BUDGET.lottie ? `${rel}: Lottie ${kb(size)} is over 64 KB` : null, facts: null };
    if (inSet) return { problem: `${rel}: a set file the runner cannot measure (no §8.4 byte budget for ${ext || 'a file with no extension'} here)`, facts: null };
    return { problem: null, facts: null };
  }
  const facts = rasterFacts(f.head());
  const want = RASTER_EXT[ext];
  if (want === 'gif' || want === 'avif') return { problem: `${rel}: ${want.toUpperCase()} is not a format of an L0 or L1 set, and the runner cannot measure it`, facts: null };
  if (!facts) return { problem: `${rel}: the runner cannot read its ${ext} header, so it cannot be measured`, facts: null };
  if (facts.kind !== want) return { problem: `${rel}: named ${ext} but its bytes are ${facts.kind.toUpperCase()}, so it cannot be measured`, facts: null };
  if (f.role === 'atlas') return { problem: null, facts }; // outsideSetProblems holds it to 2 MB with its data file
  if (f.role === 'still' && facts.animated) return { problem: `${rel}: an L0 still is animated; L0 is the static level`, facts };
  if (f.role === 'loop') return { problem: size > BUDGET.loop ? `${rel}: loop ${kb(size)} is over 512 KiB` : null, facts: { ...facts, loop: true } };
  const small = facts.width <= 64;
  const limit = small ? BUDGET.stillSmall : BUDGET.stillLarge;
  return { problem: size > limit ? `${rel}: still ${kb(size)} at ${facts.width} px is over ${small ? '20' : '100'} KB` : null, facts };
}

/**
 * One avatar's set (mode → files) against the set budgets of SPEC.md §8.4 as of v0.1.0: the L0 set of the eight
 * core states per format (mood and event stills are extra, a note when they push the total past 512 KB), the whole
 * L0 set per format at most 2 MB (with mood, event and extension stills, which no count limits), the L1
 * set per format, at most 12 state and mood clips, and at most one clip per event. A clip is one animated file
 * stem, so the .webp and .apng of the same loop are one clip. A file counts once in a total however many modes or
 * implied paths reach it, and it counts toward the core states when any of its modes is one. Files that could not
 * be measured are left out here; each is already a failure of its own.
 */
function setBudgetProblems(label, files, measured, coreStates, coreEvents, notes) {
  const problems = [];
  const l0 = new Map(), l0All = new Map(), l1 = new Map(), clips = new Map(); // clips: mode → set of stems
  const byRel = new Map();
  for (const f of files) {
    if (!byRel.has(f.rel)) byRel.set(f.rel, { f, modes: new Set() });
    byRel.get(f.rel).modes.add(f.mode);
  }
  for (const [rel, { f, modes }] of byRel) {
    const ext = extOf(rel);
    const facts = measured.get(rel);
    if (facts?.loop) {
      l1.set(ext, (l1.get(ext) ?? 0) + f.size);
      for (const mode of modes) {
        if (!clips.has(mode)) clips.set(mode, new Set());
        clips.get(mode).add(rel.slice(0, rel.length - ext.length));
      }
      continue;
    }
    if (ext === '.json' && f.role === 'loop') l1.set(ext, (l1.get(ext) ?? 0) + f.size); // Lottie
    if (ext !== '.svg' && !facts) continue;
    l0All.set(ext, (l0All.get(ext) ?? 0) + f.size);
    if ([...modes].some((mode) => coreStates.has(mode))) l0.set(ext, (l0.get(ext) ?? 0) + f.size);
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

/**
 * A package's files, read from disk without following links: rel → { size, head(), read() } for regular files,
 * and the paths of symbolic links and of anything else that is neither a file nor a folder. Sizes come from
 * lstat, before any byte is read. Folders of a package inside this one are left to that package.
 */
function diskTree(dir, inner) {
  const files = new Map(), links = [], others = [];
  const visit = (abs) => {
    for (const name of readdirSync(abs).sort(byCodeUnit)) {
      const p = join(abs, name);
      const rel = relative(dir, p).split(sep).join('/');
      const st = lstatSync(p);
      if (st.isSymbolicLink()) links.push(rel);
      else if (st.isDirectory()) { if (!inner.includes(rel + '/')) visit(p); }
      else if (st.isFile()) {
        files.set(rel, {
          size: st.size,
          head: () => {
            const b = Buffer.alloc(Math.min(st.size, HEAD_BYTES));
            const fd = openSync(p, 'r');
            try { return b.subarray(0, readSync(fd, b, 0, b.length, 0)); } finally { closeSync(fd); }
          },
          read: () => {
            if (st.size > READ_LIMIT) throw new Error(`${rel} is over the ${kb(READ_LIMIT)} the runner reads`);
            return readFileSync(p);
          },
        });
      } else others.push(rel);
    }
  };
  visit(dir);
  return { files, links, others };
}

/** The same shape from memory, for the runner's own tamper checks: { rel: Buffer | string }. */
function memoryTree(contents, links = []) {
  const files = new Map();
  for (const [rel, body] of Object.entries(contents)) {
    const b = Buffer.isBuffer(body) ? body : Buffer.from(body);
    files.set(rel, { size: b.length, head: () => b.subarray(0, HEAD_BYTES), read: () => b });
  }
  return { files, links, others: [] };
}

/**
 * The files outside every set (SPEC.md §8.4): each is an image, which counts toward one 2 MB total for the package,
 * or is reached by a member that accounts for it. The atlas image and its data are together at most 2 MB, the
 * machine 50 KB, the mouth pictures (§7.10) 128 KB, and the model files (body.model.file and every other .glb, .gltf, .vrm or .vrma) together the
 * download cap of budget.L3.tier. Renderer files, index files and documents have no cap in §8.4. Any other file,
 * such as one only an integrity key names, belongs to no budget and is a failure.
 */
function outsideSetProblems(m, tree, outside, indexFiles) {
  const problems = [];
  const body = isObj(m.body) ? m.body : {};
  const total = (paths) => paths.reduce((n, p) => n + (tree.files.get(p)?.size ?? 0), 0);
  const members = (o, keys) => (isObj(o) ? keys.map((k) => o[k]).filter((v) => typeof v === 'string') : []);

  const atlasFiles = [...new Set(members(body.atlas, ['image', 'data']))];
  if (total(atlasFiles) > BUDGET.atlas) problems.push(`body.atlas: image and data are ${kb(total(atlasFiles))}, over 2 MB`);
  const machine = members(body, ['machine']);
  if (total(machine) > BUDGET.machine) problems.push(`${machine[0]}: machine ${kb(total(machine))} is over 50 KB`);
  const mouth = [mouthFile(m)].filter((p) => tree.files.has(p));
  if (total(mouth) > BUDGET.mouth) problems.push(`${mouth[0]}: mouth ${kb(total(mouth))} is over 128 KB`);
  else for (const p of mouth) {
    let holds = null;
    try { holds = JSON.parse(tree.files.get(p).read().toString('utf8')); } catch { /* reported below */ }
    if (!isObj(holds)) problems.push(`${p}: the mouth file does not hold a JSON object`);
  }

  const modelMember = members(body.model, ['file']);
  const models = [...tree.files.keys()].filter((p) => modelMember.includes(p) || MODEL_EXT.includes(extOf(p)));
  if (models.length && modelMember.length === 0) problems.push(`${models[0]}: a model file, but the manifest has no body.model, so no budget covers it`);
  else if (models.length) {
    const tier = m.budget?.L3?.tier;
    if (typeof tier !== 'string' || !Object.hasOwn(L3_DOWNLOAD, tier)) problems.push('body.model: budget.L3.tier is not lite, standard or rich, so the model has no download cap to fit');
    else if (total(models) > L3_DOWNLOAD[tier]) problems.push(`body.model: ${count(models.length, 'model file')}, ${kb(total(models))}, over the ${L3_DOWNLOAD[tier] / 1e6} MB download of the ${tier} tier`);
  }

  const marks = members(m.license, ['marks']).filter((p) => /\.(md|txt)$/i.test(p));
  const accounted = new Set([...atlasFiles, ...machine, ...mouth, ...models, ...marks, ...indexFiles, ...members(m.renderer, ['entry', 'definition', 'descriptor'])]);
  const images = outside.filter((p) => isImage(p) && !atlasFiles.includes(p));
  if (total(images) > BUDGET.unlisted) problems.push(`package: ${count(images.length, 'image')} outside every set, ${kb(total(images))} in total, over 2 MB`);
  for (const p of outside) {
    if (isImage(p) || accounted.has(p) || Object.hasOwn(UNCAPPED_L1, extOf(p)) || (!p.includes('/') && PACKAGE_DOC.test(p))) continue;
    problems.push(`${p}: outside every set, and no manifest member with a budget reaches it`);
  }
  return problems;
}

/**
 * The sweep of one package's files against its manifest, on disk or in memory. Every regular file is measured once
 * by fileBudget: the files of sets and indexes by their role, every other file by its extension (body.atlas.image
 * as an atlas) and by outsideSetProblems. No raster is over 2048 px on a side, and a still whose name carries one of
 * its set's sizes, or the {size} of urls.L0, has exactly that many pixels on each side. Returns the problems of each check, the notes, and how many sets and other files were measured.
 */
function sweepTree(m, tree, pkgRoot, coreStates, coreEvents) {
  const out = { links: [], orphans: [], index: [], budget: [], notes: [], uncapped: [], sets: 0, others: 0, indexed: 0, indexSets: 0 };
  for (const rel of tree.links) out.links.push(`${rel} is a symbolic link; packages carry files, not links`);
  for (const rel of tree.others) out.links.push(`${rel} is neither a file nor a folder`);
  const onDisk = [...tree.files.keys()];
  const present = (p) => tree.files.has(p);
  const reached = new Set(onDisk.filter((p) => !p.includes('/') && PACKAGE_DOC.test(p)));
  for (const r of fileReferences(m)) if (r.file && safePath(pkgRoot, r.path)) reached.add(r.path);

  // Instance sets: assets.L0 and assets.L1, each with its small set as a set of its own.
  const instanceSets = []; // { label, files: [{ mode, rel, role }] }
  if (isObj(m.assets)) {
    for (const level of ['L0', 'L1']) {
      const set = m.assets[level];
      if (!isObj(set)) continue;
      for (const [s, label] of [[set, `assets.${level}`], [set.small, `assets.${level}.small`]]) {
        if (!isObj(s)) continue;
        const files = [];
        for (const [mode, v] of Object.entries(isObj(s.files) ? s.files : {})) {
          for (const p of Array.isArray(v) ? v : [v]) {
            if (typeof p !== 'string' || !safePath(pkgRoot, p)) continue;
            const implied = new Set([p]);
            const sizes = [s.sizes?.['image/png'] ?? set.sizes?.['image/png'] ?? []].flat().filter(Number.isInteger);
            for (const px of sizes) implied.add(siblingWith(p, `-${px}.png`));
            for (const f of [s.formats ?? set.formats ?? []].flat()) if (typeof f === 'string' && Object.hasOwn(FORMAT_EXT, f)) implied.add(siblingWith(p, FORMAT_EXT[f]));
            for (const q of implied) {
              if (!safePath(pkgRoot, q)) continue;
              reached.add(q);
              const named = Number(/-(\d+)\.png$/i.exec(q)?.[1]); // NaN when the name carries no size
              if (present(q)) files.push({ mode, rel: q, role: level === 'L1' ? 'loop' : 'still', px: sizes.includes(named) ? named : null });
            }
          }
        }
        if (files.length) instanceSets.push({ label, files });
      }
    }
  }

  // Generator samples: the per-avatar indexes are the integrity keys that fit the local form of urls.index.
  const avatarSets = [];
  // Only the loop extensions count, so that urls.L1 cannot turn .png stills into loops.
  const l1Named = typeof m.urls?.L1 === 'string' ? extOf(m.urls.L1.replace(/[?#].*$/, '')) : null;
  const l1Ext = l1Named === '.webp' || l1Named === '.apng' ? l1Named : null;
  const sizeNamed = typeof m.urls?.L0 === 'string' && m.urls.L0.includes('-{size}');
  const indexFiles = new Set(); // the per-avatar and top-level index.json files
  const localIndex = typeof m.urls?.index === 'string' ? m.urls.index.replace(/^.*?\/packages\/[^/]+\//, '') : null;
  if (localIndex && localIndex !== m.urls.index) {
    const rule = new RegExp(`^${escapeRe(localIndex).replace(/\\\{[a-z]+\\\}/g, '[^/]+')}$`);
    const keys = Object.keys(isObj(m.integrity) ? m.integrity : {});
    for (const key of keys.filter((k) => rule.test(k) && safePath(pkgRoot, k) && present(k))) {
      indexFiles.add(key);
      const folder = dirname(key);
      const idx = JSON.parse(tree.files.get(key).read().toString('utf8'));
      const files = [];
      for (const [f, hex] of Object.entries(isObj(idx?.files) ? idx.files : {})) {
        const rel = folder === '.' ? f : `${folder}/${f}`;
        if (!safePath(pkgRoot, rel)) { out.index.push(`${key}: ${JSON.stringify(f)} breaks the relative-path rule`); continue; }
        reached.add(rel);
        if (!present(rel)) { out.index.push(`${key} lists ${rel}, which is missing`); continue; }
        out.indexed += 1;
        const entry = tree.files.get(rel);
        if (entry.size > READ_LIMIT) { out.index.push(`${rel}: ${kb(entry.size)} is over the ${kb(READ_LIMIT)} the runner reads, so it was not hashed`); continue; }
        if (sha256Hex(entry.read()) !== String(hex).toLowerCase()) out.index.push(`${rel}: sha256 does not match ${key}`);
        const ext = extOf(f);
        const role = ext === '.apng' || ext === l1Ext ? 'loop' : 'still';
        const named = sizeNamed && role === 'still' ? /-(\d+)\.[A-Za-z]+$/.exec(f)?.[1] : undefined;
        files.push({ mode: f.replace(/(-\d+)?\.[A-Za-z]+$/, ''), rel, role, px: named ? Number(named) : null });
      }
      if (files.length === 0) out.index.push(`${key} lists no file the runner can measure`);
      // A sample its own index leaves out would escape the set budgets.
      const listed = new Set(files.map((f) => f.rel));
      const inFolder = folder === '.' ? '' : `${folder}/`;
      if (inFolder) for (const rel of onDisk) if (rel !== key && rel.startsWith(inFolder) && !listed.has(rel)) out.index.push(`${rel} is in the folder of ${key}, which does not list it`);
      avatarSets.push({ label: folder, files });
    }
    // A top-level index lists the per-avatar indexes with their sha256.
    for (const key of keys.filter((k) => basename(k) === 'index.json' && !rule.test(k) && safePath(pkgRoot, k) && present(k))) {
      const top = JSON.parse(tree.files.get(key).read().toString('utf8'));
      if (Array.isArray(top?.avatars) && top.avatars.length) indexFiles.add(key);
      for (const a of Array.isArray(top?.avatars) ? top.avatars : []) {
        if (typeof a?.index !== 'string' || !safePath(pkgRoot, a.index) || !present(a.index)) { out.index.push(`${key}: avatar index ${JSON.stringify(a?.index)} is missing`); continue; }
        if (sha256Hex(tree.files.get(a.index).read()) !== String(a.sha256).toLowerCase()) out.index.push(`${a.index}: sha256 does not match ${key}`);
      }
    }
  }
  if (has(m, 'urls') && has(m.urls, 'index') && avatarSets.length === 0) out.index.push('urls.index matches no per-avatar index among the integrity keys, so the samples cannot be measured');
  // Samples in a named folder, such as samples/0.3.0/: a renderer finds the folder by the integrity key of its index.
  const sampleFolder = /^(samples\/.+\/)\{hash\}\/index\.json$/.exec(localIndex ?? '')?.[1];
  if (sampleFolder) {
    const key = `${sampleFolder}index.json`;
    if (!isObj(m.integrity) || !has(m.integrity, key)) out.index.push(`urls.index names the folder ${sampleFolder}, but integrity does not list ${key}`);
  }
  out.indexSets = avatarSets.length;
  out.orphans = onDisk.filter((p) => !reached.has(p)).map((p) => `${p} is reached by nothing in avatar.json, its sets or its indexes`);

  // Every file is measured once: by its first role in a set or an index, else by its extension.
  const sets = [...avatarSets, ...instanceSets];
  const role = new Map();
  for (const s of sets) for (const f of s.files) if (!role.has(f.rel)) role.set(f.rel, f.role);
  const atlas = isObj(m.body) && isObj(m.body.atlas) && typeof m.body.atlas.image === 'string' ? m.body.atlas.image : null;
  const measured = new Map(); // rel → raster facts, for the set totals
  for (const rel of onDisk) {
    const entry = tree.files.get(rel);
    const { problem, facts } = fileBudget({ rel, size: entry.size, head: entry.head, role: role.get(rel) ?? (rel === atlas ? 'atlas' : 'any') });
    if (problem) out.budget.push(problem);
    if (facts) measured.set(rel, facts);
    if (facts && Math.max(facts.width, facts.height) > BUDGET.side) out.budget.push(`${rel}: ${facts.width} × ${facts.height} px is over 2048 px on a side`);
    if (!role.has(rel)) out.others += 1;
  }
  const sized = (s) => s.files.map((f) => ({ ...f, size: tree.files.get(f.rel).size }));
  for (const s of sets) out.budget.push(...setBudgetProblems(s.label, sized(s), measured, coreStates, coreEvents, out.notes));
  const wrongSize = new Set();
  for (const f of sets.flatMap((s) => s.files)) {
    const facts = measured.get(f.rel);
    if (f.px && facts && (facts.width !== f.px || facts.height !== f.px)) wrongSize.add(`${f.rel}: ${facts.width} × ${facts.height} px, but its name says ${f.px}`);
  }
  out.budget.push(...wrongSize, ...outsideSetProblems(m, tree, onDisk.filter((p) => reached.has(p) && !role.has(p)), indexFiles));
  for (const [ext, { name }] of Object.entries(UNCAPPED_L1)) {
    const sizes = onDisk.filter((p) => extOf(p) === ext).map((p) => tree.files.get(p).size);
    if (sizes.length === 0) continue;
    const total = sizes.reduce((n, size) => n + size, 0);
    if (total > BUDGET.l1Package) out.budget.push(`package: ${name} files (${ext}) are ${kb(total)}, over 2 MB`);
    out.uncapped.push(`${count(sizes.length, `${name} file`)} (${ext}), ${kb(total)} in total, the largest ${kb(Math.max(...sizes))}; SPEC.md 0.1 sets no per-file cap for ${name}, only 2 MB per format. Their content is not screened for expressions or network references`);
  }
  const lottie = [...role].filter(([p, r]) => r === 'loop' && extOf(p) === '.json').length;
  if (lottie) out.uncapped.push(`${count(lottie, 'Lottie file')} (.json): their content is not screened for expressions or network references`);
  out.sets = sets.length;
  return out;
}

function sweepPackage(dir, coreStates, coreEvents, nested) {
  const name = show(dir);
  const m = readJson(join(dir, 'avatar.json'));
  // A package inside this one owns its own files.
  const inner = nested.map((d) => relative(dir, d).split(sep).join('/') + '/');
  const tree = diskTree(dir, inner);
  const r = sweepTree(m, tree, dir, coreStates, coreEvents);
  check(`${name}: no orphan files (${tree.files.size} on disk)`, () => [...r.links, ...r.orphans]);
  if (r.indexSets || r.index.length) check(`${name}: every file an index lists is present and matches its sha256 (${r.indexed})`, () => r.index);
  check(`${name}: §8.4 budgets for L0 and L1 (${count(r.sets, 'set')}, ${count(r.others, 'other file')})`, () => r.budget);
  if (r.notes.length) note(name, `${r.notes[0]}${r.notes.length > 1 ? ` (and ${r.notes.length - 1} more set(s) like it)` : ''}`);
  for (const text of r.uncapped) note(name, text);
}

// Folders at the root of packages/ that hold no package, by exact name: the licence texts, the build tools and the
// CI files of the repository mounted there, and .git, a folder when that repository is checked out directly. .git is
// never read; in the others a package is still swept, and a symbolic link still fails.
const NOT_PACKAGES = new Set(['LICENSES', 'tools', '.git', '.github']);

/** The folders at the root of packages/ that hold no avatar.json at any depth, given the package roots under it. */
const foldersWithoutPackage = (names, packages, roots) =>
  names.filter((n) => !NOT_PACKAGES.has(n) && !roots.some((r) => r === join(packages, n) || r.startsWith(join(packages, n) + sep)));

// The files that may sit beside the packages at the root of packages/, by exact name; .git is a submodule's pointer file.
const ROOT_FILES = new Set(['README.md', 'AGENTS.md', 'PACKAGES.md', 'LICENCES.md', 'LICENSE', 'avatar-catalog.json', '.gitignore', '.git']);

/** The files (paths under packages/) that belong to no package; a folder with no package in it is reported whole instead. */
function strayFiles(files, packages, roots) {
  const holdsPackage = (n) => roots.some((r) => r === join(packages, n) || r.startsWith(join(packages, n) + sep));
  return files.filter((f) => {
    const top = f.split('/')[0];
    if (top === f) return !ROOT_FILES.has(f);
    return !NOT_PACKAGES.has(top) && holdsPackage(top) && !roots.some((r) => join(packages, f).startsWith(r + sep));
  });
}

function sweepChecks() {
  if (!schema) return;
  const packages = join(root, 'packages');
  if (!isDir(packages)) { skip('package sweep', 'no packages/ folder'); return; }
  if (readdirSync(packages).length === 0) { skip('package sweep', 'packages/ is empty, so no package was checked: run git submodule update --init'); return; }
  const coreStates = new Set(schema.$defs.coreState.enum);
  const coreEvents = new Set(schema.$defs.coreEvent.enum);
  // No symbolic link anywhere under packages/, node_modules and dist included: git ships links, and a host that
  // serves the folder may follow them out of the package.
  const allFiles = [];
  check('no symbolic links under packages/', () => {
    const problems = [];
    const visit = (abs) => {
      for (const n of readdirSync(abs).sort(byCodeUnit)) {
        const p = join(abs, n);
        const st = lstatSync(p);
        if (st.isSymbolicLink()) problems.push(`${show(p)} is a symbolic link`);
        else if (st.isDirectory()) { if (!isGitFolder(packages, p)) visit(p); }
        else if (st.isFile()) allFiles.push(relative(packages, p).split(sep).join('/'));
        else problems.push(`${show(p)} is neither a file nor a folder`);
      }
    };
    visit(packages);
    return problems;
  });
  const roots = packageRoots();
  check('every file under packages/ belongs to a package', () => strayFiles(allFiles, packages, roots).map((f) => `packages/${f} belongs to no package`));
  const folders = readdirSync(packages, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort(byCodeUnit);
  for (const n of foldersWithoutPackage(folders, packages, roots)) report(`${show(join(packages, n))}: package sweep`, ['no avatar.json in this folder or any folder under it']);
  const exempt = folders.filter((n) => NOT_PACKAGES.has(n));
  const checkedForLinks = exempt.filter((n) => n !== '.git');
  if (checkedForLinks.length) note('packages/', `${checkedForLinks.map((n) => `${n}/`).join(', ')}: no package expected here by rule, so files in these folders are checked only for symbolic links and for packages inside them`);
  if (exempt.includes('.git')) note('packages/', '.git/ is git\'s own data and is not read');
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
