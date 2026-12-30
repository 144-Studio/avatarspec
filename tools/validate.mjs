// Checks the schemas, the example manifests and the example stream transcripts.
// Usage: node tools/validate.mjs   (run `npm ci` first; it needs ajv and ajv-formats)
//
//   1. Every schema in schema/0.1/*.json compiles. All of them are loaded into one
//      Ajv instance by their $id, so a $ref to https://avatarspec.org/... is answered
//      from these files. Nothing is fetched, and an unresolved $ref is an error.
//   2. Every example manifest validates against schema/0.1/avatar.json: the files
//      examples/**/*.avatar.json, examples/**/avatar.json and the avatar.json of every
//      folder under packages/, at any depth, that holds one (node_modules, dist and packages/.git skipped;
//      only when a packages/ folder exists). Our own manifests must also match schema/0.1/avatar-experimental.json;
//      for anyone else's, a host ignores an experimental member that does not (SPEC.md §7.10).
//   3. Every examples/**/*.sse transcript is read line by line. Each data payload is
//      checked against the schema for its `type`. A type with no schema here is
//      skipped and named in the line for that file.
//   4. The voice schemas in schema/voice/0.1/ compile. Every performance file in conformance/voice/ and demo/voice/ is
//      checked against them line by line, and gives the answer conformance/voice/vectors.json expects.
//
// Prints one line per file and exits 1 when anything fails.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basename, dirname, join, relative, sep } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const schemaDir = join(root, 'schema', '0.1');
const SCHEMA_BASE = 'https://avatarspec.org/schema/0.1/';

// Stream event types this tool can check, and the schema for each.
const STREAM_SCHEMAS = new Map([
  ['org.avatarspec.snapshot', `${SCHEMA_BASE}snapshot.json`],
  ['org.avatarspec.state.changed', `${SCHEMA_BASE}state-changed.json`]
]);

let total = 0;
let failed = 0;

function line(ok, name, note = '') {
  total += 1;
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${note ? `  ${note}` : ''}`);
}

function show(file) {
  return relative(root, file).split(sep).join('/');
}

function oneLine(text, max = 400) {
  const flat = String(text).replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}...` : flat;
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

// Every file under dir, sorted, without following symbolic links.
function walk(dir) {
  if (!existsSync(dir)) return [];
  const found = [];
  const entries = readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walk(full));
    else if (entry.isFile()) found.push(full);
  }
  return found;
}

// Every avatar.json under packages/, at any depth, without following symbolic links; node_modules,
// dist and git's own folder at the root of packages/ are skipped.
function packageManifests() {
  const found = [];
  const packages = join(root, 'packages');
  const visit = (dir) => {
    const entries = readdirSync(dir, { withFileTypes: true });
    if (entries.some((entry) => entry.isFile() && entry.name === 'avatar.json')) found.push(join(dir, 'avatar.json'));
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== 'dist' && full !== join(packages, '.git')) visit(full);
    }
  };
  if (existsSync(packages)) visit(packages);
  return found.sort();
}

function describe(error) {
  const at = error.instancePath === '' ? '/' : error.instancePath;
  const params = error.params || {};
  let extra = '';
  if (params.additionalProperty !== undefined) extra = ` (${params.additionalProperty})`;
  else if (Array.isArray(params.allowedValues)) extra = ` (${params.allowedValues.join(', ')})`;
  return `${at} ${error.message}${extra}`;
}

// A short, single-line account of Ajv's errors. The `if` entries only say that a
// `then` branch failed, and the real cause is listed after them, so they are left out.
function summarize(errors, limit = 4) {
  const real = (errors || []).filter((error) => error.keyword !== 'if');
  const shown = real.slice(0, limit).map(describe);
  if (real.length > limit) shown.push(`(+${real.length - limit} more)`);
  return shown.join('; ');
}

// Server-Sent Events: the data lines of one event are joined with a newline and a
// blank line ends the event. Lines that start with a colon are comments.
function readEvents(text) {
  const events = [];
  let data = [];
  let first = 0;
  const flush = () => {
    if (data.length > 0) events.push({ line: first, data: data.join('\n') });
    data = [];
  };
  text.split(/\r\n|\n|\r/).forEach((raw, index) => {
    if (raw === '') {
      flush();
      return;
    }
    if (raw.startsWith(':')) return;
    const colon = raw.indexOf(':');
    const field = colon === -1 ? raw : raw.slice(0, colon);
    if (field !== 'data') return;
    let value = colon === -1 ? '' : raw.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (data.length === 0) first = index + 1;
    data.push(value);
  });
  flush();
  return events;
}

function counts(map) {
  return [...map].map(([type, n]) => `${n} ${type}`).join(', ');
}

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);

function compiled(id) {
  try {
    return ajv.getSchema(id);
  } catch {
    return undefined;
  }
}

// 1. The schemas.
const schemaFiles = existsSync(schemaDir)
  ? readdirSync(schemaDir).filter((name) => name.endsWith('.json')).sort().map((name) => join(schemaDir, name))
  : [];
if (schemaFiles.length === 0) line(false, 'schema/0.1', 'no schema files found');

