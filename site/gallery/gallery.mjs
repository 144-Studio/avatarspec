// The gallery page: one card per package in the catalog, and filters made from the labels the catalog uses.
import { esc } from '../paths.mjs';
import { picture } from './catalog.mjs';

// What a card plays, in this order, where the package has a picture for it.
const PLAYS = ['listening', 'thinking', 'speaking', 'glad'];

const playsOf = (p) => PLAYS.filter((s) => picture(p, 'still', s)).map((s) => ({ s, loop: picture(p, 'loop', s) ?? picture(p, 'still', s), still: picture(p, 'still', s) }));

/** The most pictures one visit can ask for: every card's own, and everything it plays. The build keeps this under REQUEST_LIMIT. */
export const mostPictures = (packages) => packages.reduce((n, p) => n + 1 + playsOf(p).length, 0);
export const REQUEST_LIMIT = 300 - 20; // 300 a visit, less the page and its own styles, fonts and scripts

function card(p, words) {
  const plays = playsOf(p);
  return `<li class="card" data-format="${esc(p.format)}" data-can="${esc(p.capabilities.join(' '))}" data-plays="${esc(JSON.stringify(plays))}">
<a href="/packages/${p.slug}/"><span class="pic" data-pack="${p.slug}"><img src="${picture(p, 'still', 'idle')}" alt="" width="200" height="200" loading="lazy"><span class="now" aria-hidden="true"></span></span><span class="name">${esc(p.name)}</span>${words.formats[p.format].onCard ? `<span class="kind">${esc(words.formats[p.format].label)}</span>` : ''}</a>
<button type="button" class="try" aria-label="Play ${esc(p.name)}" aria-pressed="false"><svg viewBox="0 0 20 20" aria-hidden="true"><path class="go" d="M6.5 4.2v11.6L15.8 10z"/><path class="halt" d="M5.5 5.5h9v9h-9z"/></svg></button></li>`;
}

const choice = (type, group, value, { label, means }, n, on = false) => `<label><input type="${type}" name="${group}" value="${esc(value)}"${means ? ` data-means="${esc(means)}"` : ''}${on ? ' checked' : ''}><span>${esc(label)} <span class="n">${n}</span></span></label>`;

/**
 * The page's content. `made` lists the links under "How these were made": `[id, href, text]`. The ids are the
 * old link targets of this page and of the packages page that moved here, so a saved link still lands on its subject.
 */
export function galleryHtml(packages, words, made) {
  const w = words.gallery;
  // Only labels some package has, in the order words.json gives them.
  const used = (all, has) => Object.entries(all).filter(([key]) => packages.some((p) => has(p, key)));
  const formats = used(words.formats, (p, f) => p.format === f);
  const capabilities = used(words.capabilities, (p, c) => p.capabilities.includes(c));
  return `<main id="content" class="demo gal">
<header class="top"><h1>${esc(w.title)}</h1><p class="lede">${esc(w.lede)}</p></header>
<form class="filters" id="filters">
<fieldset class="one-of"><legend>${esc(w.format)}</legend><div>${choice('radio', 'format', 'all', { label: w.all }, packages.length, true)}${formats.map(([k, v]) => choice('radio', 'format', k, v, packages.filter((p) => p.format === k).length)).join('')}</div></fieldset>
<fieldset class="any-of"><legend>${esc(w.capabilities)}</legend><div>${capabilities.map(([k, v]) => choice('checkbox', 'can', k, v, packages.filter((p) => p.capabilities.includes(k)).length)).join('')}</div></fieldset>
</form>
<div class="found"><p role="status" id="count">${packages.length} avatars</p><button type="button" class="link" id="clear" data-clear hidden>${esc(w.clear)}</button><p id="means">${esc(w.hint)}</p></div>
<div id="none" class="none" hidden><p>${esc(w.none)}</p><button type="button" data-clear>Show all ${packages.length}</button></div>
<ul class="cards">${packages.map((p) => card(p, words)).join('\n')}</ul>
<section class="made" aria-labelledby="made"><h2 id="made">${esc(w.made)}</h2><ul>${made.map(([id, href, text]) => `<li id="${esc(id)}"><a href="${esc(href)}">${esc(text)}</a></li>`).join('')}</ul></section>
</main>`;
}
