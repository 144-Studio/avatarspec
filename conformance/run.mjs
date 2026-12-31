// Avatar Spec conformance runner, for version 0.1 of the specification.
// Usage, from the repository root: node conformance/run.mjs (or npm run conformance)
// Zero dependencies: Node 22 built-ins only. It reads the repository and writes nothing.
// One line per check (ok, FAIL, skip, note), then a summary; the exit code is 1 on any failure.
// What it checks, and what it leaves to the implementer: conformance/README.md.

import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, relative, sep } from 'node:path';
import { vectorProblems } from '../resolver/test.mjs';
import { seedsText } from './tools/make-seeds.mjs';
import { motion, schema } from './manifest-schema.mjs';
import {
  BUDGET, READ_LIMIT, XHTML, attentionMarkProblems, byCodeUnit, conditionalMembers, count, definitionProblems,
  digestProblems, diskTree, displayProblems, escapeRe, fileReferences, has, hostMotionProblems, isFile, isObj,
  isPackageFile, kb, memoryTree, mouthFile, mouthProblems, pathProblems, rendererProblems,
  requiredMemberProblems, safePath, sha256Hex, shortDigests, sriEntries, svgProblems, sweepTree, urlsProblems,
} from './rules.mjs';

const here = import.meta.dirname; // conformance/
const root = dirname(here); // the repository root
const show = (p) => relative(root, p).split(sep).join('/');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const statOf = (p) => {
  try {
    return statSync(p);
  } catch {
    return null;
  }
};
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
const DOCS = ['SPEC.md', 'STREAM.md', 'VOICE.md', 'PERFORMANCE.md'];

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
    // An APNG's chunks before its IDAT: acTL, then one fcTL for each frame, which shows for num/den seconds.
    const frames = (n, num, den) => { const f = Buffer.alloc(26); f.writeUInt16BE(num, 20); f.writeUInt16BE(den, 22); return [['acTL', actl], ...Array(n).fill(['fcTL', f])]; };
    // A WebP of n bytes: VP8X with the animation flag as given, or a simple VP8 still whose data holds the bytes ANIM.
    // `ms` is how long each frame of an animated one shows.
    const webp = (width, n, kind, ms = [1000]) => {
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
        b.writeUInt32LE(10, 16);
        if (kind === 'animated') ms.forEach((x, i) => { const at = 30 + 24 * i; b.write('ANMF', at, 'latin1'); b.writeUInt32LE(16, at + 4); b.writeUIntLE(x, at + 20, 3); });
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
      ['a loop over 5 s fails', (m, f) => { l1(m, { idle: 'l.webp' }); f['l.webp'] = webp(256, 1_000, 'animated', [2500, 2501]); }],
      ['an APNG loop over 5 s fails', (m, f) => { l1(m, { idle: 'l.apng' }); f['l.apng'] = png(256, 1_000, frames(2, 26, 10)); }],
      ['a loop over 512 px fails', (m, f) => { l1(m, { idle: 'l.webp' }); f['l.webp'] = webp(513, 1_000, 'animated'); }],
      ['a loop of one still page over 512 px fails', (m, f) => { l1(m, { idle: 'l.webp' }); f['l.webp'] = webp(513, 1_000, 'page'); }],
      ['a loop over 30 frames a second at 129 px fails', (m, f) => { l1(m, { idle: 'l.webp' }); f['l.webp'] = webp(129, 1_000, 'animated', Array(30).fill(32)); }],
      ['a loop over 60 frames a second at 128 px fails', (m, f) => { l1(m, { idle: 'l.webp' }); f['l.webp'] = webp(128, 2_000, 'animated', Array(60).fill(15)); }],
      ['a short loop that repeats too fast fails', (m, f) => { l1(m, { idle: 'l.apng' }); f['l.apng'] = png(256, 1_000, frames(4, 1, 50)); }],
      ['a loop whose frames cannot be read fails', (m, f) => { l1(m, { idle: 'l.webp' }); f['l.webp'] = webp(256, 1_000, 'animated', []); }],
      ['a sample loop over 5 s fails', (m, f) => samples(m, f, 10_000, (x, y, idx) => { x.urls.L1 = 'https://example.com/packages/probe/samples/{hash}/{mode}.webp'; y['samples/a/idle.webp'] = webp(256, 1_000, 'animated', [6000]); idx.files['idle.webp'] = sha256Hex(y['samples/a/idle.webp']); })],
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
      ['an APNG with acTL before IDAT is a loop', (m, f) => { l1(m, { idle: 'l.apng' }); f['l.apng'] = png(64, 512 * 1024, frames(1, 1, 1)); }],
      ['a loop of exactly 5 s at 512 px and 30 frames a second', (m, f) => { l1(m, { idle: 'l.apng' }); f['l.apng'] = png(512, 10_000, frames(150, 1, 30)); }],
      ['30 frames a second in whole milliseconds', (m, f) => { l1(m, { idle: 'l.webp' }); f['l.webp'] = webp(512, 2_000, 'animated', Array(30).fill(33)); }],
      ['60 frames a second at 128 px', (m, f) => { l1(m, { idle: 'l.webp' }); f['l.webp'] = webp(128, 2_000, 'animated', Array.from({ length: 60 }, (_, i) => (i % 3 ? 17 : 16))); }],
      ['a fast part in a loop with a pause, which only the avatar tool warns about', (m, f) => { l1(m, { idle: 'l.webp' }); f['l.webp'] = webp(256, 2_000, 'animated', [...Array(40).fill(20), 3000]); }],
      ['a loop of one still page', (m, f) => { l1(m, { idle: 'l.webp' }); f['l.webp'] = webp(512, 1_000, 'page'); }],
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
/** Whether path is the dependencies of a build tool, packages/tools/<tool>/node_modules: npm's, never in git and never published. */
const isToolInstall = (packages, path) => /^tools[/\\][^/\\]+[/\\]node_modules$/.test(relative(packages, path));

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
  // serves the folder may follow them out of the package. npm puts links in the folder where it installs a build
  // tool's dependencies, so that one folder of each tool is not read.
  const allFiles = [];
  check('no symbolic links under packages/', () => {
    const problems = [];
    const visit = (abs) => {
      for (const n of readdirSync(abs).sort(byCodeUnit)) {
        const p = join(abs, n);
        const st = lstatSync(p);
        if (st.isSymbolicLink()) problems.push(`${show(p)} is a symbolic link: put the file itself there, or delete the link`);
        else if (st.isDirectory()) { if (!isGitFolder(packages, p) && !isToolInstall(packages, p)) visit(p); }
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
