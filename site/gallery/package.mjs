// A package's own page. One order everywhere, in the HTML too: the name, the avatar, what you can do with it, then the facts.
// Everything here comes from the package's files, so it is other people's text: escaped, and linked only to https.
import { esc } from '../paths.mjs';
import * as quote from '../assets/package/quote.js';
import { picture } from './catalog.mjs';
import { rights } from './license.mjs';

/** What stands on the stage, from what the package holds. */
export function kindOf(p, manifest) {
  if (p.capabilities.includes('generative')) return 'generative';
  if (p.format === '3d') return manifest.body?.model?.profile === 'VRMC_vrm-1.0' ? 'toy' : 'body'; // VRM 1.0 has a face with emotions
  if (manifest.body?.atlas) return 'sprite';
  return Object.keys(p.preview.loop).length ? 'character' : 'set';
}

/**
 * Whether a style writes an initial that is not the name's own. It is the first letter of the seed, and the seed is a hash: beside a
 * name it would look like a mistake. So these pages show the package's samples without names, and ask for none.
 */
export const drawsLetter = (definition, renderer) => renderer.initial !== 'name' && JSON.stringify(definition.components ?? {}).includes('{"type":"variable","name":"initial"}');

const VOICES = '/voice/sources/'; // where the recordings on these pages come from
const say = (text, values) => text.replace(/\{(\w+)\}/g, (all, key) => values[key] ?? all);
const spoken = (mode) => mode.replace('needs-you', 'needs you');
const modesOf = (p) => [...p.states, ...p.moods].filter((s) => picture(p, 'still', s));

// ---------- who made it, and what you may do with it ----------

// An address somebody else wrote: https only, and nothing in front of the host that could pass for one (https://good.example@bad.example).
function address(url) {
  if (typeof url !== 'string' || !/^https:\/\//.test(url) || !URL.canParse(url)) return null;
  const u = new URL(url);
  return u.username || u.password ? null : u;
}
const link = (url, html) => (address(url) ? `<a href="${esc(url)}" rel="noopener noreferrer">${html}</a>` : html);
/** A link that reads as a name or a title: where it really goes stands beside it. */
const named = (url, html) => (address(url) ? `${link(url, html)} <small class="host">${esc(address(url).host)}</small>` : html);
/** An address in here stays plain text (SPEC.md §7.10). */
const paragraphs = (text) => text.split(/\n\s*\n/).map((t) => `<p>${esc(t)}</p>`).join('');
const and = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0]);

function licensed(step, words) {
  if (!step.license) return `<span class="unknown">${esc(words.package.unknown)}</span>`;
  const text = esc(words.licenses[step.license]?.label ?? step.license);
  return (address(step.licenseUrl)?.hostname === 'creativecommons.org' ? link : named)(step.licenseUrl, text);
}

/** Throws when the package's history and its license don't agree. */
function facts(p, manifest, words, letter) {
  const w = words.package, { origin, license } = manifest;
  const means = rights(origin, license.art, words.licenses, words.rights);
  const author = p.author ? esc(p.author) : `<span class="unknown">${esc(w.unknown)}</span>`;
  return `<div class="id">${p.summary ? `<p class="about">${esc(p.summary)}</p>` : ''}${letter ? `<p class="about">${esc(w.letter)}</p>` : ''}
<dl><div class="by"><dt>${esc(w.author)}</dt><dd>${author}</dd></div><div><dt>${esc(w.format)}</dt><dd>${esc(words.formats[p.format].label)}</dd></div><div><dt>${esc(w.license)}</dt><dd>${licensed(origin.steps.at(-1), words)}</dd></div></dl>
<p class="rights">${esc(means)}${license.marks ? ` ${esc(words.rights.marks)}` : ''} <a href="#details">${esc(w.story)}</a></p></div>`;
}

