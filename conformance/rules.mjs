// The rules for one package that a program can check: the manifest, its paths and hashes, the SVG content rule and the
// byte budgets, for version 0.1 of the specification. The conformance runner (run.mjs) and the avatar checker (cli/)
// both use these, so the two always agree. Nothing here writes a file, runs a package's code or uses the network.
// Zero dependencies: Node 22 built-ins only.

import { createHash } from 'node:crypto';
import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { schema } from './manifest-schema.mjs';

export const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** The mouth pictures' file. mouth is experimental (SPEC.md §7.10): one that names no .json file is ignored, and accounts for no file. */
export const mouthFile = (m) => (isObj(m.mouth) && typeof m.mouth.file === 'string' && m.mouth.file.endsWith('.json') ? m.mouth.file : null);
export const has = (o, k) => isObj(o) && Object.prototype.hasOwnProperty.call(o, k);
export const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// A symbolic link is never a file to the runner: it is not read, and under packages/ it is a failure.
export const isFile = (p) => {
  try {
    return lstatSync(p).isFile();
  } catch {
    return false;
  }
};

/** A regular file at a safe relative path of a package, with no symbolic link in any folder on the way to it. */
export const isPackageFile = (pkgRoot, rel) => {
  const parts = rel.split('/');
  try {
    for (let i = 1; i < parts.length; i++) if (!lstatSync(join(pkgRoot, ...parts.slice(0, i))).isDirectory()) return false;
  } catch {
    return false;
  }
  return isFile(join(pkgRoot, rel));
};

// The relative-path rule of SPEC.md §7.1, read from the schema.
export const RELATIVE_PATH = schema ? new RegExp(schema.$defs.relativePath.pattern, 'u') : null;
export const RELATIVE_PATH_MIN = schema?.$defs.relativePath.minLength ?? 1;
export const pathRuleHolds = (p) => typeof p === 'string' && p.length >= RELATIVE_PATH_MIN && RELATIVE_PATH.test(p);

/** Whether p, resolved against the package root, lands inside it. */
export function insideRoot(pkgRoot, p) {
  const back = relative(pkgRoot, resolve(pkgRoot, p));
  return back !== '' && back !== '..' && !back.startsWith(`..${sep}`) && !isAbsolute(back);
}
export const safePath = (pkgRoot, p) => pathRuleHolds(p) && insideRoot(pkgRoot, p);

