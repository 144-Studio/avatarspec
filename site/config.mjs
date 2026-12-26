// What the site publishes and where. The build reads everything else from the repository itself.

import { pageAddress } from './paths.mjs';

export const SITE = {
  name: 'Avatar Spec',
  origin: 'https://avatarspec.org',
  source: 'https://github.com/144-Studio/avatarspec',
  packagesSource: 'https://github.com/144-Studio/avatarspec-packages', // mounted at packages/ as a submodule
  description: 'An open specification for agent avatars that show what the agent is doing. Any agent, any host, any fidelity, with no code written for the pair.',
};

// Markdown files rendered as pages: repository path → site path, title for the tab and nav.
export const PAGES = [
  { file: 'SPEC.md', path: '/spec/', title: 'Specification', toc: 'full', nav: 'spec', section: 'spec' },
  { file: 'STREAM.md', path: '/stream/', title: 'Stream', toc: 'full', nav: 'spec', section: 'spec' },
  { file: 'SCENE.md', path: '/scene/', title: 'Scene', toc: 'full', nav: 'spec', section: 'spec' },
  { file: 'ADAPTERS.md', path: '/mappings/', title: 'Mappings', subtitle: 'The ADAPTERS.md annex (informative)', toc: 'full', nav: 'spec', section: 'spec' },
  { file: 'registry/REGISTRY.md', path: '/registry/', title: 'Registries', listing: 'registry', nav: 'spec', section: 'spec' },
  { file: 'registry/well-known.md', path: '/registry/well-known/', title: 'Well-known document', nav: 'spec', section: 'spec' },
  { file: 'conformance/README.md', path: '/conformance/', title: 'Conformance', listing: 'conformance', nav: 'spec', section: 'spec' },
  { file: 'packages/PACKAGES.md', path: '/packages/', title: 'Packages', nav: 'packages' },
  { file: 'component/README.md', path: '/docs/component/', title: 'The <as-avatar> component', nav: 'docs', section: 'docs' },
  { file: 'GOVERNANCE.md', path: '/governance/', title: 'Governance', section: 'project' },
  { file: 'CHARTER.md', path: '/governance/charter/', title: 'Charter', section: 'project' },
  { file: 'VERSIONING.md', path: '/governance/versioning/', title: 'Versioning', section: 'project' },
  { file: 'TRADEMARKS.md', path: '/governance/trademarks/', title: 'Trademarks', section: 'project' },
  { file: 'MAINTAINERS.md', path: '/governance/maintainers/', title: 'Maintainers', section: 'project' },
  { file: 'SECURITY.md', path: '/security/', title: 'Security', section: 'project' },
  { file: 'CHANGELOG.md', path: '/changelog/', title: 'Changelog', section: 'project' },
  { file: 'CONTRIBUTING.md', path: '/contributing/', title: 'Contributing', section: 'project' },
];

// Docs pages written as markdown in site/content/: each is built only when its file exists, and the sidebar,
// footer and /docs/ cards pick it up on their own. The first # heading is the page title.
export const DOC_CONTENT = [
  ['authors.md', '/docs/authors/', 'Authors: make a package'],
  ['producers.md', '/docs/producers/', 'Producers: emit state', '/streams/'], // walks through the demos there: no page without them
  ['npm.md', '/docs/npm/', 'npm packages'],
];

// The cards on /docs/: the three ways in. A link to a page that is not built is left out.
export const DOCS_HUB = [
  { kicker: 'hosts', title: 'Render avatars', text: 'Load the component, point it at a package, set a state.',
    links: [['/docs/hosts/', 'Get started'], ['/docs/component/', 'The <as-avatar> component'], ['/spec/#8-the-host-contract', 'The host contract']] },
  { kicker: 'authors', title: 'Make an avatar', text: 'A package is a folder: an avatar.json manifest and its art.',
    links: [['/docs/authors/', 'Make a package'], ['/packages/', 'The sample packages'], ['/examples/', 'Example manifests'], ['/spec/#7-the-avatar-package', 'The package format']] },
  { kicker: 'producers', title: 'Emit state', text: 'An agent publishes six-field frames; any front end follows them.',
    links: [['/docs/producers/', 'Emit state'], ['/streams/', 'SDK streams'], ['/stream/', 'The stream spec']] },
];