/** Every step in order, oldest first. null means nobody recorded it, and the page says so; a missing field means no line at all. */
function story({ origin: { steps, note } }, talks, words) {
  const w = words.package, unknown = `<span class="unknown">${esc(w.unknown)}</span>`, many = steps.length > 1;
  const items = steps.map((s, i) => {
    const source = s.title === undefined ? '' : `<span>${esc(w.source)}: ${s.title === null ? unknown : named(s.url, esc(s.title))}</span>`;
    const changes = s.changes === undefined ? '' : s.changes === null ? `<p>${esc(w.changed)}: ${unknown}</p>` : paragraphs(s.changes);
    return `<li><h3>${esc(i ? w.adapted : w.made)} ${and(s.by.map((who) => named(who.url, esc(who.name))))}</h3><p class="facts">${source}<span>${esc(w.license)}: ${licensed(s, words)}</span></p>${changes}</li>`;
  }).join('\n');
  return `<section class="details" id="details" aria-labelledby="story"><h2 id="story">${esc(w.details)}</h2>${many ? `<p class="note">${esc(w.oldest)}</p>` : ''}
<ol${many ? '' : ' class="one"'}>${items}</ol>${note ? `<div class="more">${paragraphs(note)}</div>` : ''}${talks ? `<p class="note voice">${esc(w.voice)} <a href="${VOICES}">${esc(w.voiceSources)}</a></p>` : ''}</section>`;
}

// ---------- the stage, and what you can do with it ----------

const pic = (src, px, pack) => `<span class="pic"${pack ? ` data-pack="${pack}"` : ''}><img src="${src}" alt="" width="${px}" height="${px}" loading="lazy"></span>`;
const term = (words, capability) => `<p class="term">${esc(words.capabilities[capability].means)}</p>`;
// Off until the avatar has loaded and can answer: its script turns them on.
const button = (action, text, more = '') => `<button type="button" data-do="${action}"${more} disabled>${esc(text)}</button>`;
const hint = (text) => `<span class="hint">${esc(text)}</span>`;
const keys = (waves) => `<p class="note keys" id="keys">Keys: <kbd>A</kbd> <kbd>D</kbd> or <kbd>←</kbd> <kbd>→</kbd> walk, <kbd>Shift</kbd> runs${waves ? ', <kbd>Space</kbd> waves' : ''}.</p>`;
const key = (...names) => names.map((k) => `<kbd>${k}</kbd>`).join(' ');
/** For a body that walks every way. The keys count once the stage has the focus, and a click gives it that. */
const keys3d = (waves) => `<p class="note keys" id="keys">Keys: click the stage first. ${key('W', 'A', 'S', 'D')} or the arrow keys walk, ${key('Q', 'E')} turn${waves ? `, ${key('Space')} waves` : ''}.</p>`;