const added = [];
for (const file of schemaFiles) {
  try {
    const schema = readJson(file);
    if (typeof schema.$id !== 'string') throw new Error('the schema has no $id');
    ajv.addSchema(schema);
    added.push({ file, id: schema.$id });
  } catch (error) {
    line(false, show(file), oneLine(error.message));
  }
}
for (const { file, id } of added) {
  try {
    ajv.getSchema(id);
    line(true, show(file), 'compiles');
  } catch (error) {
    line(false, show(file), oneLine(error.message));
  }
}

// 2. The example manifests.
const examples = walk(join(root, 'examples'));
const manifests = [
  ...examples.filter((file) => file.endsWith('.avatar.json') || basename(file) === 'avatar.json'),
  ...packageManifests()
];
const validateManifest = compiled(`${SCHEMA_BASE}avatar.json`), validateExperimental = compiled(`${SCHEMA_BASE}avatar-experimental.json`);
for (const file of manifests) {
  if (!validateManifest || !validateExperimental) {
    line(false, show(file), 'schema/0.1/avatar.json or avatar-experimental.json did not compile');
    continue;
  }
  let manifest;
  try {
    manifest = readJson(file);
  } catch (error) {
    line(false, show(file), `not valid JSON: ${oneLine(error.message)}`);
    continue;
  }
  if (!validateManifest(manifest)) line(false, show(file), summarize(validateManifest.errors));
  else if (!validateExperimental(manifest)) line(false, show(file), `experimental member: ${summarize(validateExperimental.errors)}`);
  else line(true, show(file));
}

// What the experimental schema takes and refuses (SPEC.md §7.10).
const by = (name, more = {}) => ({ origin: { steps: [{ by: [{ name, ...more }] }] } });
const EXPERIMENTAL = [
  [true, 'names in any alphabet, joiners and emoji', ...['Zoë', '王小明', 'علی‌رضا', '👩‍🚀 Studio', 'O’Neil & Co.'].map((n) => by(n))],
  [false, 'a name with a control character, a line break, a direction control, a zero-width space, an invisible mark or a tag character', ...['a\u0007b', 'a\nb', 'a\u2028b', 'a\u202Eb', 'a\u2066b', 'a\u061Cb', 'a\u200Bb', 'a\uFEFFb', 'a\u2060b', 'a\u206Fb', 'a\u{E0041}b', 'a\u{E007F}'].map((n) => by(n))],
  [false, 'a name that shows nothing', ...['', '   ', '\u200D', '\u3164', '\u2800', '\u{E0100}'].map((n) => by(n))],
  [true, 'a new line in a note and in changes', { origin: { note: 'a\nb', steps: [{ by: [{ name: 'a' }], changes: 'a\nb' }] } }],
  [false, 'a direction control in a note, changes, title, license, version or summary, or a summary too long', { origin: { ...by('a').origin, note: 'a\u202Eb' } }, ...['changes', 'title', 'license'].map((k) => ({ origin: { steps: [{ by: [{ name: 'a' }], [k]: 'a\u202Eb' }] } })), { version: '1\u202E0' }, { summary: 'a\u202Eb' }, { summary: 'a\nb' }, { summary: 'a'.repeat(121) }],
  [true, 'null for not recorded', { origin: { steps: [{ by: [{ name: 'a' }], title: null, url: null, license: null, licenseUrl: null, changes: null }] } }],
  [true, 'plain https: links', ...['https://example.com', 'https://example.com:8443/a?b#c', 'https://xn--bcher-kva.example/', 'https://example.com/@name', "https://example.com/a_(b)/~c%20d?e=1&f='g'#h"].map((url) => by('a', { url }))],
  [false, 'a link with a user part, without a host or not https:', ...['https://example.com@other.example/', 'https://a:b@other.example/', 'https://', 'https:///a', 'https://:443/', 'https://@/', 'http://example.com/', 'javascript:alert(1)', 'https://bücher.example/'].map((url) => by('a', { url }))],
  [true, 'a mouth in a .json file', { mouth: { set: 'shapes-6', file: 'art/mouth.json' } }],
  [false, 'a mouth in any other file', ...['page.html', 'x.js', 'mouth.json.html', '../mouth.json'].map((file) => ({ mouth: { set: 'shapes-6', file } }))],
  [true, 'the initial of the name', { renderer: { type: 'dicebear-definition/3', initial: 'name' } }, { renderer: {} }],
  [false, 'the initial of anything else', ...['id', 'Name', '', null, true, ['name']].map((initial) => ({ renderer: { initial } }))]
];
for (const [ok, name, ...cases] of EXPERIMENTAL) {
  const wrong = validateExperimental ? cases.filter((c) => validateExperimental(c) !== ok) : cases;
  line(wrong.length === 0, `avatar-experimental.json ${ok ? 'takes' : 'refuses'} ${name}`, wrong.length ? JSON.stringify(wrong[0]) : '');
}

