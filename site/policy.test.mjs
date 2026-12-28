import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { CSP, HEADERS, HOLD, LIVE_PAGE, NEXT_PAGES } from './config.mjs';
import { connectPolicy, connectProblems, inlineParts, isNextScript, nearMisses, pagePolicy, policyProblems, ruleProblems, sourcePattern, splitPolicy, unreadable } from './policy.mjs';

const BASE = HEADERS['Content-Security-Policy'];
const hash = (s) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
const FIRST = '(self.__next_f=self.__next_f||[]).push([0])';
const DATA = 'self.__next_f.push([1,"\\u003cp\\u003e onclick=\\"x\\" "])';
const STYLE = '.a>b{color:red}';
const page = (extra = '') => `<!doctype html><html><head><style data-href="a>b">${STYLE}</style><script src="/a.js" async=""></script></head><body><p style="color:red" title="a > b">one=1</p><!--$-->${extra}<script>${FIRST}</script><script id="_R_">${DATA}</script></body></html>`;
const problems = (html, policy = pagePolicy(BASE, html), base = BASE) => policyProblems(html, policy, base, isNextScript, (src) => src === '/a.js');

test('a page gets the site policy plus a hash for each inline script and style block', () => {
  assert.equal(pagePolicy(BASE, page()), BASE
    .replace("script-src 'self'", `script-src 'self' ${hash(FIRST)} ${hash(DATA)}`)
    .replace("style-src 'self'", `style-src 'self' ${hash(STYLE)}; style-src-attr 'unsafe-inline'`));
  assert.deepEqual(problems(page()), []);
  assert.deepEqual(inlineParts(page()).scripts, [FIRST, DATA]);
});

test('a script or style block without its hash, and a hash without its script, are reported', () => {
  const policy = pagePolicy(BASE, page());
  assert.match(problems(page().replace('[0]', '[0] '), policy).join(), /script with no matching hash.*which nothing on the page uses.*unknown kind/s);
  assert.match(problems(page().replace('red}', 'blue}'), policy).join(), /style block with no matching hash/);
  assert.match(problems(page(), policy.replace("script-src 'self'", `script-src 'self' ${hash('gone')}`)).join(), /which nothing on the page uses/);
});

test('a policy may not be looser than its hashes', () => {
  const policy = pagePolicy(BASE, page());
  for (const [from, to] of [["script-src 'self'", "script-src 'self' 'unsafe-inline'"], ["style-src 'self'", "style-src 'self' 'unsafe-inline'"], ["script-src 'self'", "script-src 'self' https://example.com"], ["connect-src 'self'", 'connect-src *'], ["; frame-ancestors 'none'", '']]) {
    assert.ok(policy.includes(from), from);
    assert.notDeepEqual(problems(page(), policy.replace(from, to)), [], to);
  }
  assert.notDeepEqual(problems(page(), `${policy}; script-src *`), []);
  assert.throws(() => pagePolicy(CSP.replace("script-src 'self'", 'script-src *'), page()), /script-src/);
});

test('markup that could run or lead elsewhere is reported', () => {
  for (const extra of ['<img src="/x" onerror="x()">', "<img src=/x OnError='x()'>", '<b title="a > b" onclick=x()>', '<svg/onload=x()>', '<base href="https://example.com/">', '<meta http-equiv="refresh" content="0">', '<iframe src="/x"></iframe>', '<object data="/x"></object>', '<!-- <b> -->', '<script>alert(1)</script>', '<script type="module">x</script>', '<script>']) {
    assert.notDeepEqual(problems(page(extra)), [], extra);
  }
  for (const extra of ['<p>on = 1, onclick="x()"</p>'.replaceAll('"', '&quot;'), '<a href="/on=1">on</a>', '<p title="x onclick=1">y</p>', '<!-- --><!--/$-->']) assert.deepEqual(problems(page(extra)), [], extra);
});