function controls(kind, p, page, words) {
  const w = words.package;
  const talk = page.talks ? `<div class="try-it"><button type="button" class="main" id="talk">${esc(w.talk)}</button><p class="line" id="line">${esc(words.capabilities.talks.means)}</p></div>` : '';
  const who = `<div class="who" id="who"><img src="${page.sharp('idle')}" alt="${esc(p.name)}, idle" width="512" height="512"></div>`;
  // The stage takes the keys for itself, so it is an application. Turning also has a slider of its own, which shows while it has the focus.
  const roams = `<canvas tabindex="0" role="application" aria-label="${esc(say(w.steer, { name: p.name }))}" aria-describedby="keys"></canvas><label class="spin"><span>${esc(say(w.turn, { name: p.name }))}</span><input type="range" id="spin" min="-180" max="180" step="15" value="0" disabled></label>`;
  const sends = `<span class="hint">${esc(w.floor)}<span> ${esc(w.drag)}</span></span>`; // a phone has room for the first part only
  const trouble = '<p class="trouble" id="trouble" role="status"></p>';
  const open = p.open ? ' open' : '';
  return {
    generative: () => [`<div class="stage${open}" id="stage">${who}${trouble}</div>`,
      page.letter ? `<div class="call"><div><button type="button" id="shuffle">${esc(w.shuffle)}</button></div></div>${talk}` : `<div class="call"><label for="name">${esc(w.name)}</label><div><input id="name" type="text" maxlength="40" placeholder="${esc(p.preview.seed)}" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="done"><button type="button" id="shuffle">${esc(w.shuffle)}</button></div>${term(words, 'generative')}</div>${talk}`],
    character: () => [`<div class="stage open" id="stage">${who}${page.face ? hint(w.follows) : ''}${trouble}</div>`, talk],
    set: () => [`<div class="stage set" id="stage"><div id="set">${modesOf(p).map((s) => `<button type="button" data-mode="${esc(s)}" aria-pressed="false"><span class="cell"><img src="${page.sharp(s)}" alt="" width="160" height="160"></span><span>${esc(spoken(s))}</span></button>`).join('')}</div><div class="who" id="who"></div>${trouble}</div>`,
      `<p class="term" id="means" aria-live="polite">${esc(w.press)}</p>${talk}`],
    sprite: () => [`<div class="stage" id="stage"><img class="wait" src="${page.sharp('idle')}" alt="" width="512" height="512"><canvas role="img" tabindex="0" aria-label="${esc(say(w.loading, { name: p.name }))}" aria-describedby="keys"></canvas><span class="badge" id="badge" hidden></span><div class="who" id="who"></div>${hint(w.tap)}${trouble}</div>`,
      `<div><div class="acts">${button('left', w.walkLeft)}${button('right', w.walkRight)}${page.waves ? button('wave', w.wave) : ''}</div>${term(words, 'walks')}${keys(page.waves)}</div>${talk}`],
    body: () => [`<div class="stage" id="stage"><img class="wait" src="${page.sharp('idle')}" alt="${esc(p.name)}, idle" width="512" height="512">${roams}${sends}${trouble}</div>`,
      `<div><div class="acts">${button('walk', w.walk, ' aria-pressed="false"')}${button('greet', w.wave)}${button('celebrate', w.celebrate)}</div>${term(words, 'walks')}${keys3d(true)}</div>${talk}`],
    toy: () => [`<div class="stage portrait" id="stage"><img class="wait" src="${page.poster ?? page.sharp('idle')}" alt="${esc(p.name)}, idle" width="1600" height="800">${roams}${sends}${trouble}</div>`,
      `<fieldset class="feel"><legend>${esc(w.feels)}</legend><div class="acts">${Object.entries(words.emotions).map(([key, text]) => `<button type="button" data-emotion="${esc(key)}" aria-pressed="${key === 'none'}">${esc(text)}</button>`).join('')}</div></fieldset>${keys3d(false)}${talk}`],
  }[kind]();
}

const strip = (p, page, words) => `<section class="doing" id="states" aria-labelledby="doing"><h2 id="doing">${esc(words.package.doing)}</h2><p id="means">${esc(words.states.idle)}</p><div class="strip">${modesOf(p).map((s) => `<button type="button" data-mode="${esc(s)}" aria-pressed="${s === 'idle'}">${pic(page.sharp(s), 96)}<span>${esc(spoken(s))}</span></button>`).join('')}</div></section>`;

const others = (page, words) => `<section class="others" aria-labelledby="others"><h2 id="others">${esc(page.letter ? words.package.faces : words.package.others)}</h2><p>${esc(words.package.othersNote)}</p><div id="crowd" class="crowd">${page.samples.map((s, i) => `<button type="button" data-name="${esc(s.name)}" aria-pressed="false"${page.letter ? ` aria-label="${esc(say(words.package.face, { n: i + 1 }))}"` : ''}>${pic(s.picture, 96)}${page.letter ? '' : `<span>${esc(s.name)}</span>`}</button>`).join('')}</div></section>`;

// ---------- how to use it ----------

const fill = (key, text = '') => `<b data-fill="${key}">${esc(text)}</b>`;
const code = (id, html, w) => `<div class="code"><pre id="${id}" tabindex="0"><code>${html}</code></pre><button type="button" data-copy="${id}">${esc(w.copy)}</button></div>`;