// The SVG content rule of SPEC.md §7.4, by regex: a conservative screen, not a parser.
export const SVG_FORBIDDEN = [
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
export const CSS_FORBIDDEN = [
  [/@import\b/i, 'a CSS @import'],
  [/(?<![\w-])(?:-\w+-)?(?:image-set|image|src)\(/i, 'a CSS function that loads a file'],
];
export const XHTML = 'http://www.w3.org/1999/xhtml';
export const XML_ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
// Sticky and without nested repeats, so that the screen reads any text in linear time.
export const SVG_TAG_NAME = /[^\s\/>"'=]+/y;
export const SVG_ATTR = /[\s\/]*([^\s=\/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/y;
export const SVG_TAG_END = /[\s\/]*>/y;
export const CSS_URL = /url\(\s*(["']?)\s*([^\s"')]*)/gi;
export const CSS_URL_END = /\s*(?:(["'])\s*)?\)/y;

/** Whether the text after a `<` is a start tag, not an end tag, comment, declaration or plain text. */
export const isTag = (segment) => segment !== '' && !/^[\s\/!?=\d]/.test(segment);

/**
 * The start tags of an SVG text as { name, attrs: [[name, value]], empty, after }, with `broken: true` for one that does
 * not parse; `empty` is true for <tag/>, and `after` is the text up to the next `<`. Every `<` starts a new tag, in comments and CDATA too: XML allows no `<` inside a tag or an attribute
 * value, so a tag that is not closed before the next `<` is broken, and no text can hide a tag from the screen.
 */
export function* svgTags(text) {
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

export const codePoint = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '\uFFFD');
/** A text with its XML character references read, as a browser reads them before it looks at any CSS. */
export const readRefs = (text) => text.replace(/&(?:#x([\da-f]+)|#(\d+)|(lt|gt|amp|quot|apos));?/gi,
  (all, hex, dec, name) => (name ? XML_ENTITIES[name.toLowerCase()] : codePoint(hex ? parseInt(hex, 16) : Number(dec))));
/** A CSS text with its escapes read. */
export const readEscapes = (css) => css.replace(/\\(?:([\da-f]{1,6})(?:\r\n|[ \t\n\r\f])?|\r\n|[\n\r\f]|([^]))/gi, (all, hex, char) => (hex ? codePoint(parseInt(hex, 16)) : char ?? ''));

/** What breaks the SVG content rule in one CSS text, read as it stands. */
export function cssProblems(css) {
  const problems = CSS_FORBIDDEN.filter(([re]) => re.test(css)).map(([, what]) => `contains ${what}`);
  for (const u of css.matchAll(CSS_URL)) {
    CSS_URL_END.lastIndex = u.index + u[0].length;
    const end = CSS_URL_END.exec(css);
    const closed = end !== null && (end[1] ?? '') === u[1]; // the same quote, or none, then the bracket
    if (!closed || !/^#[^(]*$/.test(u[2])) problems.push(`url(${u[2].slice(0, 200)}) is not a same-document fragment`);
  }
  return problems;
}
export const cssProblemsRead = (text) => [readRefs(text), readEscapes(readRefs(text))].flatMap(cssProblems);

/** What breaks the SVG content rule in the attributes of one tag. */
export function attrProblems(name, attrs) {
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
export function svgProblems(text) {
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
export function definitionProblems(node) {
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
export const MOUTH_DRAWINGS = 100;

/**
 * What breaks the SVG content rule in a mouth file (SPEC.md §7.10); empty when it passes. Each drawing is screened as the
 * reference voice player puts it together, because one piece alone is not a whole picture. A file with no drawing passes.
 */
export function mouthProblems(data) {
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

/** Follows a local $ref ("#/$defs/…") in the manifest schema. */
export function deref(node) {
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
export function conditionHolds(cond, value) {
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
export function missingMembers(node, value, path, skipMembers = []) {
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
export function conditionalMembers(node, value) {
  const out = [];
  for (const rule of deref(node).allOf ?? []) if (isObj(rule) && isObj(rule.if) && conditionHolds(rule.if, value)) out.push(...(rule.then?.required ?? []));
  return out;
}

export function requiredMemberProblems(m, P) {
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
export function fileReferences(m) {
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

export function pathProblems(refs, pkgRoot) {
  const problems = [];
  for (const r of refs) {
    if (!pathRuleHolds(r.path)) problems.push(`${r.where}: ${JSON.stringify(r.path)} breaks the relative-path rule`);
    else if (!insideRoot(pkgRoot, r.path)) problems.push(`${r.where}: ${r.path} resolves outside the package root`);
  }
  return problems;
}

export function rendererProblems(r, P) {
  if (!isObj(r)) return ['renderer is not an object'];
  const problems = missingMembers(P.renderer, r, 'renderer.');
  const typeRule = new RegExp(P.renderer.properties.type.pattern, 'u');
  if (typeof r.type === 'string' && !typeRule.test(r.type)) problems.push(`renderer.type ${JSON.stringify(r.type)} does not match ${typeRule.source}`);
  return problems;
}

export function urlsProblems(u, P) {
  if (!isObj(u)) return ['urls is not an object'];
  const problems = missingMembers(P.urls, u, 'urls.');
  if (has(u, 'index') && typeof u.index !== 'string') problems.push('urls.index is not a string');
  return problems;
}

export function displayProblems(d, P) {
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

export function attentionMarkProblems(marks, attentionKeys) {
  if (!isObj(marks)) return ['renderer.attentionMarks is not an object'];
  const problems = [];
  for (const [k, v] of Object.entries(marks)) {
    if (!attentionKeys.includes(k)) problems.push(`renderer.attentionMarks.${k} is not an attention value (${attentionKeys.join(', ')})`);
    if (!Array.isArray(v) || v.length === 0 || !v.every((x) => typeof x === 'string')) problems.push(`renderer.attentionMarks.${k} is not a non-empty list of mark variant names`);
  }
  return problems;
}

export function hostMotionProblems(hm, hostMoves, isTarget) {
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
export function sriEntries(m, P) {
  const out = [];
  const mapRule = new RegExp(P.integrity.additionalProperties.pattern, 'u');
  const rendererRule = new RegExp(P.renderer.properties.integrity.pattern, 'u');
  if (isObj(m.integrity)) for (const [file, value] of Object.entries(m.integrity)) out.push({ where: `integrity[${JSON.stringify(file)}]`, file, value, rule: mapRule });
  if (isObj(m.renderer) && has(m.renderer, 'integrity')) {
    out.push({ where: 'renderer.integrity', file: typeof m.renderer.entry === 'string' ? m.renderer.entry : null, value: m.renderer.integrity, rule: rendererRule });
  }
  return out;
}

export const DIGEST_BYTES = { 256: 32, 384: 48, 512: 64 };

/** Values that match the SRI pattern but cannot be real digests (wrong length), such as "sha256-REPLACE". */
export function shortDigests(entries) {
  return entries.filter((e) => {
    if (typeof e.value !== 'string' || !e.rule.test(e.value)) return false;
    const m = /^sha(256|384|512)-(.*)$/.exec(e.value);
    return m !== null && Buffer.from(m[2], 'base64').length !== DIGEST_BYTES[m[1]];
  });
}

export function digestProblems(entries, pkgRoot) {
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
export function stringsIn(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) stringsIn(v, out);
  else if (isObj(value)) for (const v of Object.values(value)) stringsIn(v, out);
  return out;
}

// The closed list of root documents: README, LICENCES, LICENSE, THIRD-PARTY or VENDOR as .md or .txt, and checks.json.
export const PACKAGE_DOC = /^(avatar\.json|checks\.json|(README|LICENCES|LICENSE|THIRD-PARTY|VENDOR)\.(md|txt))$/i;
export const FORMAT_EXT = { 'image/png': '.png', 'image/apng': '.apng', 'image/webp': '.webp', 'image/jpeg': '.jpg', 'image/svg+xml': '.svg', 'image/gif': '.gif', 'image/avif': '.avif', 'application/json': '.json', 'application/json+lottie': '.json', 'application/zip+dotlottie': '.lottie', 'application/x-rive': '.riv' };
export const BUDGET = { stillSmall: 20_000, stillLarge: 100_000, svg: 128_000, l0Set: 512_000, l0All: 2_000_000, loop: 512 * 1024, loopSide: 512, loopMs: 5000, lottie: 64_000, l1Package: 2_000_000, l1Clips: 12, atlas: 2_000_000, machine: 50_000, mouth: 128_000, unlisted: 2_000_000, side: 2048 };
export const L3_DOWNLOAD = { lite: 5_000_000, standard: 10_000_000, rich: 50_000_000 }; // by budget.L3.tier
export const MODEL_EXT = ['.glb', '.gltf', '.vrm', '.vrma']; // a model, its variants and its animation files
// The raster extensions and the format their bytes must be. GIF and AVIF are formats of no L0 or L1 set and the
// runner has no reader for them, so a file with either extension fails.
export const RASTER_EXT = { '.png': 'png', '.apng': 'png', '.webp': 'webp', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.gif': 'gif', '.avif': 'avif' };
// The optional L1 formats (SPEC.md §6.1) that 0.1 gives no per-file cap: the signature their bytes must start with.
// Their files count toward 2 MB per format over the whole package, and a note says that no per-file cap applies.
export const UNCAPPED_L1 = { '.lottie': { name: 'dotLottie', signature: 'PK\x03\x04' }, '.riv': { name: 'Rive', signature: 'RIVE' } };
export const HEAD_BYTES = 256 * 1024; // the bytes read to size a raster; a header that does not fit in them cannot be read
export const READ_LIMIT = 64 * 1024 * 1024; // a file larger than this fails by its size and is never read
export const kb = (n) => `${(n / 1000).toFixed(1)} KB`;
export const sha256Hex = (b) => createHash('sha256').update(b).digest('hex');
export const extOf = (p) => extname(p).toLowerCase();

// Raster facts without a decoder, from the first bytes of a file: its format by signature, its pixel width and height, and
// whether it is animated. PNG: IHDR must be the first chunk; the chunks are walked by length and type, and the
// file is animated only when an acTL chunk comes before the first IDAT (bytes that spell acTL inside another
// chunk are skipped over). WebP: the width from the VP8X, VP8 or VP8L header; animated only when the VP8X
// animation flag is set. JPEG: the width from the first start-of-frame segment, found by walking the segments;
// never animated. GIF and AVIF are recognised by signature only. Anything else yields null.
export function pngFacts(b) {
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
export function webpFacts(b) {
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
export const JPEG_SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
export function jpegFacts(b) {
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
export function rasterFacts(b) {
  if (b.length >= 8 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) return pngFacts(b);
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return webpFacts(b);
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return jpegFacts(b);
  if (b.length >= 6 && /^GIF8[79]a$/.test(b.toString('latin1', 0, 6))) return { kind: 'gif' };
  if (b.length >= 12 && b.toString('latin1', 4, 8) === 'ftyp' && /^avi[fs]$/.test(b.toString('latin1', 8, 12))) return { kind: 'avif' };
  return null;
}

/**
 * The frames of an animated WebP or APNG, read from its whole file without a decoder: { ms, plays }, where ms lists how
 * long each frame shows and plays is how many times the file asks to run (0 = without end). WebP: the ANMF and ANIM
 * chunks. PNG: the fcTL and acTL chunks. Null when it holds no frame that can be read.
 */
export function loopFacts(b, kind) {
  const ms = [];
  let plays = 0;
  if (kind === 'webp') {
    for (let at = 12; at + 8 <= b.length;) {
      const type = b.toString('latin1', at, at + 4), size = b.readUInt32LE(at + 4);
      if (!/^[ -~]{4}$/.test(type)) break;
      if (type === 'ANIM' && size >= 6 && at + 14 <= b.length) plays = b.readUInt16LE(at + 12);
      if (type === 'ANMF' && size >= 16 && at + 24 <= b.length) ms.push(b.readUIntLE(at + 20, 3));
      at += 8 + size + (size & 1);
    }
  } else if (kind === 'png') {
    for (let at = 8; at + 8 <= b.length;) {
      const size = b.readUInt32BE(at), type = b.toString('latin1', at + 4, at + 8);
      if (!/^[A-Za-z]{4}$/.test(type) || type === 'IEND') break;
      if (type === 'acTL' && size >= 8 && at + 16 <= b.length) plays = b.readUInt32BE(at + 12);
      if (type === 'fcTL' && size >= 26 && at + 34 <= b.length) ms.push(1000 * b.readUInt16BE(at + 28) / (b.readUInt16BE(at + 30) || 100));
      at += 12 + size;
    }
  }
  return ms.length ? { ms, plays } : null;
}
/** The frames a second a loop may show at this many pixels (SPEC.md §8.4). */
export const frameLimit = (side) => (side <= 128 ? 60 : 30);
/** Whether n frames in this time are over the limit. A file may round a frame down to whole milliseconds: 33 ms counts as 30 a second, and 16 ms as 60. */
const tooFast = (n, time, limit) => time < n * Math.floor(1000 / limit) - 0.5;
/** The frame rate of a whole loop, when it is over `limit`, else null. */
export function averageRate(ms, limit) {
  const total = ms.reduce((n, x) => n + x, 0);
  return ms.length > 1 && tooFast(ms.length, total, limit) ? 1000 * ms.length / Math.max(total, 1) : null;
}
/**
 * The frame rate of the fastest second of a loop, when it is over `limit`, else null. It looks at every run of `limit`
 * frames, over the point where the loop starts again too, so a pause elsewhere doesn't hide a fast part.
 */
export function burstRate(ms, limit) {
  if (ms.length < 2) return null;
  let run = 0, least = Infinity;
  for (let i = 0; i < ms.length + limit; i++) {
    run += ms[i % ms.length];
    if (i >= limit) run -= ms[(i - limit) % ms.length];
    if (i >= limit - 1) least = Math.min(least, run);
  }
  return tooFast(limit, least, limit) ? 1000 * limit / Math.max(least, 1) : null;
}
/** One loop against the canvas, time and frame rate of SPEC.md §8.4. `frames` is what loopFacts read. */
export function loopProblems(rel, facts, frames) {
  const problems = [];
  const side = Math.max(facts.width, facts.height);
  // Over 2048 px is reported for every raster.
  if (side > BUDGET.loopSide && side <= BUDGET.side) problems.push(`${rel}: loop canvas is ${facts.width} × ${facts.height} px, over 512 px on a side`);
  if (!facts.animated) return problems; // a loop that holds one frame may be a single still page
  if (!frames) return [...problems, `${rel}: the frames of this loop can’t be read`];
  const total = frames.ms.reduce((n, x) => n + x, 0);
  if (Math.round(total) > BUDGET.loopMs) problems.push(`${rel}: one pass of the loop lasts ${(total / 1000).toFixed(total < 5100 ? 3 : 1)} s, over 5 s`);
  const limit = frameLimit(side), fps = averageRate(frames.ms, limit);
  if (fps) problems.push(`${rel}: loop runs at ${Math.round(fps)} frames a second at ${side} px, over ${limit}`);
  return problems;
}

export const isImage = (p) => extOf(p) === '.svg' || Object.hasOwn(RASTER_EXT, extOf(p));
export const siblingWith = (p, ext) => p.slice(0, p.length - extname(p).length) + ext;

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
export function fileBudget(f) {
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
export function setBudgetProblems(label, files, measured, coreStates, coreEvents, notes) {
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
 * lstat, before any byte is read. Folders of a package inside this one are left to that package. A folder with more
 * than `limit` entries throws, with the code TOO_MANY_FILES.
 */
export function diskTree(dir, inner, limit = Infinity, depth = Infinity) {
  const files = new Map(), links = [], others = [];
  let entries = 0;
  const visit = (abs, level = 1) => {
    if (level > depth) throw Object.assign(new Error(`folders more than ${depth} deep`), { code: 'TOO_DEEP' });
    for (const name of readdirSync(abs).sort(byCodeUnit)) {
      if (++entries > limit) throw Object.assign(new Error(`more than ${limit} files`), { code: 'TOO_MANY_FILES' });
      const p = join(abs, name);
      const rel = relative(dir, p).split(sep).join('/');
      const st = lstatSync(p);
      if (st.isSymbolicLink()) links.push(rel);
      else if (st.isDirectory()) { if (!inner.includes(rel + '/')) visit(p, level + 1); }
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
export function memoryTree(contents, links = []) {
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
export function outsideSetProblems(m, tree, outside, indexFiles) {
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
export function sweepTree(m, tree, pkgRoot, coreStates, coreEvents) {
  const out = { links: [], orphans: [], index: [], budget: [], notes: [], uncapped: [], loops: [], sets: 0, others: 0, indexed: 0, indexSets: 0 };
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
    const fits = templateRule(localIndex);
    const keys = Object.keys(isObj(m.integrity) ? m.integrity : {});
    for (const key of keys.filter((k) => fits(k) && safePath(pkgRoot, k) && present(k))) {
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
    for (const key of keys.filter((k) => basename(k) === 'index.json' && !fits(k) && safePath(pkgRoot, k) && present(k))) {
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
    if (facts?.loop) {
      // A loop over its byte cap has failed already, so its frames are not read, and ms is null.
      const read = entry.size <= BUDGET.loop;
      const frames = read && facts.animated ? loopFacts(entry.read(), facts.kind) : null;
      if (read) out.budget.push(...loopProblems(rel, facts, frames));
      out.loops.push({ rel, side: Math.max(facts.width, facts.height), ms: read ? frames?.ms ?? [] : null, plays: frames?.plays ?? 0 });
    }
    if (facts && Math.max(facts.width, facts.height) > BUDGET.side) out.budget.push(`${rel}: ${facts.width} × ${facts.height} px is over 2048 px on a side`);
    if (!role.has(rel)) out.others += 1;
  }
  const modesOf = new Map(); // file → the states, moods and events it is for
  for (const f of sets.flatMap((s) => s.files)) modesOf.set(f.rel, (modesOf.get(f.rel) ?? new Set()).add(f.mode));
  for (const l of out.loops) l.modes = modesOf.get(l.rel) ?? new Set();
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

/**
 * Whether a path fits a template such as samples/{hash}/index.json, where each {name} stands for one or more characters
 * other than "/". It reads the path once.
 */
export function templateRule(template) {
  const folders = template.split('/').map((s) => s.split(/\{[a-z]+\}/));
  const fits = (parts, text) => {
    if (parts.length === 1) return text === parts[0];
    if (parts.length - 1 > text.length || !text.startsWith(parts[0]) || !text.endsWith(parts.at(-1))) return false;
    let at = parts[0].length;
    for (const part of parts.slice(1, -1)) {
      const i = text.indexOf(part, at + 1);
      if (i < 0) return false;
      at = i + part.length;
    }
    return text.length - parts.at(-1).length > at;
  };
  return (path) => { const names = path.split('/'); return names.length === folders.length && names.every((n, i) => fits(folders[i], n)); };
}

export const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