test('markup that can be read two ways is refused', () => {
  const refused = ['<p title=a"b><meta http-equiv=refresh content="0;url=/x" y="></p>', '<style></style/>', '</style/>', '<title>"</title><p title="><b onclick=x()>">', '<textarea>"</textarea>', '<textarea><!--</textarea>',
    '<script "src">x</script>', "<p title='a'>b</p>", '<p title=a>b</p>', '<p "a">b</p>', '<p title = "a">b</p>', '<p title="a"id="b">c</p>', '<svg><style><img></style></svg>', '<noscript>a</noscript>', '<template>a</template>', '<plaintext>',
    '<xmp>a</xmp>', '<!-- > -->', '<!-->', '<!--a--!>', '<!-- a', '<![CDATA[a]]>', '<!ENTITY a>', '<?a?>', '</ p>', '</p a>', '<p', '<p title="a', '<', '< p>', '<svg/onload=x()>'];
  for (const extra of refused.filter((x) => !x.startsWith('<title>'))) {
    assert.notEqual(unreadable(page(extra)), null, extra);
    assert.match(problems(page(extra)).join('\n'), /can't read exactly/, extra);
  }
  // A quote inside a title is only text, and what follows it is still read as a browser reads it.
  assert.equal(unreadable(page('<title>"</title>')), null);
  assert.match(problems(page('<title>"</title><b onclick="x()">c</b><p title="d">e</p>')).join(), /attribute onclick/);
  assert.match(problems(page('<title>"</title><meta http-equiv="refresh" content="0">')).join(), /http-equiv/);
  for (const extra of ['<br/>', '<input disabled="" checked/>', '<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>', '<as-avatar src="/x/"></as-avatar>', '<p title="it\'s > <b>">a > b</p>', '<!--/$-->', '<P CLASS="a">b</P>', '<title data-a="b">c</title>']) assert.deepEqual(problems(page(extra)), [], extra);
});

test('a longer tag name is not a script or a style, so what follows it is still checked', () => {
  for (const name of ['script-x', 'style-x', 'scripts', 'SCRIPT-X']) {
    for (const [extra, problem] of [['<meta http-equiv="refresh" content="0">', /http-equiv/], ['<form action="/x"></form>', /a <form> element/], ['<b onclick="x()">c</b>', /attribute onclick/], ['<script>alert(1)</script>', /unknown kind/]]) {
      assert.match(problems(page(`<${name} src="/a.js">${extra}`)).join(), problem, `${name} ${extra}`);
    }
  }
  assert.deepEqual(inlineParts('<script-x>a</script><style-x>b</style>'), { scripts: [], styles: [], rest: '<script-x>a</script><style-x>b</style>' });
});

test('a page loads only the script files it may, and has no form', () => {
  for (const extra of ['<script src="/b.js"></script>', '<script src="https://example.com/a.js"></script>', '<script src="//example.com/a.js"></script>', '<script src=""></script>', '<script src></script>', '<script src="/a.js?x"></script>',
    '<script src="/a.js" src="/b.js"></script>', '<script src="/b.js" src="/a.js"></script>', `<svg><script href="/b.js">${FIRST}</script></svg>`]) assert.match(problems(page(extra)).join(), /isn't one these pages load/, extra);
  assert.deepEqual(problems(page('<script src="/a.js" defer=""></script>')), []);
  assert.match(problems(page('<p title="a" title="b">c</p>')).join(), /attribute twice/);
  assert.match(problems(page('<form action="/x"></form>')).join(), /a <form> element/);
});

test('only the scripts Next.js writes are known, and only when their data is plain JSON', () => {
  const chunks = '(globalThis["TURBOPACK"] || (globalThis["TURBOPACK"] = [])).push({"otherChunks":["static/chunks/a1.js"],"runtimeModuleIds":[7]});\n';
  for (const ok of [FIRST, DATA, chunks]) assert.equal(isNextScript(ok), true, ok);
  for (const no of ['', 'alert(1)', `${FIRST};alert(1)`, 'self.__next_f.push([1,alert(1)])', 'self.__next_f.push([1,"a"]);alert([1])', 'self.__next_f.push([1,"a"],[alert(1)])', "self.__next_f.push([1,'a'])", 'self.__next_f.push([2,"a"])', 'self.__next_f.push([1,"a",3])',
    chunks.replace('static/chunks/a1.js', 'https://example.com/a.js'), chunks.replace('static/chunks/a1.js', 'static/chunks/../a.js'), chunks.replace('[7]', '[alert(1)]'), chunks.replace('{', '{"x":1,')]) assert.equal(isNextScript(no), false, no);
  for (const f of ['7', 'null', '["static/chunks/a1.js"]', '{}']) assert.equal(isNextScript(chunks.replace('"static/chunks/a1.js"', f)), false, f);
  assert.equal(isNextScript(chunks, (path) => path === '/_next/static/chunks/a1.js'), true);
  assert.equal(isNextScript(chunks, () => false), false);
});

const NAME = 'Content-Security-Policy';
const SITE_RULES = [
  { source: '/(.*)', headers: Object.entries(HEADERS).map(([key, value]) => ({ key, value })) },
  { source: '/schema/(.*)', headers: [{ key: 'Access-Control-Allow-Origin', value: '*' }] },
  { source: '/(.*)\\.mjs', headers: [{ key: 'Content-Type', value: 'text/javascript; charset=utf-8' }] },
  { source: '/schema/LICENSE(/?)', headers: [{ key: 'Content-Type', value: 'text/plain; charset=utf-8' }] },
];
const OWN = new Map(NEXT_PAGES.map((path) => [path, `policy of ${path}`]));
const OTHERS = ['/', '/404.html', '/nowhere/', '/docs', '/docs/x', '/schema/0.1/', '/schema/0x1', '/schema/0.1/avatar.json', '/brand/mark.svg', '/LICENSES/CC0-1.0.txt', '/spec/index.html', '/spec', '/schema/0.1/index.html', '/schema/0.1/index.txt', '/spec/index.txt', '/search.json', '/_next/static/chunks/a.js', '/schema/LICENSE', '/schema/LICENSE/', ...NEXT_PAGES.flatMap(nearMisses)];
const SPLIT = splitPolicy(SITE_RULES, NAME, OWN);
const skip = SPLIT.find((r) => r.source.includes('?!'));
const withSkip = (source) => SPLIT.map((r) => (r === skip ? { ...r, source } : r));

test('every address matches one policy rule: a page its own, all others the site policy', () => {
  assert.deepEqual(ruleProblems(SPLIT, NAME, OWN, BASE, OTHERS), []);
  assert.equal(SPLIT.length, SITE_RULES.length + 1 + NEXT_PAGES.length);
  assert.deepEqual(skip.headers, [{ key: NAME, value: BASE }]);
  assert.deepEqual(SPLIT[0], { source: '/(.*)', headers: SITE_RULES[0].headers.filter((h) => h.key !== NAME) });
  assert.deepEqual(SPLIT.slice(1, SITE_RULES.length), SITE_RULES.slice(1));
  for (const path of NEXT_PAGES) assert.ok(!nearMisses(path).some((p) => OWN.has(p)), path);
});

test('a broken skip list is reported', () => {
  const broken = {
    'a page left out': skip.source.replace('spec/|', ''),
    'an address too many': skip.source.replace('spec/|', 'spec/|brand/mark\\.svg|'),
    'a dot that matches anything': skip.source.replace('0\\.1', '0.1'),
    'no end': skip.source.replace(')$)', '))'),
    'no list': '/(.*)',
    'nothing left': '/((?!).*)',
  };
  for (const [what, source] of Object.entries(broken)) {
    assert.notEqual(source, skip.source, what);
    assert.notDeepEqual(ruleProblems(withSkip(source), NAME, OWN, BASE, OTHERS), [], what);
  }
  assert.match(ruleProblems(withSkip(broken['no end']), NAME, OWN, BASE, ['/docs/x']).join(), /\/docs\/x: matches 0 rules/);
  assert.match(ruleProblems(withSkip(broken['a page left out']), NAME, OWN, BASE, []).join(), /^\/spec\/: matches 2 rules/);
  assert.match(ruleProblems(SPLIT.filter((r) => r.source !== '/brand/'), NAME, OWN, BASE, []).join(), /^\/brand\/: matches 0 rules/);
  assert.match(ruleProblems(SPLIT.map((r) => (r.source === '/brand/' ? { ...r, headers: [{ key: NAME.toLowerCase(), value: 'x' }] } : r)), NAME, OWN, BASE, []).join(), /^\/brand\/: gets a/);
});

test('one page may reach the live service, and no other', () => {
  const { path, connect } = LIVE_PAGE, base = { header: BASE, meta: CSP }, meta = (policy) => `<head><meta http-equiv="Content-Security-Policy" content="${policy}"></head>`, mine = connectPolicy(BASE, connect);
  assert.equal(mine, BASE.replace("connect-src 'self'", "connect-src 'self' https://live.avatarspec.org wss://live.avatarspec.org"));
  for (const bad of ['https://*.avatarspec.org', 'https:', '*', 'http://live.avatarspec.org', "'unsafe-inline'", 'https://a.example; script-src *', 'https://a.example/x', 'wss://a.example b.example']) assert.throws(() => connectPolicy(BASE, [bad]), /not one plain host/, bad);
  assert.throws(() => connectPolicy(mine, connect), /to add to/);
  const pages = new Map([['/index.html', meta(CSP)], [`${path}index.html`, meta(connectPolicy(CSP, connect))]]), rules = splitPolicy(SITE_RULES, NAME, new Map([[path, mine]])), check = (p = pages, r = rules, at = path) => connectProblems(p, r, at, connect, base).join('\n');
  assert.equal(check(), '');
  assert.deepEqual(ruleProblems(rules, NAME, new Map([[path, mine]]), BASE, [...OTHERS, ...nearMisses(path)]), []);
  assert.equal(check(new Map([['/index.html', meta(CSP)]]), SITE_RULES, null), '', 'switched off: none');
  assert.match(check(pages, rules, null), /names the live service/);
  assert.match(check(new Map([...pages, ['/x/index.html', meta(connectPolicy(CSP, connect))]])), /^\/x\/index.html: may connect/);
  assert.match(check(new Map([['/index.html', meta(CSP)]])), /isn't in the build/);
  for (const html of ['<head></head>', meta(CSP), meta(connectPolicy(CSP, connect).replace("script-src 'self'", 'script-src *')), meta(connectPolicy(CSP, connect)).repeat(2)]) assert.match(check(new Map([...pages, [`${path}index.html`, html]])), /isn't exactly/, html);
  assert.match(check(pages, SITE_RULES), /has 0 policy rules/);
  assert.match(check(pages, [...rules, rules.at(-1)]), /has 2 policy rules/);
  assert.match(check(pages, [...rules, { source: '/(.*)', headers: [{ key: NAME, value: mine }] }]), /names the live service/);
  assert.match(check(pages, rules.map((r) => (r.source === path ? { ...r, headers: [{ key: NAME, value: mine.replace("'none'", '*') }] } : r))), /has 0 policy rules/);
  assert.equal(HOLD.includes('demo/live/'), !LIVE_PAGE.on);
  assert.match(HEADERS['Permissions-Policy'], /microphone=\(\)/);
});

test('only plain addresses and sources that can be read are taken', () => {
  for (const path of ['/a(b)/', '/a:b/', '/a|b/', '/a*', 'a/', '/a b/']) assert.throws(() => splitPolicy(SITE_RULES, NAME, new Map([[path, 'x']])), /not a plain address/, path);
  assert.throws(() => splitPolicy([...SITE_RULES, SITE_RULES[0]], NAME, OWN), /expected one rule/);
  assert.throws(() => splitPolicy(SITE_RULES.slice(1), NAME, OWN), /expected one rule/);
  for (const source of ['/:path', '/a*', '/(a', '/(a)?', '/{a}', '/a)']) assert.throws(() => sourcePattern(source), new RegExp('bracket|read'), source);
  assert.ok(sourcePattern('/(.*)\\.mjs').test('/a/b.mjs') && !sourcePattern('/(.*)\\.mjs').test('/a/bxmjs'));
  for (const [path, is] of [['/a/LICENSE', true], ['/a/LICENSE/', true], ['/a/LICENSE//', false], ['/a/LICENSE.md', false], ['/x/a/LICENSE', false]]) assert.equal(sourcePattern('/a/LICENSE(/?)').test(path), is, path);
});
