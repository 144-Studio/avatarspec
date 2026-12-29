// The home page: a stage where seven avatars are one agent, a crowd that links to the packages' pages, and three ways in.
// The pictures of the first name, the crowd's faces and the three at the end are drawn here, at build time, by the same
// library and from the same package files as site/assets/draw/draw.js uses in the browser. Scripts: site/assets/front/.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Avatar, Style } from '../assets/draw/dicebear-core-11.2.1.js';
import { picture, sharp } from '../gallery/catalog.mjs';
import { esc } from '../paths.mjs';

const TITLE = 'An open standard for agent avatars';
export const DESCRIPTION = 'An open standard for agent avatars. Give any agent a face, and see what it’s doing at a glance.';

// The stage, left to right. The middle one starts in front. A generative one is redrawn for every name; the others have pictures.
const CAST = ['voxel-art-states', 'toon-adventurer', 'sprouts-states', 'bears-states', 'polybot-l3', 'open-peeps-states', 'critters-states'];
const FRONT = CAST[(CAST.length - 1) / 2];
const NAME = 'otis';
// What the buttons offer. "glad" is a mood: the agent is idle, and glad.
const DOING = { idle: ['idle', 'is idle'], thinking: ['thinking', 'is thinking'], working: ['working', 'is working'], speaking: ['speaking', 'is speaking'], 'needs-you': ['needs you', 'needs you'], glad: ['glad', 'is glad'] };
const POOL = ['ziggy', 'ada', 'biscuit', 'marlow', 'saffron', 'otis', 'wren', 'fig', 'noodle', 'comet', 'tango', 'maple', 'ferris', 'clover', 'mango', 'quartz', 'poppy', 'sable', 'tofu', 'yarrow', 'zephyr', 'scout', 'nova', 'bean', 'waffle', 'hazel', 'rook', 'pip'];

// The crowd, eight to a row, placed so that neighbours differ: a package, and the name a generative one is drawn from.
// Its first picture is one file, crowd.webp. After a change here, or to one of these packages' art, run tools/front/crowd.mjs.
export const CROWD = [
  ['moods-states', 'marlow'], ['jonna-states', 'nova'], ['pixelbot-states', 'juno'], ['cats-states', 'ziggy'], ['blockbuddies/heavy-kakapo'], ['voxel-art-states', 'juno'], ['lorelei-states', 'pip'], ['toon-adventurer'],
  ['understudy'], ['clay-states', 'pip'], ['open-peeps-states', 'rook'], ['blockbuddies/gritty-sphinx'], ['bears-states', 'scout'], ['pixel-art-states', 'tango'], ['sprouts-states', 'nova'], ['marbles-states', 'ziggy'],
  ['dogs-states', 'nova'], ['polybot-l3'], ['thumbs-states', 'scout'], ['line-face-states', 'nova'], ['critters-states', 'scout'], ['minimal-l0'], ['voxel-bot-states', 'juno'], ['cutouts-states', 'juno'],
];
const CROWD_DOES = ['thinking', 'working', 'speaking', 'needs-you', 'glad', 'curious'];

// The three at the end: a file name, who looks over the panel, and the panel. An `id` is an old link target of this page.
const WAYS = [
  ['use', ['moods-states', 'marlow', 'speaking'], '/docs/hosts/', 'Use one', 'Copy a few files, add one HTML tag, and it’s in your app.'],
  ['make', ['clay-states', 'pip', 'working'], '/docs/authors/', 'Make one', 'Start with a few drawings. Go as far as 3D.', 'levels-title'],
  ['read', ['open-peeps-states', 'rook', 'thinking'], '/spec/', 'Read the spec', 'Free and open. This is version 0.1, so expect changes.'],
];

/** Draws the generative packages of a checkout: `draw(slug, name, state, { still, cut })` is an SVG, cut out when it has no ground. */
export function artist(root) {
  const styles = new Map();
  const read = (slug, file) => JSON.parse(readFileSync(join(root, 'packages', slug, file), 'utf8'));
  return (slug, name, state, { still = false, cut = false } = {}) => {
    if (!styles.has(slug)) {
      const { renderer, license } = read(slug, 'avatar.json');
      if (license?.art !== 'CC0-1.0') throw new Error(`the home page draws ${slug} without its credit, and its art is ${license?.art}`);
      styles.set(slug, { renderer, style: new Style(read(slug, renderer.definition)) });
    }
    const { renderer, style } = styles.get(slug), options = { ...renderer.options, ...renderer.expressions[state] };
    if (still) for (const key of Object.keys(options)) if (key.endsWith('Animation')) delete options[key];
    if (cut) options.backgroundColor = ['#ffffff00'];
    const svg = new Avatar(style, { ...options, seed: createHash('sha256').update(name).digest('hex') }).toString();
    return svg.replace(/<!--.*?-->|<metadata.*?<\/metadata>/gs, ''); // the credit is on each package's page
  };
}

/** The packages named here, from the catalog, or an error that names a missing one. */
const finder = (packages) => (slug) => {
  const p = packages.find((x) => x.slug === slug);
  if (!p) throw new Error(`site/front/front.mjs names ${slug}, which is not in the packages' catalog`);
  return p;
};
const needed = (src, what) => { if (!src) throw new Error(`the home page needs ${what}`); return src; };

/** What stands on each crowd tile at rest, for tools/front/crowd.mjs: an SVG, or a picture's address. */
export const crowdAtRest = (packages, draw) => CROWD.map(([slug, name]) => (name ? draw(slug, name, 'idle', { still: true }) : picture(finder(packages)(slug), 'still', 'idle')));

