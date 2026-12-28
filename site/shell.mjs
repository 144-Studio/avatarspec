// The header and footer every page on the site shares, whichever builder makes it, and the pages they may link to.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DOC_CONTENT, FOOTER, LISTINGS, MOUNTS, NAV, PAGES, SITE, folderUrl } from './config.mjs';
import { createLinks } from './links.mjs';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The mark: an avatar tile with eyes and a cut-out state dot (site/brand/mark.svg). Drawn inline so it
// takes the ink colour; presentation attributes only, so the strict style-src holds.
export const markSvg = (id, eyes = true) => `<svg class="mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><defs><mask id="${id}"><rect width="32" height="32" fill="#fff"/><circle cx="25" cy="25" r="8.5" fill="#000"/>${eyes ? '<rect x="8" y="8.5" width="3.2" height="7" rx="1.6" fill="#000"/><rect x="15.5" y="8.5" width="3.2" height="7" rx="1.6" fill="#000"/>' : ''}</mask></defs><rect class="mark-tile" x="1" y="1" width="25" height="25" rx="5.5" mask="url(#${id})"/><circle class="mark-dot" cx="25" cy="25" r="5.5"/></svg>`;

const ICON_THEME = '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 3.5a6.5 6.5 0 0 1 0 13z" fill="currentColor"/></svg>';

/**
 * The shell for a checkout at `root`.
 * - `VERSION`: the specification's version, as shown to readers
 * - `has(path)`: whether the site has a page there
 * - `header(nav, home)`: the header, with the section `nav` marked as current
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
  const planned = new Set(['/', '/docs/', '/docs/hosts/', '/brand/', '/license/', ...PAGES.map((p) => p.path)]);
  const has = (href) => planned.has(href) || /\.(txt|json|md)$/.test(href);
  for (const dir of LISTINGS) if (existsSync(join(root, dir))) planned.add(folderUrl(dir));
  for (const mount of MOUNTS) for (const [dir] of mount.tabs) {
    const d = dir ? `${mount.from}/${dir}` : mount.from;
    if (hasDemo(d) || (!dir && existsSync(join(root, d, 'README.md')))) planned.add(`/${mount.to}/${dir ? `${dir}/` : ''}`);
  }
  for (const [name, path, , needs] of DOC_CONTENT) if (existsSync(join(root, 'site/content', name)) && (!needs || has(needs))) planned.add(path);

  const header = (nav, home = false) => {
    const navLinks = NAV.filter((n) => has(n.href)).map((n) => `<li><a href="${n.href}"${n.key === nav ? ' aria-current="page"' : ''}>${n.label}</a></li>`).join('');
    return `<header class="site-head">
  <div class="site-head-in">
    <a class="brand" href="/"${home ? ' aria-current="page"' : ''} aria-label="avatarspec, home">${markSvg('mark-head')}<span aria-hidden="true">avatarspec</span></a>
    <span class="version">${esc(VERSION)}</span>
    <nav class="site-nav" aria-label="Site"><ul>${navLinks}</ul></nav>
    <div class="head-tools">
      <a class="tool" href="${SITE.source}" rel="noreferrer">github<span class="visually-hidden"> (source repository)</span></a>
      <button class="tool theme" type="button" hidden aria-label="Theme: system">${ICON_THEME}<span class="theme-label">system</span></button>
    </div>
  </div>
</header>`;
  };

  const foot = FOOTER.map(([label, links]) => {
    const li = links.filter(([href]) => has(href)).map(([href, text]) => `<li><a href="${href}">${esc(text)}</a></li>`).join('');
    return li ? `<div class="foot-col"><h2>${esc(label)}</h2><ul>${li}</ul></div>` : '';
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
