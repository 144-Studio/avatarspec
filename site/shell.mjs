// The header and footer every page on the site shares, whichever builder makes it, and the pages they may link to.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { planPackages } from './packages.mjs';
import { DOC_CONTENT, FOOTER, LISTINGS, MOUNTS, NAV, PAGES, SITE, folderUrl } from './config.mjs';
import { createLinks } from './links.mjs';
import { esc } from './paths.mjs';

// The mark: an avatar tile with eyes and a cut-out state dot (site/brand/mark.svg). Drawn inline so it
// takes the ink colour; presentation attributes only, so the strict style-src holds.
export const markSvg = (id, eyes = true) => `<svg class="mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><defs><mask id="${id}"><rect width="32" height="32" fill="#fff"/><circle cx="25" cy="25" r="8.5" fill="#000"/>${eyes ? '<rect x="8" y="8.5" width="3.2" height="7" rx="1.6" fill="#000"/><rect x="15.5" y="8.5" width="3.2" height="7" rx="1.6" fill="#000"/>' : ''}</mask></defs><rect class="mark-tile" x="1" y="1" width="25" height="25" rx="5.5" mask="url(#${id})"/><circle class="mark-dot" cx="25" cy="25" r="5.5"/></svg>`;

const ICON_GITHUB = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"/></svg>';
const SWITCH = '<span class="switch"><svg class="sun" viewBox="0 0 14 14" aria-hidden="true" focusable="false"><circle cx="7" cy="7" r="2.6" fill="currentColor"/><path d="M7 .9v1.5M7 11.6v1.5M.9 7h1.5M11.6 7h1.5M2.7 2.7l1 1M10.3 10.3l1 1M2.7 11.3l1-1M10.3 3.7l1-1" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" fill="none"/></svg><svg class="moon" viewBox="0 0 14 14" aria-hidden="true" focusable="false"><path fill="currentColor" d="M11.9 8.7A5.3 5.3 0 0 1 5.3 2.1a5.3 5.3 0 1 0 6.6 6.6Z"/></svg></span>';

/**
 * The shell for a checkout at `root`.
 * - `VERSION`: the specification's version, as shown to readers
 * - `has(path)`: whether the site has a page there
 * - `header(nav, path)`: the header, with the section `nav` marked as current, for the page at `path`
 * - `footer`: the footer
 */
export function createShell(root) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  // "0.1.0-draft.3" → "0.1 · draft 3"
  const m = /^(\d+)\.(\d+)\.\d+(?:-draft\.(\d+))?/.exec(pkg.version);
  const VERSION = m ? `${m[1]}.${m[2]}${m[3] ? ` · draft ${m[3]}` : ''}` : pkg.version;

  // Every page the site will have, known up front so the nav, sidebars and footer never link to a page
  // that is not built (a demo branch that has not merged yet, a docs page nobody has written).
  const { hasDemo } = createLinks(root);
  const packagePages = planPackages(root, () => false).files.filter((f) => f.endsWith('/avatar.json')).map((f) => `/${f.slice(0, -'avatar.json'.length)}`);
  const planned = new Set(['/', '/gallery/', ...packagePages, '/docs/', '/docs/hosts/', '/brand/', '/license/', '/worlds/', ...PAGES.map((p) => p.path)]);
  const has = (href) => planned.has(href) || /\.(txt|json|md)$/.test(href);
  for (const dir of LISTINGS) if (existsSync(join(root, dir))) planned.add(folderUrl(dir));
  for (const mount of MOUNTS) for (const [dir] of mount.tabs) {
    const d = dir ? `${mount.from}/${dir}` : mount.from;
    if (hasDemo(d) || (!dir && existsSync(join(root, d, 'README.md')))) planned.add(`/${mount.to}/${dir ? `${dir}/` : ''}`);
  }
  for (const [name, path, , needs] of DOC_CONTENT) if (existsSync(join(root, 'site/content', name)) && (!needs || has(needs))) planned.add(path);

  const header = (nav, path = '') => {
    const navLinks = NAV.filter((n) => has(n.href)).map((n) => `<li><a href="${n.href}"${n.key === nav ? ` aria-current="${n.href === path ? 'page' : 'true'}"` : ''}>${n.label}</a></li>`).join('');
    return `<header class="site-head">
  <div class="site-head-in">
    <a class="brand" href="/"${path === '/' ? ' aria-current="page"' : ''} aria-label="avatarspec, home">${markSvg('mark-head')}<span aria-hidden="true">avatarspec</span></a>
    <span class="version">${esc(VERSION)}</span>
    <nav class="site-nav" aria-label="Site"><ul>${navLinks}</ul></nav>
    <div class="head-tools">
      <a class="tool gh" href="${SITE.source}" rel="noreferrer" aria-label="GitHub, source code" data-tip="GitHub">${ICON_GITHUB}</a>
      <button class="tool theme" type="button" role="switch" aria-checked="false" aria-label="Dark mode" data-tip="Dark mode" hidden>${SWITCH}</button>
    </div>
  </div>
</header>`;
  };

  const foot = FOOTER.map(([label, links]) => {
    const li = links.filter(([href]) => has(href)).map(([href, text]) => `<li><a href="${href}">${esc(text)}</a></li>`).join('');
    return li ? `<details class="foot-col" open><summary><h2>${esc(label)}</h2></summary><ul>${li}</ul></details>` : ''; // assets/folds.js closes them on a phone
  }).join('');
  const footer = `<footer class="site-foot">
  <div class="site-foot-in">
    <div class="foot-cols">${foot}</div>
    <div class="foot-base">
      <a class="brand brand-sm" href="/" aria-label="avatarspec, home">${markSvg('mark-foot')}<span aria-hidden="true">avatarspec</span></a>
      <p>${esc(VERSION)}. Text, schemas and code: <a href="/license/">Apache-2.0</a>. Sample art and fixtures: <a href="/LICENSES/CC0-1.0.txt">CC0 1.0</a>, except the street corner's people: <a href="/gallery/worlds/people/LICENSE.md">MIT</a>. The name and mark are not licensed: see <a href="/governance/trademarks/">Trademarks</a>.</p>
    </div>
  </div>
</footer>`;

  return { VERSION, has, header, footer };
}
