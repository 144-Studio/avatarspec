// Joins the pages from site/next/ into the site, with a policy header for each. Run after both builds.
//   node site/join.mjs            into site/dist, while NEXT_LIVE in site/config.mjs is on; when it is off, this changes nothing
//   node site/join.mjs --preview  into site/joined, a copy to look at and to check
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import { checkAddresses } from './addresses.mjs';
import { checkHeld, checkSite } from './check.mjs';
import { CSP as META, HEADERS, HOLD, LIVE_PAGE, MOUNTS, NEXT_LIVE, NEXT_PAGES, SITE } from './config.mjs';
import { connectPolicy, connectProblems, inlineParts, isNextScript, nearMisses, pagePolicy, policyProblems, ruleProblems, splitPolicy } from './policy.mjs';
import { checkSeo } from './seo.mjs';

const SITE_DIR = import.meta.dirname;
const ROOT = dirname(SITE_DIR);
const DIST = join(SITE_DIR, 'dist');
const NEXT = join(SITE_DIR, 'next/out');
const CSP = 'Content-Security-Policy';
const SEARCH_LIMIT = 300 * 1024; // the search index with gzip: past this, index less text
const HEADER_LIMIT = 32768; // the longest header value the host takes
const RULE_LIMIT = 2048; // the most redirects and header rules it takes

const preview = process.argv.includes('--preview');
if (!preview && !NEXT_LIVE) {
  console.log('join: off (NEXT_LIVE in site/config.mjs), so site/dist stays as it is');
  process.exit(0);
}
const OUT = preview ? join(SITE_DIR, 'joined') : DIST;
const WORK = join(SITE_DIR, 'joined.partial');
const stop = (problems) => {
  if (!problems.length) return;
  console.error(`join: ${problems.length} problem(s)`);
  for (const p of problems.slice(0, 50)) console.error(`  ${p}`);
  if (problems.length > 50) console.error(`  and ${problems.length - 50} more`);
  rmSync(WORK, { recursive: true, force: true });
  process.exit(1);
};
const filesIn = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => !e.isDirectory()).map((e) => relative(dir, join(e.parentPath, e.name)).split('\\').join('/'));
const fileOf = (path) => `${path.slice(1).replace(/\/$/, '')}/index.html`;

stop([[DIST, 'npm run build:site'], [NEXT, 'npm run build in site/next']].filter(([dir]) => !existsSync(join(dir, 'index.html')) && !existsSync(join(dir, 'search.json'))).map(([dir, how]) => `${relative(ROOT, dir)} is not built: run ${how}`));

// Exactly the listed pages, and beside them only new files: nothing the site already serves may change.
const isFrameworkPage = (f) => /^(404\.html$|404\/|_not-found\/)/.test(f); // the site has its own
const files = filesIn(NEXT).filter((f) => !isFrameworkPage(f));
const pages = new Set(NEXT_PAGES.map(fileOf));
stop([
  ...files.filter((f) => f.endsWith('.html') && !pages.has(f)).map((f) => `/${f}: built by site/next, but not in NEXT_PAGES`),
  ...[...pages].filter((f) => !files.includes(f)).map((f) => `/${f}: in NEXT_PAGES, but site/next did not build it`),
  ...[...pages].filter((f) => !existsSync(join(DIST, f))).map((f) => `/${f}: not a page of the site`),
  ...files.filter((f) => !pages.has(f) && existsSync(join(DIST, f))).map((f) => `/${f}: would replace a file the site already serves`),
  ...files.filter((f) => !pages.has(f) && !/^_next\/static\/|\/(index|__next\.[^/]*)\.txt$|^search\.json$/.test(f)).map((f) => `/${f}: not a kind of file these pages need`),
]);

rmSync(WORK, { recursive: true, force: true });
cpSync(DIST, WORK, { recursive: true });
for (const f of files) {
  mkdirSync(dirname(join(WORK, f)), { recursive: true });
  cpSync(join(NEXT, f), join(WORK, f));
}

// Each page gets a policy rule that names it alone, and the site's own policy goes to every other address.
const config = JSON.parse(readFileSync(join(WORK, 'vercel.json'), 'utf8'));
const live = LIVE_PAGE.on ? [[LIVE_PAGE.path, connectPolicy(HEADERS[CSP], LIVE_PAGE.connect)]] : [];
config.headers = splitPolicy(config.headers, CSP, new Map([...NEXT_PAGES.map((path) => [path, pagePolicy(HEADERS[CSP], readFileSync(join(WORK, fileOf(path)), 'utf8'))]), ...live]));
writeFileSync(join(WORK, 'vercel.json'), `${JSON.stringify(config, null, 2)}\n`);