// Section sidebars, in order. A path that is not built is left out, so a sidebar never links nowhere.
export const SECTIONS = {
  spec: { label: 'Specification', items: [
    ['/spec/', 'Spec'], ['/stream/', 'Stream'], ['/scene/', 'Scene'], ['/mappings/', 'Mappings'],
    ['/schema/0.1', 'Schemas'], ['/registry/', 'Registries'], ['/conformance/', 'Conformance'],
  ] },
  docs: { label: 'Docs', items: [
    ['/docs/', 'Overview'], ['/docs/hosts/', 'Hosts: render avatars'], ['/docs/authors/', 'Authors: make a package'],
    ['/docs/producers/', 'Producers: emit state'], ['/docs/component/', 'The <as-avatar> component'], ['/docs/npm/', 'npm packages'],
  ] },
  project: { label: 'Project', items: [
    ['/governance/', 'Governance'], ['/governance/charter/', 'Charter'], ['/governance/versioning/', 'Versioning'],
    ['/governance/trademarks/', 'Trademarks'], ['/governance/maintainers/', 'Maintainers'], ['/security/', 'Security'],
    ['/changelog/', 'Changelog'], ['/contributing/', 'Contributing'], ['/brand/', 'Brand'], ['/license/', 'Licence'],
  ] },
};

// Repository folders served at another site path. Demos resolve their data relative to the page, so each
// demo's index.html is set in the site's shell in place, in its own folder. A mount whose folder does not
// exist yet (a demo branch not merged) is skipped. `tabs` is the section's sub-navigation, in order;
// a tab whose folder is missing is left out.
export const MOUNTS = [
  { from: 'demo', to: 'gallery', nav: 'gallery', label: 'Gallery', tabs: [
    ['', 'Faces'], ['sprite', 'Sprite · L2'], ['scene', 'Shared space'], ['3d', '3D · L3'],
  ] },
  { from: 'examples/stream-adapters', to: 'streams', nav: 'streams', label: 'Streams', tabs: [
    ['', 'Overview'], ['claude-agent-sdk', 'Claude Agent SDK'], ['claude-code-hooks', 'Claude Code hooks'], ['openai-agents', 'OpenAI Agents SDK'],
    ['openai-responses', 'OpenAI Responses'], ['vercel-ai-chat', 'Vercel AI SDK'], ['openai-compatible-gateway', 'OpenAI-compatible'], ['anthropic-messages', 'Anthropic Messages'],
  ] },
];

// Old addresses → new ones, so links written against earlier drafts keep working.
export const REDIRECTS = [
  ['/adapters/', '/mappings/'],
  ['/getting-started/', '/docs/hosts/'],
  ['/demo/', '/gallery/'],
  ['/component/', '/docs/component/'],
];


// Folders copied as they are, at the same path, so `$schema` references and package `urls` resolve.
export const COPY = ['schema', 'packages', 'registry', 'examples', 'resolver', 'conformance', 'LICENSES', 'demo', 'adapters'];

// Single files copied as they are.
export const COPY_FILES = ['component/as-avatar.js'];

// Copied files with no ending in their name, which a host would offer as a download: sent as plain text instead.
export const TEXT_FILES = ['adapters/LICENSE', 'registry/LICENSE', 'resolver/LICENSE', 'schema/LICENSE'];

// Never published, even inside a copied folder. An entry ending in `/` holds that whole folder.
// The build fails if anything held reaches the output or an entry matches nothing (site/check.mjs).
export const HOLD = [
  'demo/README.md',
  'demo/screenshot.png',
  'demo/index.html', // the site builds its own /demo/ page from it
  'examples/stream-adapters/live-test/', // a harness for a local run against a real gateway; never served
  // The voice companion is a draft and not published yet. To publish it: remove these four, serve voice/dist/ too,
  // and add VOICE.md, PERFORMANCE.md and VOICE-ADAPTERS.md to PAGES and RAW_MD.
  'demo/voice/',
  'demo/wall/',
  'schema/voice/',
  'conformance/voice/',
];

// A folder's address on the site: /schema/0.1 has no slash, every other folder has one (see pageAddress).
export const folderUrl = (dir) => pageAddress(`/${dir}/`);

