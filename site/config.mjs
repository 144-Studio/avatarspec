// What the site publishes and where. The build reads everything else from the repository itself.

import { pageAddress } from './paths.mjs';

export const SITE = {
  name: 'Avatar Spec',
  origin: 'https://avatarspec.org',
  source: 'https://github.com/144-Studio/avatarspec',
  packagesSource: 'https://github.com/144-Studio/avatarspec-packages', // mounted at packages/ as a submodule
  description: 'An open specification for agent avatars that show what the agent is doing. Any agent, any host, any fidelity, with no code written for the pair.',
};

// Markdown files rendered as pages: repository path → site path, title for the tab and nav. `next` is the page to read
// after this one, as a link at the end.
export const PAGES = [
  { file: 'SPEC.md', path: '/spec/', title: 'Specification', toc: 'full', nav: 'spec', section: 'spec' },
  { file: 'STREAM.md', path: '/stream/', title: 'Stream', toc: 'full', nav: 'spec', section: 'spec' },
  { file: 'SCENE.md', path: '/scene/', title: 'Scene', toc: 'full', nav: 'spec', section: 'spec' },
  { file: 'VOICE.md', path: '/voice/', title: 'Voice', toc: 'full', nav: 'spec', section: 'spec', next: ['/voice/performance/', 'the performance file'] },
  { file: 'PERFORMANCE.md', path: '/voice/performance/', title: 'Performance file', toc: 'full', nav: 'spec', section: 'spec', next: ['/conformance/voice/', 'run the tests'] },
  { file: 'VOICE-ADAPTERS.md', path: '/voice/services/', title: 'Voice services', subtitle: 'The VOICE-ADAPTERS.md notes (draft, informative)', nav: 'spec', section: 'spec', next: [`${SITE.source}/issues`, 'tell us what broke'] },
  { file: 'ADAPTERS.md', path: '/mappings/', title: 'Mappings', subtitle: 'The ADAPTERS.md annex (informative)', toc: 'full', nav: 'spec', section: 'spec' },
  { file: 'registry/REGISTRY.md', path: '/registry/', title: 'Registries', listing: 'registry', nav: 'spec', section: 'spec' },
  { file: 'registry/well-known.md', path: '/registry/well-known/', title: 'Well-known document', nav: 'spec', section: 'spec' },
  { file: 'conformance/README.md', path: '/conformance/', title: 'Conformance', listing: 'conformance', nav: 'spec', section: 'spec' },
  { file: 'conformance/voice/README.md', path: '/conformance/voice/', title: 'Voice conformance', listing: 'conformance/voice', nav: 'spec', section: 'spec' },
  { file: 'packages/PACKAGES.md', path: '/packages/', title: 'Packages', nav: 'gallery' },
  { file: 'component/README.md', path: '/docs/component/', title: 'The <as-avatar> component', nav: 'docs', section: 'docs' },
  { file: 'voice/README.md', path: '/docs/talking/', title: 'The <as-talk> player', nav: 'docs', section: 'docs', next: ['/voice/', 'the voice standard'] },
  { file: 'demo/voice/THIRD-PARTY.md', path: '/voice/sources/', title: 'Talking faces: sources', nav: 'gallery' },
  { file: 'demo/wall/THIRD-PARTY.md', path: '/voice/sources/five-bodies/', title: 'Five bodies: sources', nav: 'gallery' },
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
    links: [['/docs/hosts/', 'Get started'], ['/docs/component/', 'The <as-avatar> component'], ['/docs/talking/', 'Make avatars talk'], ['/spec/#8-the-host-contract', 'The host contract']] },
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
    ['/voice/', 'Voice (draft)'], ['/voice/performance/', 'Performance file (draft)'], ['/voice/services/', 'Voice services (draft)'],
    ['/schema/voice/0.1', 'Voice schemas (draft)'], ['/conformance/voice/', 'Voice tests (draft)'],
  ] },
  docs: { label: 'Docs', items: [
    ['/docs/', 'Overview'], ['/docs/hosts/', 'Hosts: render avatars'], ['/docs/authors/', 'Authors: make a package'],
    ['/docs/producers/', 'Producers: emit state'], ['/docs/component/', 'The <as-avatar> component'], ['/docs/talking/', 'The <as-talk> player'],
    ['/docs/npm/', 'npm packages'],
  ] },
  project: { label: 'Project', items: [
    ['/governance/', 'Governance'], ['/governance/charter/', 'Charter'], ['/governance/versioning/', 'Versioning'],
    ['/governance/trademarks/', 'Trademarks'], ['/governance/maintainers/', 'Maintainers'], ['/security/', 'Security'],
    ['/changelog/', 'Changelog'], ['/contributing/', 'Contributing'], ['/brand/', 'Brand'], ['/license/', 'Licence'],
  ] },
};