function use(p, kind, page, words) {
  const w = words.package, folder = p.slug.split('/').pop(), any = kind === 'generative', seed = page.seed;
  const moves = [p.capabilities.includes('walks') && 'walk', p.format === '3d' && 'turn'].filter(Boolean); // on this page, but not with the tag
  const html = `&lt;script type="module" src="/as-avatar.js"&gt;&lt;/script&gt;\n&lt;as-avatar src="/${folder}/avatar.json"\n  name="${fill('html-name', quote.html(seed))}" ${fill('html-mode', 'state="idle"')} size="128"&gt;&lt;/as-avatar&gt;`;
  const js = `const avatar = document.querySelector('as-avatar');\navatar.setExpression({ ${fill('js-mode', "state: 'idle'")} });`;
  // The style and the seed, and for a package that writes the name's initial, the letter to put in the style (SPEC.md §7.10).
  const named = fill('js-name', quote.js(seed));
  const plain = "const style = new Style(await get(renderer.definition));\n\n";
  const lettered = `const name = ${named};\n\n// The first letter or digit of the name, or a dash\nconst first = name.normalize('NFKC').match(/(?!\\p{Default_Ignorable_Code_Point})[\\p{Lu}\\p{Ll}\\p{Lt}\\p{Lo}\\p{Nd}]/u)?.[0] ?? '-';\nconst letter = /\\p{Script=Georgian}/u.test(first) ? first : String.fromCodePoint(first.toUpperCase().codePointAt(0));\nconst own = (key, v) =&gt; (v?.type === 'variable' &amp;&amp; v.name === 'initial' ? letter : v);\nconst style = new Style(JSON.parse(JSON.stringify(await get(renderer.definition)), own));\n\n`;
  const draw = `import { Avatar, Style } from '@dicebear/core'; // version 11, from npm\n\nconst get = async (file) =&gt; (await fetch(\`/${folder}/\${file}\`)).json();\nconst { renderer } = await get('avatar.json');\n${page.initial ? lettered : plain}const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(${page.initial ? 'name' : named}));\nconst seed = [...new Uint8Array(bytes)].map((b) =&gt; b.toString(16).padStart(2, '0')).join('');\n\nconst svg = new Avatar(style, { ...renderer.options, ...renderer.expressions${fill('js-key', "['idle']")}, seed }).toString();\ndocument.querySelector('img').src = \`data:image/svg+xml,\${encodeURIComponent(svg)}\`;`;
  const [before, after] = esc(w.cannotTag).split('{name}');
  const tab = (id, text, on) => `<button type="button" role="tab" id="tab-${id}" aria-controls="use-${id}" aria-selected="${on}"${on ? '' : ' tabindex="-1"'}>${text}</button>`;
  return `<section class="use" aria-labelledby="use"><h2 id="use">${esc(w.use)}</h2>
<div role="tablist" aria-labelledby="use">${tab('html', 'HTML', true)}${tab('js', 'JavaScript', false)}</div>
<div role="tabpanel" id="use-html" aria-labelledby="tab-html"><p class="note">Copy <a href="/as-avatar.js" download>as-avatar.js</a> <span class="element-version">${esc(say(w.version, { version: page.element }))}</span> and the <a href="${esc(page.source)}" rel="noopener noreferrer">${esc(folder)} folder</a> to your site first.${page.needs ? ` <span class="older">${esc(say(w.needs, { version: page.needs })).replace('as-avatar.js', '<span>as-avatar.js</span>')}</span>` : ''}</p>${code('code', html, w)}${moves.length ? `<p class="note">${esc(say(w.flat, { moves: moves.join(' or ') }))}</p>` : ''}${any ? `<p class="note" id="only" role="status" hidden>${before}<span id="only-name"></span>${after}</p>` : ''}</div>
<div role="tabpanel" id="use-js" aria-labelledby="tab-js"><p class="note">${esc(w.js)}</p>${code('code-js', js, w)}${any ? `<p class="note">${esc(w.any)}</p>${code('code-any', draw, w)}` : ''}</div>${page.model ? `<div class="take"><a class="btn" href="${esc(page.model.href)}" download>${esc(say(w.download, { name: p.name }))}</a><p class="note">${esc(say(w.vrm, { size: page.model.size }))}</p></div>` : ''}</section>`;
}

const sizes = (p, page, words) => `<section aria-labelledby="sizes"><h2 id="sizes">${esc(words.package.sizes)}</h2><div class="sizes">${[24, 32, 48, 64, 96].filter((s) => s >= p.minPx).map((s) => `<figure><span class="pic" data-size="${s}"><img src="${page.sharp('idle')}" alt="" width="${s}" height="${s}"></span><figcaption>${s}</figcaption></figure>`).join('')}</div><p class="note">${esc(p.minPx > 24 ? say(words.package.best, { px: p.minPx }) : words.package.anySize)}</p></section>`;

