// Checks a value against the manifest schema, and says what is wrong in words. It knows the JSON Schema keywords that
// schema/0.1/avatar.json uses, and throws on any other, so a schema it can't follow never passes quietly.
// cli/test/shape.test.mjs holds it to the same answers as a full JSON Schema validator.
import { has, isObj } from '../../conformance/rules.mjs';
import { clean, closest, quote } from './text.mjs';

const ABOUT = new Set(['$schema', '$id', '$defs', '$comment', 'title', 'description', 'default', 'examples']);
const TYPES = {
  object: isObj, array: Array.isArray, string: (v) => typeof v === 'string', boolean: (v) => typeof v === 'boolean',
  number: (v) => typeof v === 'number', integer: Number.isInteger, null: (v) => v === null,
};
const TYPE_WORDS = { object: 'an object, { … }', array: 'a list, [ … ]', string: 'text in quotes', boolean: 'true or false', number: 'a number', integer: 'a whole number', null: 'null' };
const FORMATS = {
  uri: /^[a-z][a-z0-9+.-]*:(?:[\w\-.~:/?#[\]@!$&'()*+,;=]|%[0-9a-f]{2})+$/i,
  'uri-template': /^(?:[^\s"'<>\\^`{|}%]|%[0-9a-f]{2}|\{[^{}\s"'<>\\^`|]+\})*$/i,
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const typeName = (v) => (v === null ? 'null' : Array.isArray(v) ? 'a list' : isObj(v) ? 'an object' : typeof v === 'string' ? `the text ${quote(v)}` : quote(v));

/** Where a value is in avatar.json, such as assets.L0.files["a b"] or levels[0]. */
export const placeOf = (path) => path.map((k, i) => (typeof k === 'number' ? `[${k}]` : /^[\w$-]{1,60}$/.test(k) ? `${i ? '.' : ''}${k}` : `[${quote(k)}]`)).join('') || 'the whole file';

/** Every problem of `value` under `schema`, as { path, problem, expected, fix }. */
export function shapeProblems(schema, value) {
  let guesses = 200; // "Did you mean" is worked out for this many names
  const guess = (word, options) => (guesses-- > 0 ? closest(word, options) : null);
  const defName = (node) => (typeof node?.$ref === 'string' ? node.$ref.split('/').pop() : null);
  const deref = (node) => {
    let n = node;
    for (let hops = 0; typeof n.$ref === 'string'; hops++) {
      if (!n.$ref.startsWith('#/$defs/') || hops > 8) throw new Error(`cannot follow $ref ${n.$ref}`);
      n = schema.$defs[n.$ref.slice('#/$defs/'.length)];
    }
    return n;
  };
  const passes = (node, v) => visit(node, v, []).length === 0;
  /** The names a node allows, when it is made only of enums and extension values. */
  const names = (node) => {
    const n = deref(node);
    if (Array.isArray(n.enum)) return n.enum;
    return Array.isArray(n.anyOf) ? n.anyOf.flatMap(names) : [];
  };
  const oneOfNames = (options, v, what) => {
    const meant = guess(v, options.map(String));
    return { expected: `one of ${options.join(', ')}`, fix: meant ? `Did you mean ${quote(meant)}?` : `Use one of the ${what} above.` };
  };

  function visit(node, v, path, from = null) {
    const out = [];
    const add = (problem, expected, fix, at = path) => out.push({ path: at, problem, expected, fix });
    if (typeof node.$ref === 'string') return visit(deref(node), v, path, defName(node));
    for (const [kw, arg] of Object.entries(node)) {
      if (ABOUT.has(kw) || kw === 'then') continue;
      if (kw === 'type') {
        if (!TYPES[arg](v)) { add(`This is ${typeName(v)}.`, TYPE_WORDS[arg], `Change it to ${TYPE_WORDS[arg]}.`); return out; }
      } else if (kw === 'enum') {
        if (!arg.some((x) => same(x, v))) { const o = oneOfNames(arg, v, 'values'); add(`${quote(v)} isn’t a value this can have.`, o.expected, o.fix); }
      } else if (kw === 'const') {
        if (!same(arg, v)) add(`This is ${typeName(v)}.`, quote(arg), `Change it to ${quote(arg)}.`);
      } else if (kw === 'required') {
        if (isObj(v)) for (const k of arg) if (!has(v, k)) {
          const meant = guess(k, Object.keys(v).filter((x) => !has(node.properties ?? {}, x)));
          add(`${quote(k)} is missing.`, describe(node.properties?.[k]), meant ? `Did you mean ${quote(k)} where it says ${quote(meant)}?` : `Add ${quote(k)}.`, [...path, k]);
        }
      } else if (kw === 'properties') {
        if (isObj(v)) for (const [k, sub] of Object.entries(arg)) if (has(v, k)) out.push(...visit(sub, v[k], [...path, k]));
      } else if (kw === 'additionalProperties') {
        if (isObj(v) && arg !== true) for (const k of Object.keys(v)) {
          if (has(node.properties ?? {}, k)) continue;
          if (arg !== false) { out.push(...visit(arg, v[k], [...path, k])); continue; }
          const o = oneOfNames(Object.keys(node.properties ?? {}), k, 'names');
          add(`${quote(k)} doesn’t belong here.`, o.expected, guess(k, Object.keys(node.properties ?? {})) ? o.fix : 'Remove it.', [...path, k]);
        }
      } else if (kw === 'propertyNames') {
        if (isObj(v)) for (const k of Object.keys(v)) if (!passes(arg, k)) out.push(nameProblem(arg, k, [...path, k]));
      } else if (kw === 'minProperties') {
        if (isObj(v) && Object.keys(v).length < arg) add('This is empty.', `at least ${arg}`, 'Add one, or remove the member.');
      } else if (kw === 'items') {
        if (Array.isArray(v)) v.forEach((x, i) => { if (i >= (node.prefixItems?.length ?? 0)) out.push(...visit(arg, x, [...path, i])); });
      } else if (kw === 'prefixItems') {
        if (Array.isArray(v)) arg.forEach((sub, i) => { if (i < v.length) out.push(...visit(sub, v[i], [...path, i])); });
      } else if (kw === 'contains') {
        if (Array.isArray(v) && !v.some((x) => passes(arg, x))) {
          const wanted = arg.enum ?? [arg.const];
          add(`${wanted.map((x) => quote(x)).join(' or ')} isn’t in the list.`, `a list with ${wanted.map((x) => quote(x)).join(' or ')} in it`, `Add ${quote(wanted[0])}${wanted[0] === 'image/png' ? ', and make the PNG files' : ''}.`);
        }
      } else if (kw === 'minItems') {
        if (Array.isArray(v) && v.length < arg) add(`The list has ${v.length} items.`, `at least ${arg}`, 'Add what is missing, or remove the member.');
      } else if (kw === 'maxItems') {
        if (Array.isArray(v) && v.length > arg) add(`The list has ${v.length} items.`, `at most ${arg}`, 'Remove the extra ones.');
      } else if (kw === 'uniqueItems') {
        if (arg && Array.isArray(v) && new Set(v.map((x) => JSON.stringify(x))).size !== v.length) add('The list has the same item twice.', 'each item once', 'Remove the repeat.');
      } else if (kw === 'minLength') {
        if (typeof v === 'string' && [...v].length < arg) add('This text is empty.', `at least ${arg} character${arg === 1 ? '' : 's'}`, 'Write something here.');
      } else if (kw === 'maxLength') {
        if (typeof v === 'string' && [...v].length > arg) add(`This text has ${[...v].length} characters.`, `at most ${arg}`, 'Make it shorter.');
      } else if (kw === 'minimum' || kw === 'maximum' || kw === 'exclusiveMinimum') {
        const ok = kw === 'minimum' ? v >= arg : kw === 'maximum' ? v <= arg : v > arg;
        if (typeof v === 'number' && !ok) add(`This is ${quote(v)}.`, `${{ minimum: 'at least', maximum: 'at most', exclusiveMinimum: 'more than' }[kw]} ${arg}`, 'Change the number.');
      } else if (kw === 'pattern') {
        if (typeof v === 'string' && !new RegExp(arg, 'u').test(v)) out.push({ path, ...patternProblem(from, path, arg, v) });
      } else if (kw === 'format') {
        if (!FORMATS[arg]) throw new Error(`the schema uses the format "${arg}", which this checker does not know`);
        if (typeof v === 'string' && !FORMATS[arg].test(v)) add(`${quote(v)} isn’t a full address.`, arg === 'uri' ? 'a full address with its scheme, such as https://… or urn:uuid:…' : 'an address, with names in { } where they fit in', 'Write the whole address, with no spaces.');
      } else if (kw === 'oneOf' || kw === 'anyOf') {
        const passing = arg.filter((alt) => passes(alt, v)).length;
        if (kw === 'oneOf' ? passing === 1 : passing > 0) continue;
        // The branch of the same type has the useful message. A choice between members is said as one.
        const fits = arg.find((alt) => { const t = deref(alt).type; return t && TYPES[t](v); });
        if (arg.every((alt) => Array.isArray(alt.required) && Object.keys(alt).length === 1)) {
          if (!isObj(v)) continue;
          const choice = arg.map((alt) => alt.required.map((x) => quote(x)).join(' and ')).join(', or ');
          add('Something is missing here.', choice, `Add ${choice}.`);
        } else if (fits) out.push(...visit(fits, v, path));
        else add(`This is ${typeName(v)}.`, arg.map((alt) => TYPE_WORDS[deref(alt).type] ?? 'one of the allowed values').join(', or '), 'Change it to one of these.');
      } else if (kw === 'allOf') {
        for (const sub of arg) out.push(...visit(sub, v, path));
      } else if (kw === 'if') {
        if (passes(arg, v) && node.then) out.push(...visit(node.then, v, path));
      } else if (kw === 'not') {
        if (passes(arg, v)) { const banned = (arg.anyOf ?? []).flatMap((a) => a.required ?? []).filter((k) => has(v, k)); add(`${banned.map((x) => quote(x)).join(' and ') || 'This'} can’t be used here.`, 'an object without it', 'Remove it.'); }
      } else throw new Error(`the schema uses "${kw}", which this checker does not know`);
    }
    return out;
  }

  function describe(node) {
    if (!node) return 'this member';
    const n = deref(node);
    return clean((n.description ?? TYPE_WORDS[n.type] ?? (n.enum ? `one of ${n.enum.join(', ')}` : 'this member')).split(/(?<=\.)\s/)[0], 160);
  }
  function nameProblem(arg, k, path) {
    const states = names(arg);
    if (states.length) {
      const what = states.length > schema.$defs.coreState.enum.length ? 'a state, mood or event' : 'a state';
      return { path, problem: `${quote(k)} isn’t ${what}.`, ...oneOfNames(states, k, 'names') };
    }
    const all = [...schema.$defs.coreState.enum, ...schema.$defs.coreMood.enum, ...schema.$defs.coreEvent.enum];
    return { path, problem: `${quote(k)} isn’t a name a picture or clip can have.`, ...oneOfNames(all, k, 'names') };
  }
  function patternProblem(from, path, pattern, v) {
    if (from === 'relativePath') return { problem: `${quote(v)} isn’t a path an avatar may use.`, expected: 'a file inside this folder, such as pictures/idle.svg, with no spaces, no %, no colon, no backslash, no “..” and no leading “/”', fix: /\s/.test(v) ? 'Rename the file without spaces.' : 'Use the file’s name as it is in this folder.' };
    if (path[0] === 'avatarSpec') return { problem: `This checker reads avatars for version 0.1, and this one says ${quote(v)}.`, expected: '"0.1"', fix: 'Change it to "0.1".' };
    if (pattern.startsWith('^sha')) return { problem: `${quote(v)} isn’t a file hash.`, expected: 'sha256- and then the hash in base64', fix: 'Make the hash again from the file.' };
    if (from === 'hexColor') return { problem: `${quote(v)} isn’t a color this can have.`, expected: 'six hex digits, such as "#F2C14E"', fix: 'Write the color that way.' };
    return { problem: `${quote(v)} doesn’t have the right form.`, expected: `text that fits ${pattern}`, fix: 'Change it to fit.' };
  }
  return visit(schema, value, []);
}