// The page that talks to the live service (live/). While it is off, its folder is held back whole and nothing on the site
// may reach the service. While it is on, `path` is the one address that may, and only `connect`. site/policy.mjs checks both.
export const LIVE_PAGE = { on: false, from: 'demo/live', path: '/gallery/live/', connect: ['https://live.avatarspec.org', 'wss://live.avatarspec.org'] };

// Repository folders served at another site path. Demos resolve their data relative to the page, so each
// demo's index.html is set in the site's shell in place, in its own folder. A mount whose folder does not
// exist yet (a demo branch not merged) is skipped. `tabs` is the section's sub-navigation, in order;
// a tab whose folder is missing is left out.
export const MOUNTS = [
  { from: 'demo', to: 'gallery', nav: 'gallery', label: 'Gallery', tabs: [
    ['', 'Faces'], ['voice', 'Talking'], ['live', 'Live'], ['sprite', 'Sprite · L2'], ['scene', 'Shared space'], ['3d', '3D · L3'], ['worlds/corner', 'Street corner'], ['worlds', 'Courtyard'],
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
// The home page loads the voice player's parts, and voice/dist/as-talk.js is the one file for other people's pages.
export const COPY_FILES = ['component/as-avatar.js', 'voice/dist/as-talk.js',
  ...['as-talk', 'face', 'features', 'listener', 'listener-model', 'live', 'mouth', 'performance', 'sound', 'turn'].map((n) => `voice/${n}.js`)];

// Copied files with no ending in their name, which a host would offer as a download: sent as plain text instead.
export const TEXT_FILES = ['adapters/LICENSE', 'registry/LICENSE', 'resolver/LICENSE', 'schema/LICENSE'];

// Never published, even inside a copied folder. An entry ending in `/` holds that whole folder.
// The build fails if anything held reaches the output or an entry matches nothing (site/check.mjs).
export const HOLD = [
  'demo/README.md',
  'demo/screenshot.png',
  'demo/index.html', // the site builds its own /gallery/ page from it
  'examples/stream-adapters/live-test/', // a harness for a local run against a real gateway; never served
  ...(LIVE_PAGE.on ? [] : [`${LIVE_PAGE.from}/`]), // needs the live service and a security read before it may be served
  'demo/voice/README.md',
  'demo/wall/index.html', // the site sets it on the home page
  'demo/wall/page.css', // that file's own page
  'demo/wall/script.json', // what the recording is made from
];

// A folder's address on the site: /schema/0.1 has no slash, every other folder has one (see pageAddress).
export const folderUrl = (dir) => pageAddress(`/${dir}/`);

// Folders that get a generated file listing at their own path (when no page sits there).
export const LISTINGS = ['schema/0.1', 'schema/voice/0.1', 'resolver', 'examples', 'examples/module-demo', 'packages/moods-states', 'packages/lorelei-states', 'packages/open-peeps-states', 'packages/bears-states', 'packages/clay-states', 'packages/critters-states', 'packages/cutouts-states', 'packages/dogs-states', 'packages/initial-face-states', 'packages/jonna-states', 'packages/jonna-kids-states', 'packages/line-face-states', 'packages/lorelei-neutral-states', 'packages/notionists-states', 'packages/notionists-neutral-states', 'packages/pixel-art-states', 'packages/pixel-art-neutral-states', 'packages/pixelbot-states', 'packages/shape-face-states', 'packages/sprouts-states', 'packages/thumbs-states', 'packages/voxel-art-states', 'packages/voxel-bot-states', 'packages/cats-states', 'packages/marbles-states', 'packages/minimal-l0', 'packages/toon-adventurer', 'packages/blockbuddies', 'packages/blockbuddies/heavy-kakapo', 'packages/blockbuddies/gritty-sphinx', 'packages/blockbuddies/trench-trawler', 'packages/polybot-l3'];

// A line above a listing.
export const LISTING_NOTES = { 'schema/voice/0.1': 'Draft: these change with the voice companion until it is released.' };

// Raw markdown served for llms.txt, at /<FILE>.md.
export const RAW_MD = ['SPEC.md', 'STREAM.md', 'SCENE.md', 'VOICE.md', 'PERFORMANCE.md', 'VOICE-ADAPTERS.md', 'ADAPTERS.md', 'CHARTER.md', 'GOVERNANCE.md', 'VERSIONING.md', 'TRADEMARKS.md'];

// The header's menu, the same on every page. A page that is not built is left out.
export const NAV = [
  { key: 'spec', href: '/spec/', label: 'Spec' },
  { key: 'gallery', href: '/gallery/', label: 'Gallery' },
  { key: 'worlds', href: '/worlds/', label: 'Worlds' },
  { key: 'streams', href: '/streams/', label: 'Streams' },
  { key: 'docs', href: '/docs/', label: 'Docs' },
];

// Footer columns. Paths that are not built are left out.
export const FOOTER = [
  ['spec', [['/spec/', 'spec'], ['/stream/', 'stream'], ['/scene/', 'scene'], ['/voice/', 'voice'], ['/mappings/', 'mappings'], ['/schema/0.1', 'schemas'], ['/registry/', 'registries'], ['/conformance/', 'conformance']]],
  ['examples', [['/gallery/', 'gallery'], ['/gallery/voice/', 'talking'], ['/gallery/sprite/', 'sprite'], ['/gallery/scene/', 'shared space'], ['/gallery/3d/', '3d'], ['/gallery/worlds/corner/', 'street corner'], ['/gallery/worlds/', 'courtyard'], ['/streams/', 'streams'], ['/packages/', 'packages']]],
  ['developers', [['/docs/', 'docs'], ['/docs/hosts/', 'get started'], ['/docs/component/', 'component'], ['/docs/talking/', 'talking'], ['/docs/npm/', 'npm'], ['/llms.txt', 'llms.txt']]],
  ['project', [['/governance/', 'governance'], ['/governance/versioning/', 'versioning'], ['/governance/trademarks/', 'trademarks'], ['/security/', 'security'], ['/changelog/', 'changelog'], ['/contributing/', 'contributing'], ['/brand/', 'brand'], ['/license/', 'licence']]],
];

// The pages site/next/ builds, by their exact addresses. site/join.mjs gives each its own policy header, and fails if
// site/next/ builds any other page. With NEXT_LIVE set to false, the site publishes its own version of them instead.
export const NEXT_LIVE = true;
export const NEXT_PAGES = [
  '/spec/', '/stream/', '/scene/', '/mappings/', '/schema/0.1', '/registry/', '/registry/well-known/', '/conformance/',
  '/voice/', '/voice/performance/', '/voice/services/', '/voice/sources/', '/voice/sources/five-bodies/', '/schema/voice/0.1', '/conformance/voice/',
  '/packages/',
  '/docs/', '/docs/hosts/', '/docs/authors/', '/docs/producers/', '/docs/component/', '/docs/talking/',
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
// settings, the files only a page here loads (the parts of the voice player too), and package art, which each listed avatar.json names itself.
export const ADDRESS_FILES = (p) => !/^\/(assets|gallery|streams)\/|^\/(vercel\.json|_headers|404\.html|voice\/[^/]+\.js)$/.test(p)
  && (!p.startsWith('/packages/') || p.endsWith('/avatar.json'));

// Link targets that will go away, so are never listed: the changelog's "Unreleased" heading, which a release renames.
export const PASSING_IDS = (page, id) => page === '/changelog/' && id === 'unreleased';

// Accessibility problems the site is known to have, by axe-core rule and page ('*' is every page). None today. `npm run check:a11y`
// reports anything else, and any entry here that no longer happens. Do not add to the list.
export const A11Y_KNOWN = {};