const files = (page, words) => `<details class="filelist"><summary>${esc(words.package.files)} <span>${page.files.length}</span></summary><table class="files"><tbody>${page.files.map((f) => `<tr><td><a href="${esc(f.href)}"><code>${esc(f.name)}</code></a></td><td class="num">${esc(f.size)}</td></tr>`).join('')}</tbody></table></details>`;

function pager(p, packages, words) {
  const at = packages.indexOf(p), n = packages.length, w = words.package;
  const to = (x, word) => `<a href="/packages/${x.slug}/">${pic(picture(x, 'still', 'idle'), 64, x.slug)}<span><small>${esc(word)}</small>${esc(x.name)}</span></a>`;
  return `<nav class="pager" aria-label="${esc(w.more)}">${to(packages[(at + n - 1) % n], w.previous)}${to(packages[(at + 1) % n], w.next)}</nav>`;
}

// ---------- the page ----------

/** What the page's scripts need, as one attribute: the site's rules allow no inline data block. */
function dataOf(p, page, words) {
  const w = words.package, kind = page.kind, modes = modesOf(p);
  return {
    slug: p.slug, title: p.name, seed: page.seed, moods: p.moods,
    states: Object.fromEntries(modes.map((s) => [s, words.states[s]])),
    stills: Object.fromEntries(modes.map((s) => [s, page.sharp(s)])),
    loops: Object.fromEntries(modes.filter((s) => picture(p, 'loop', s)).map((s) => [s, picture(p, 'loop', s)])),
    say: { talk: w.talk, stop: w.stop, cannotDraw: w.cannotDraw, cannotTalk: w.cannotTalk, failed: w.failed, press: w.press, walk: w.walk, copy: w.copy, copied: w.copied, select: w.select },
    ...(page.talks && page.face && { face: page.face }),
    ...(page.line && { line: page.line }),
    ...(kind === 'generative' && { mouths: page.mouths ?? undefined, names: page.letter ? page.samples.map((s) => s.name) : words.names, samples: page.samples.map((s) => s.name), letter: page.letter || undefined }),
  };
}

export const descriptionOf = (p, manifest, words) => say(words.package.description, { name: p.name, format: words.formats[p.format].label, license: words.licenses[manifest.license.art]?.label ?? manifest.license.art });

/** The script each kind of page needs, besides use.js. */
export const scriptsOf = (kind) => [`/assets/package/${kind}.js`, '/assets/package/use.js'];

/**
 * The page's content.
 * @param {object} p the package's catalog entry
 * @param {object} manifest its avatar.json
 * @param {object[]} packages every entry, in the gallery's order
 * @param {object} words site/gallery/words.json
 * @param {{ kind: string, seed: string, talks: boolean, face?: string, mouths?: object, letter?: boolean, initial?: boolean, samples: { name: string, picture: string }[],
 *   element: string, poster?: string, line?: string, model?: { href: string, size: string }, files: { name: string, href: string, size: string }[], source: string, sharp: (state: string) => string }} page what the build
 *   found in the package's folder
 */
export function packageHtml(p, manifest, packages, words, page) {
  const { kind } = page, [stage, toy] = controls(kind, p, page, words);
  return `<main id="content" class="demo gal pack is-${kind}${page.letter ? ' is-letter' : ''}" data-pack="${p.slug}" data-page="${esc(JSON.stringify(dataOf(p, page, words)))}">
<p class="back"><a href="/gallery/">${esc(words.package.back)}</a></p>
<div class="show"><h1>${esc(p.name)}</h1>
${stage}
<div class="toy">${toy}</div>
${facts(p, manifest, words, page.letter)}</div>
${kind === 'set' ? '' : strip(p, page, words)}
${kind === 'generative' ? others(page, words) : ''}
<div class="quiet">${use(p, kind, page, words)}
${sizes(p, page, words)}</div>
${story(manifest, page.talks, words)}
${files(page, words)}
${pager(p, packages, words)}
</main>`;
}