// A validator may skip format, so the pattern alone has to refuse a bad address.
const address = new RegExp(readJson(join(schemaDir, 'avatar-experimental.json')).$defs.webAddress.pattern, 'u');
const badAddresses = ['a\nb', 'a\n', 'a b', 'a\u202Eb', 'a"b', 'a<b', 'a\\b', 'a[b', 'bü'].map((path) => `https://example.com/${path}`).filter((url) => address.test(url));
line(badAddresses.length === 0, 'avatar-experimental.json refuses a link with other characters, by its pattern alone', badAddresses.length ? JSON.stringify(badAddresses[0]) : '');

// 3. The example stream transcripts.
const streamValidators = new Map();
for (const [type, id] of STREAM_SCHEMAS) streamValidators.set(type, compiled(id));

for (const file of examples.filter((name) => name.endsWith('.sse'))) {
  const events = readEvents(readFileSync(file, 'utf8'));
  if (events.length === 0) {
    line(false, show(file), 'no data: lines found');
    continue;
  }
  const problems = [];
  const checked = new Map();
  const skipped = new Map();
  for (const event of events) {
    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch {
      problems.push(`line ${event.line}: the data is not valid JSON`);
      continue;
    }
    const type = payload !== null && typeof payload === 'object' ? payload.type : undefined;
    if (typeof type !== 'string') {
      problems.push(`line ${event.line}: the data has no string "type"`);
      continue;
    }
    if (!STREAM_SCHEMAS.has(type)) {
      skipped.set(type, (skipped.get(type) || 0) + 1);
      continue;
    }
    const validate = streamValidators.get(type);
    if (!validate) {
      problems.push(`line ${event.line}: the schema for ${type} did not compile`);
      continue;
    }
    if (validate(payload)) checked.set(type, (checked.get(type) || 0) + 1);
    else problems.push(`line ${event.line} (${type}): ${summarize(validate.errors)}`);
  }
  const notes = [...problems];
  if (checked.size > 0) notes.push(`checked ${counts(checked)}`);
  if (skipped.size > 0) notes.push(`skipped ${counts(skipped)} (no schema here)`);
  line(problems.length === 0, show(file), notes.join('; '));
}

// 4. The voice companion's schemas and performance files.
const voiceDir = join(root, 'schema', 'voice', '0.1');
const VOICE_BASE = 'https://avatarspec.org/schema/voice/0.1/';
for (const name of readdirSync(voiceDir).filter((n) => n.endsWith('.json')).sort()) {
  try {
    const schema = readJson(join(voiceDir, name));
    if (schema.$id !== VOICE_BASE + name) throw new Error(`the $id is ${schema.$id}`);
    ajv.compile(schema);
    line(true, show(join(voiceDir, name)), 'compiles');
  } catch (error) {
    line(false, show(join(voiceDir, name)), oneLine(error.message));
  }
}
/** Every problem with a performance file; `schema` holds those a schema found. */
function performanceProblems(file) {
  const problems = [];
  problems.schema = [];
  const lines = readFileSync(file, 'utf8').split('\n').map((text, i) => [text, i + 1]).filter(([text]) => text.trim());
  lines.forEach(([text, n], i) => {
    let value;
    try {
      value = JSON.parse(text);
    } catch {
      problems.push(`line ${n}: not valid JSON`);
      return;
    }
    const type = String(value?.type).replace(/^org\.avatarspec\./, ''), known = /^voice\.(start|cues|clock|end|input)$/.test(type);
    if (i > 0 && !known) return;
    const validate = compiled(VOICE_BASE + (i === 0 ? 'performance-header' : type.replace('.', '-')) + '.json');
    if (!validate) problems.push(`line ${n}: no schema`);
    else if (!validate(value)) {
      const text = `line ${n}: ${summarize(validate.errors)}`;
      problems.schema.push(text);
      problems.push(text);
    }
    else if (i > 0 && value.at === undefined) problems.push(`line ${n}: a frame in a file needs at`);
  });
  if (lines.length === 0) problems.push('empty');
  return problems;
}
const voiceVectors = readJson(join(root, 'conformance', 'voice', 'vectors.json'));
for (const vector of voiceVectors.good) {
  const file = join(root, 'conformance', 'voice', vector.file), problems = performanceProblems(file);
  if (vector.schema) line(problems.length === 0, show(file), problems.join('; '));
  else line(problems.length > 0, show(file), 'refused by the schemas, as expected: only a reader forgives this');
}
for (const vector of voiceVectors.bad) {
  const file = join(root, 'conformance', 'voice', vector.file), problems = performanceProblems(file);
  if (vector.schema) line(problems.length > 0, show(file), problems.length > 0 ? 'refused, as expected' : 'the schemas accept it');
  else line(problems.schema.length === 0, show(file), problems.schema.length === 0 ? 'no schema refuses it, as expected: the voice runner does' : `vectors.json says no schema refuses it: ${problems.schema.join('; ')}`);
}
const exchange = join(root, 'demo', 'voice', 'exchange.ndjson'), exchangeProblems = performanceProblems(exchange);
line(exchangeProblems.length === 0, show(exchange), exchangeProblems.join('; '));

console.log(`\n${total - failed} of ${total} checks pass`);
process.exitCode = failed > 0 ? 1 : 0;
