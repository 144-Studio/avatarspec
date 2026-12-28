// A Content-Security-Policy for one page, made from the page's final HTML: a hash for each inline script and style
// block, and nothing looser than that except inline style attributes. Nothing here knows which site it is for.
import { createHash } from 'node:crypto';

const ATTRIBUTES = `(?:"[^"]*"|'[^']*'|[^'">])*`;
const RAW = new RegExp(`<(script|style)(?=[\\s/>])(${ATTRIBUTES})>([\\s\\S]*?)</\\1\\s*>`, 'gi');
const TAG = new RegExp(`<([a-z][^\\s/>]*)(${ATTRIBUTES})>`, 'gi');
const names = (attributes) => [...attributes.matchAll(/([^\s"'>/=]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?/g)].map((m) => m[1].toLowerCase());
const hash = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

/** The inline scripts and style blocks in a page, and what is left of it without its scripts and styles. */
export function inlineParts(html) {
  const scripts = [];
  const styles = [];
  const rest = html.replace(RAW, (_, name, attributes, text) => {
    if (name.toLowerCase() === 'style') styles.push(text);
    else if (!names(attributes).includes('src')) scripts.push(text);
    return `<${name}-removed${attributes}>`;
  });
  return { scripts, styles, rest };
}

/** The policy for a page: `base`, with the page's own hashes. `base` must have `script-src 'self'` and `style-src 'self'`. */
export function pagePolicy(base, html) {
  const { scripts, styles } = inlineParts(html);
  const directives = base.split(';').map((d) => d.trim()).filter(Boolean);
  for (const [name, parts] of [['script-src', scripts], ['style-src', styles]]) {
    const i = directives.indexOf(`${name} 'self'`);
    if (i === -1) throw new Error(`the site's policy has no "${name} 'self'" to add to`);
    directives[i] = [directives[i], ...new Set(parts.map(hash))].join(' ');
    if (name === 'style-src') directives.splice(i + 1, 0, "style-src-attr 'unsafe-inline'");
  }
  return directives.join('; ');
}

/** `base`, for a page that may also connect to `hosts`. Nothing else changes. */
export function connectPolicy(base, hosts) {
  const own = "connect-src 'self'", directives = base.split('; ');
  if (directives.filter((d) => d === own).length !== 1) throw new Error(`the site's policy has no "${own}" to add to`);
  for (const h of hosts) if (!/^(https|wss):\/\/[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h)) throw new Error(`${h}: not one plain host`);
  return directives.map((d) => (d === own ? [d, ...hosts].join(' ') : d)).join('; ');
}

/**
 * Every place that may connect to `hosts` and isn't the one page that should, and that page if its policy isn't exact.
 * @param {Map<string, string>} pages each page's file, as an address, and its HTML
 * @param {string | null} path that one page's address, or null when there is none
 * @param {{ header: string, meta: string }} base what every other page sends, and has in its <meta>
 */
export function connectProblems(pages, rules, path, hosts, base) {
  const problems = [], names = hosts.map((h) => h.replace(/^\w+:\/\//, '')), reaches = (text) => names.some((n) => text.toLowerCase().includes(n));
  const file = path && `${path}index.html`;
  if (file && !pages.has(file)) problems.push(`${path}: isn't in the build`);
  for (const [f, html] of pages) {
    const policies = [...html.matchAll(/<meta\b[^>]*http-equiv[^>]*>/gi)].map(([tag]) => tag);
    if (f === file) { if (policies.length !== 1 || policies[0] !== `<meta http-equiv="Content-Security-Policy" content="${connectPolicy(base.meta, hosts)}">`) problems.push(`${path}: the policy in the page isn't exactly the site's plus the live service`); } else if (policies.some(reaches)) problems.push(`${f}: may connect to the live service`);
  }
  let own = 0;
  for (const r of rules) for (const h of r.headers) {
    if (path && r.source === path && h.key === 'Content-Security-Policy' && h.value === connectPolicy(base.header, hosts)) own++;
    else if (reaches(h.value)) problems.push(`${r.source}: a ${h.key} that names the live service`);
  }
  if (own !== (path ? 1 : 0)) problems.push(`${path}: has ${own} policy rules of its own, not one`);
  return problems;
}

// Markup a browser can only read one way. Anything else could be read differently here and there, so it is refused.
const ATTRIBUTE = String.raw`\s+[^\s"'<>/=]+(?:="[^"]*")?`;
const PIECES = new RegExp([
  String.raw`<!doctype html>`,
  String.raw`<!--[^<>]*-->`,
  String.raw`<(script|style|title)(?:${ATTRIBUTE})*\s*>[^<]*</\1>`,
  String.raw`</[a-z][a-z0-9-]*>`,
  String.raw`<(?!(?:script|style|title|textarea|noscript|template|xmp|plaintext|noembed|noframes)[\s/>])[a-z][a-z0-9-]*(?:${ATTRIBUTE})*\s*/?>`,
  String.raw`[^<]+`,
].join('|'), 'iy');

/** Where a page stops being plain tags, comments and text with attributes bare or in double quotes, or null if it never does. */
export function unreadable(html) {
  PIECES.lastIndex = 0;
  for (let at = 0; at < html.length; at = PIECES.lastIndex) if (!PIECES.test(html)) return html.slice(at, at + 60);
  return null;
}

const isJson = (text, test) => { try { return test(JSON.parse(text)); } catch { return false; } };

/** Whether an inline script is one Next.js writes: page data as JSON, or the list of the page's script files, each of which `hasFile`. */
export function isNextScript(text, hasFile = () => true) {
  if (text === '(self.__next_f=self.__next_f||[]).push([0])') return true;
  const data = /^self\.__next_f\.push\((\[[\s\S]*\])\)$/.exec(text)?.[1];
  if (data) return isJson(data, (v) => v.length === 2 && v[0] === 1 && typeof v[1] === 'string');
  const files = /^\(globalThis\["TURBOPACK"\] \|\| \(globalThis\["TURBOPACK"\] = \[\]\)\)\.push\((\{[^\n]*\})\);\s*$/.exec(text)?.[1];
  return Boolean(files) && isJson(files, (v) => Object.keys(v).sort().join() === 'otherChunks,runtimeModuleIds'
    && v.otherChunks.every((f) => typeof f === 'string' && /^static\/chunks\/[\w.-]+\.js$/.test(f) && hasFile(`/_next/${f}`)) && v.runtimeModuleIds.every(Number.isInteger));
}

/**
 * Everything wrong with a page's policy, or with a page for having one.
 * @param {string} html
 * @param {string} policy as it is sent
 * @param {string} base the policy the rest of the site sends
 * @param {(text: string) => boolean} isKnown whether an inline script is of a kind the site expects
 * @param {(src: string) => boolean} isSource whether a script file is one the page may load
 */
export function policyProblems(html, policy, base, isKnown, isSource) {
  const problems = [];
  const odd = unreadable(html);
  if (odd !== null) problems.push(`markup this check can't read exactly: ${JSON.stringify(odd)}`);
  const { scripts, styles, rest } = inlineParts(html);
  const sources = new Map(policy.split(';').map((d) => d.trim().split(/\s+/)).map(([name, ...values]) => [name, values]));
  if (sources.size !== policy.split(';').length) problems.push('the policy names a directive twice');
  for (const [name, parts, what] of [['script-src', scripts, 'script'], ['style-src', styles, 'style block']]) {
    const wanted = new Set(parts.map(hash));
    const listed = new Set((sources.get(name) ?? []).filter((v) => v !== "'self'"));
    for (const text of parts) if (!listed.has(hash(text))) problems.push(`an inline ${what} with no matching hash: ${JSON.stringify(text.slice(0, 60))}`);
    for (const v of listed) if (!wanted.has(v)) problems.push(`${name} allows ${v}, which nothing on the page uses`);
  }
  // Apart from the hashes, only the one rule for style attributes may differ from the rest of the site.
  const plain = [...sources].filter(([name]) => name !== 'style-src-attr').map(([name, values]) => [name, ...values.filter((v) => !v.startsWith("'sha256-"))].join(' ')).join('; ');
  if (plain !== base) problems.push('the policy differs from the site\'s in more than its hashes');
  if (sources.get('style-src-attr')?.join(' ') !== "'unsafe-inline'") problems.push('style-src-attr is not as expected');

  for (const text of scripts) if (!isKnown(text)) problems.push(`an inline script of an unknown kind: ${JSON.stringify(text.slice(0, 60))}`);
  if (/<\/?(script|style)[\s>/]/i.test(rest)) problems.push('a script or style element that does not end');
  for (const [comment] of rest.matchAll(/<!--[\s\S]*?(?:-->|$)/g)) if (/<[a-z/]/i.test(comment.slice(4))) problems.push(`a comment with markup in it: ${comment.slice(0, 60)}`);
  for (const [, tag, attributes] of rest.matchAll(TAG)) {
    const all = names(attributes);
    for (const name of all) if (name.startsWith('on')) problems.push(`<${tag}> has the attribute ${name}`);
    if (new Set(all).size !== all.length) problems.push(`<${tag}> has an attribute twice`);
    if (/^script-removed$/i.test(tag)) {
      for (const [, name, value = ''] of attributes.matchAll(/([^\s"'<>/=]+)(?:="([^"]*)")?/g)) {
        if (/^src$|href$/i.test(name) && !isSource(value)) problems.push(`a script from ${JSON.stringify(value)}, which isn't one these pages load`);
      }
    }
    if (/^(base|iframe|object|embed|form)$/i.test(tag)) problems.push(`a <${tag}> element`);
    if (/^meta$/i.test(tag) && all.includes('http-equiv')) problems.push('a <meta http-equiv>, which could add a second policy or send readers elsewhere');
  }
  return problems;
}

// ---------- one policy rule for each address ----------
// A rule is `{ source, headers: [{ key, value }] }`, as in vercel.json. When two rules set one header, which of them
// wins is up to the host, so no address may match two rules that set the policy, and none may match no rule at all.

const literal = (text) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

/** The rules with the policy moved out of its one site-wide rule: each page in `policies` gets its own, all else keeps `base`. */
export function splitPolicy(rules, name, policies) {
  const from = rules.findIndex((r) => r.headers.some((h) => h.key === name));
  const { source, headers } = rules[from] ?? {};
  if (source !== '/(.*)' || rules.filter((r) => r.headers.some((h) => h.key === name)).length !== 1) throw new Error(`expected one rule with ${name}, for every address`);
  const paths = [...policies.keys()];
  for (const path of paths) if (!/^\/[\w./-]+$/.test(path)) throw new Error(`${path}: not a plain address`);
  const base = headers.find((h) => h.key === name);
  return [
    ...rules.with(from, { source, headers: headers.filter((h) => h !== base) }),
    { source: `/((?!(?:${paths.map((p) => literal(p.slice(1))).join('|')})$).*)`, headers: [base] },
    ...paths.map((path) => ({ source: path, headers: [{ key: name, value: policies.get(path) }] })),
  ];
}

/** A rule's `source` as the host reads it: plain text, `\` before a character, and groups in brackets. Case and slashes count. */
export function sourcePattern(source) {
  let out = '';
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '\\') out += literal(source[++i] ?? '');
    else if (source[i] === '(') {
      const start = i;
      for (let depth = 0; ; i++) {
        if (i >= source.length) throw new Error(`${source}: a bracket is not closed`);
        if (source[i] === '\\') i++;
        else if (source[i] === '(') depth++;
        else if (source[i] === ')' && --depth === 0) break;
      }
      out += source.slice(start, i + 1);
      if (/[*+?]/.test(source[i + 1] ?? '')) throw new Error(`${source}: not a kind of source this check can read`);
    } else if (/[:*+?{}[\])]/.test(source[i])) throw new Error(`${source}: not a kind of source this check can read`);
    else out += literal(source[i]);
  }
  return new RegExp(`^${out}$`);
}

/** Addresses close to `path` that are not it, which a loose or broken pattern would confuse with it. */
export function nearMisses(path) {
  const bare = path.replace(/\/$/, '');
  return [
    bare === path ? `${path}/` : bare, `${bare}/x`, `${bare}/x/`, `${bare}x`, `${bare}x/`, `${bare}//`, `${bare}/index.html`, `${bare}/index.txt`,
    `/x${path}`, `/${path}`, path.toUpperCase(), ...(path.includes('.') ? [path.replaceAll('.', 'x')] : []),
  ];
}

/** Every address that doesn't match exactly one rule for the header `name`, or gets a value other than its own (`policies`) or `base`. */
export function ruleProblems(rules, name, policies, base, addresses) {
  const setting = rules.flatMap((r) => r.headers.filter((h) => h.key.toLowerCase() === name.toLowerCase()).map((h) => ({ pattern: sourcePattern(r.source), value: h.value })));
  const problems = [];
  for (const address of new Set([...policies.keys(), ...addresses])) {
    const found = setting.filter((r) => r.pattern.test(address));
    if (found.length !== 1) problems.push(`${address}: matches ${found.length} rules for ${name}, not one`);
    else if (found[0].value !== (policies.get(address) ?? base)) problems.push(`${address}: gets a ${name} that isn't its own`);
  }
  return problems;
}