// From here on, only what was written counts.
const written = JSON.parse(readFileSync(join(WORK, 'vercel.json'), 'utf8'));
const problems = [];
let longest = 0;
const hasFile = (path) => existsSync(join(WORK, path));
const isSource = (src) => (/^\/_next\/static\/chunks\/[\w.-]+\.js$/.test(src) || ['/assets/theme.js', '/assets/folds.js', '/component/as-avatar.js'].includes(src)) && hasFile(src);
const styleBlocks = new Set();
for (const path of NEXT_PAGES) {
  const rules = written.headers.filter((r) => r.source === path);
  const policy = rules[0]?.headers[0].value ?? '';
  longest = Math.max(longest, policy.length);
  if (rules.length !== 1 || rules[0].headers.length !== 1) problems.push(`${path}: needs exactly one policy of its own`);
  if (policy.length > HEADER_LIMIT) problems.push(`${path}: its policy is ${policy.length} characters, over the limit of ${HEADER_LIMIT}`);
  const html = readFileSync(join(WORK, fileOf(path)), 'utf8');
  for (const p of policyProblems(html, policy, HEADERS[CSP], (text) => isNextScript(text, hasFile), isSource)) problems.push(`${path}: ${p}`);
  const { styles } = inlineParts(html);
  if (styles.length !== 1) problems.push(`${path}: has ${styles.length} style blocks, not one`);
  for (const text of styles) styleBlocks.add(text);
}
if (styleBlocks.size !== 1) problems.push(`the pages have ${styleBlocks.size} different style blocks between them, not one`);
// Every address the site publishes, those that redirect, some that don't exist, and the near misses of each page.
const addresses = [
  ...filesIn(WORK).flatMap((f) => [`/${f}`, ...(/(^|\/)index\.html$/.test(f) ? [`/${f.replace(/index\.html$/, '')}`] : [])]),
  ...written.redirects.map((r) => r.source), '/nowhere', '/nowhere/', '/nowhere/x.html', ...[...NEXT_PAGES, LIVE_PAGE.path].flatMap(nearMisses),
];
const own = new Map([...NEXT_PAGES.map((path) => [path, written.headers.find((r) => r.source === path)?.headers[0].value]), ...live]);
problems.push(...ruleProblems(written.headers, CSP, own, HEADERS[CSP], addresses));
// One page may reach the live service, or none, and no page may use a microphone.
problems.push(...connectProblems(new Map(filesIn(WORK).filter((f) => f.endsWith('.html')).map((f) => [`/${f}`, readFileSync(join(WORK, f), 'utf8')])), written.headers, LIVE_PAGE.on ? LIVE_PAGE.path : null, LIVE_PAGE.connect, { header: HEADERS[CSP], meta: META }));
problems.push(...ruleProblems(written.headers, 'Permissions-Policy', new Map(), HEADERS['Permissions-Policy'], addresses));
if (!/(^|, )microphone=\(\)(,|$)/.test(HEADERS['Permissions-Policy'])) problems.push('the microphone is not refused everywhere');
const before = JSON.parse(readFileSync(join(DIST, 'vercel.json'), 'utf8'));
const withoutPolicy = (c) => JSON.stringify({ ...c, headers: c.headers.map((r) => ({ ...r, headers: r.headers.filter((h) => h.key !== CSP) })).filter((r) => r.headers.length) });
if (withoutPolicy(written) !== withoutPolicy(before)) problems.push('vercel.json: a rule other than the policy changed');
const rules = written.redirects.length + written.headers.length;
if (rules > RULE_LIMIT) problems.push(`vercel.json: ${rules} rules, over the limit of ${RULE_LIMIT}`);
const index = gzipSync(readFileSync(join(WORK, 'search.json'))).length;
if (index > SEARCH_LIMIT) problems.push(`search.json: ${Math.round(index / 1024)} KB with gzip, over the limit of ${SEARCH_LIMIT / 1024} KB`);
stop([
  ...problems,
  ...checkSite(WORK, [{ source: SITE.source, root: ROOT }, { source: SITE.packagesSource, root: join(ROOT, 'packages') }], { ownPolicy: new Set([...pages].map((f) => `/${f}`)) }),
  ...checkHeld(WORK, HOLD, ROOT, MOUNTS),
  ...checkAddresses(WORK, JSON.parse(readFileSync(join(SITE_DIR, 'addresses.json'), 'utf8'))),
  ...checkSeo(WORK, SITE.origin),
]);

rmSync(OUT, { recursive: true, force: true });
renameSync(WORK, OUT);
console.log(`join: ${NEXT_PAGES.length} pages into ${relative(ROOT, OUT)}, longest policy ${longest} characters, ${rules} rules, ${new Set(addresses).size} addresses with one policy each, search index ${Math.round(index / 1024)} KB`);