// Folders that get a generated file listing at their own path (when no page sits there).
export const LISTINGS = ['schema/0.1', 'resolver', 'examples', 'examples/module-demo', 'packages/moods-states', 'packages/lorelei-states', 'packages/open-peeps-states', 'packages/bears-states', 'packages/clay-states', 'packages/critters-states', 'packages/cutouts-states', 'packages/dogs-states', 'packages/initial-face-states', 'packages/jonna-states', 'packages/jonna-kids-states', 'packages/line-face-states', 'packages/lorelei-neutral-states', 'packages/notionists-states', 'packages/notionists-neutral-states', 'packages/pixel-art-states', 'packages/pixel-art-neutral-states', 'packages/pixelbot-states', 'packages/shape-face-states', 'packages/sprouts-states', 'packages/thumbs-states', 'packages/voxel-art-states', 'packages/voxel-bot-states', 'packages/cats-states', 'packages/marbles-states', 'packages/minimal-l0', 'packages/toon-adventurer', 'packages/blockbuddies', 'packages/blockbuddies/heavy-kakapo', 'packages/blockbuddies/gritty-sphinx', 'packages/blockbuddies/trench-trawler', 'packages/polybot-l3'];

// Raw markdown served for llms.txt, at /<FILE>.md.
export const RAW_MD = ['SPEC.md', 'STREAM.md', 'SCENE.md', 'ADAPTERS.md', 'CHARTER.md', 'GOVERNANCE.md', 'VERSIONING.md', 'TRADEMARKS.md'];

export const NAV = [
  { key: 'spec', href: '/spec/', label: 'spec' },
  { key: 'gallery', href: '/gallery/', label: 'gallery' },
  { key: 'streams', href: '/streams/', label: 'streams' },
  { key: 'packages', href: '/packages/', label: 'packages' },
  { key: 'docs', href: '/docs/', label: 'docs' },
];

// Footer columns. Paths that are not built are left out.
export const FOOTER = [
  ['spec', [['/spec/', 'spec'], ['/stream/', 'stream'], ['/scene/', 'scene'], ['/mappings/', 'mappings'], ['/schema/0.1', 'schemas'], ['/registry/', 'registries'], ['/conformance/', 'conformance']]],
  ['examples', [['/gallery/', 'gallery'], ['/gallery/sprite/', 'sprite'], ['/gallery/scene/', 'shared space'], ['/gallery/3d/', '3d'], ['/streams/', 'streams'], ['/packages/', 'packages']]],
  ['developers', [['/docs/', 'docs'], ['/docs/hosts/', 'get started'], ['/docs/component/', 'component'], ['/docs/npm/', 'npm'], ['/llms.txt', 'llms.txt']]],
  ['project', [['/governance/', 'governance'], ['/governance/versioning/', 'versioning'], ['/governance/trademarks/', 'trademarks'], ['/security/', 'security'], ['/changelog/', 'changelog'], ['/contributing/', 'contributing'], ['/brand/', 'brand'], ['/license/', 'licence']]],
];

// The pages site/next/ builds, by their exact addresses. site/join.mjs gives each its own policy header, and fails if
// site/next/ builds any other page. With NEXT_LIVE set to false, the site publishes its own version of them instead.
export const NEXT_LIVE = true;
export const NEXT_PAGES = [
  '/spec/', '/stream/', '/scene/', '/mappings/', '/schema/0.1', '/registry/', '/registry/well-known/', '/conformance/',
  '/packages/',
  '/docs/', '/docs/hosts/', '/docs/authors/', '/docs/producers/', '/docs/component/',
  '/governance/', '/governance/charter/', '/governance/versioning/', '/governance/trademarks/', '/governance/maintainers/',
  '/security/', '/changelog/', '/contributing/', '/brand/', '/license/',
];

export const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'";
export const HEADERS = {
  'Content-Security-Policy': `${CSP}; frame-ancestors 'none'`,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

// The files whose addresses are kept for good (site/addresses.json), besides every page. Left out: the host's own
// settings, the files only a page here loads, and package art, which each listed avatar.json names itself.
export const ADDRESS_FILES = (p) => !/^\/(assets|gallery|streams)\/|^\/(vercel\.json|_headers|404\.html)$/.test(p)
  && (!p.startsWith('/packages/') || p.endsWith('/avatar.json'));

// Accessibility problems the site is known to have, by axe-core rule and page ('*' is every page). None today. `npm run check:a11y`
// reports anything else, and any entry here that no longer happens. Do not add to the list.
export const A11Y_KNOWN = {};