/**
 * The page and the files it loads.
 * @param {string} root
 * @param {object[]} packages the catalog, each with its stage colour
 * @param {object} words site/gallery/words.json
 * @returns {{ html: string, files: Record<string, string>, stages: object[] }} `files` by address, `stages` the packages whose colour the page uses
 */
export function homePage(root, packages, words, fileExists) {
  const find = finder(packages), draw = artist(root), files = {}, cast = CAST.map(find);
  const isDrawn = (p) => p.capabilities.includes('generative');
  const pictures = Object.fromEntries(cast.filter((p) => !isDrawn(p)).map((p) => [p.slug, Object.fromEntries(Object.keys(DOING).map((s) => [s, needed(picture(p, 'still', s), `a ${s} picture from ${p.slug}`)]))]));

  // First paint: one still picture each. The first name in every state is one file, so the first press is instant.
  const first = {};
  for (const p of cast.filter(isDrawn)) {
    files[`/assets/front/cast/${p.slug}.svg`] = draw(p.slug, NAME, 'idle', { still: true, cut: true });
    first[p.slug] = Object.fromEntries(Object.keys(DOING).map((s) => [s, draw(p.slug, NAME, s, { cut: true })]));
  }
  files['/assets/front/cast.json'] = JSON.stringify(first);

  // The crowd's other faces, in one file: a drawing, or the address of a picture.
  const crowd = CROWD.map(([slug, name]) => ({ p: find(slug), name }));
  files['/assets/front/crowd.json'] = JSON.stringify(crowd.map(({ p, name }) => Object.fromEntries(CROWD_DOES.flatMap((s) => {
    if (name) return [[s, draw(p.slug, name, s)]];
    const src = sharp(p, s, fileExists);
    return src ? [[s, src.endsWith('.svg') ? readFileSync(join(root, src), 'utf8') : src]] : [];
  }))));

  const start = (p) => pictures[p.slug]?.idle ?? `/assets/front/cast/${p.slug}.svg`, mid = CAST.indexOf(FRONT);
  const one = (p, i) => `<button type="button" class="one" data-id="${p.slug}" data-slot="${i - mid}" aria-label="${i === mid ? 'Say hi' : `Bring ${esc(p.name)} to the front`}"><span class="lean"><span class="pose"><img src="${start(p)}" alt="" width="512" height="512"></span></span></button>`;
  const tile = ({ p }, i) => `<li><a href="/packages/${p.slug}/" aria-label="${esc(p.name)}, ${esc(words.formats[p.format].label)}"><span class="pic n${i}" data-pack="${p.slug}"></span><span class="tag" aria-hidden="true"></span></a></li>`;
  const way = ([file, who, href, title, text, id]) => {
    const [slug, name, state] = who;
    files[`/assets/front/ways/${file}.svg`] = draw(slug, name, state, { still: true, cut: true });
    files[`/assets/front/ways/${file}-glad.svg`] = draw(slug, name, 'glad', { still: true, cut: true });
    return `<li${id ? ` id="${id}"` : ''}><a href="${href}"><img src="/assets/front/ways/${file}.svg" alt="" width="160" height="160" loading="lazy"><span class="panel"><span class="h">${title}</span><span>${text}</span></span></a></li>`;
  };
  const data = { name: NAME, say: Object.fromEntries(Object.entries(DOING).map(([s, [, say]]) => [s, say])), pictures, titles: Object.fromEntries(cast.map((p) => [p.slug, p.name])), pool: POOL };
  const html = `<main id="content">
<section class="hero" aria-labelledby="intro-title">
<h1 id="intro-title">${TITLE}</h1><p class="lede">Give any agent a face, and see what it’s doing at a glance.</p>
<div class="photo" id="photo" role="group" aria-label="Seven avatars, all the same agent" data-home="${esc(JSON.stringify(data))}"><p class="say" id="say"><b>${NAME}</b> <span>${DOING.idle[1]}</span></p><a class="meet" id="meet" href="/packages/${FRONT}/">Meet ${esc(find(FRONT).name)} <span aria-hidden="true">→</span></a>${cast.map(one).join('')}</div>
<div class="play"><div class="call"><label for="name">Name your agent</label><div><input id="name" type="text" value="${NAME}" maxlength="40" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="done"><button type="button" class="main" id="shuffle">Shuffle</button></div><p class="trouble" id="trouble" role="status"></p></div>
<fieldset class="doing"><legend>What’s it doing?</legend><div>${Object.entries(DOING).map(([s, [label]]) => `<button type="button" data-state="${s}" aria-pressed="${s === 'idle'}">${label}</button>`).join('')}</div></fieldset></div>
<p class="visually-hidden" role="status" id="heard"></p></section>
<section class="many" aria-labelledby="gallery-title"><h2 id="gallery-title">Pick any look</h2><p>Drawn, pixel or 3D: you can tell what your agent is doing.</p>
<ul class="crowd" id="crowd">${crowd.map(tile).join('')}</ul>
<div class="more"><a class="btn primary" href="/gallery/">See all ${packages.length} avatars</a><a class="btn" id="wall-title" href="/gallery/voice/">Hear them talk</a><button type="button" class="btn quiet" id="pause" hidden>Pause movement</button></div></section>
<section class="ways" id="paths-title" aria-label="Start here"><ul>${WAYS.map(way).join('')}</ul></section>
</main>`;
  return { html, files, stages: crowd.map(({ p }) => p) };
}
