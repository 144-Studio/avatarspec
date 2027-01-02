// What the site publishes and where. The build reads everything else from the repository itself.

import { pageAddress } from './paths.mjs';

export const SITE = {
  name: 'Avatar Spec',
  origin: 'https://avatarspec.org',
  source: 'https://github.com/144-Studio/avatarspec',
  packagesSource: 'https://github.com/144-Studio/avatarspec-packages', // mounted at packages/ as a submodule
  description: 'An open standard for agent avatars. Give any agent a face, and see what it’s doing at a glance.',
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
  { file: 'packages/PACKAGES.md', path: '/docs/packages/', title: 'How the packages were made', nav: 'docs', section: 'docs' },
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
  ['authors.md', '/docs/authors/', 'Make an avatar'],
  ['producers.md', '/docs/producers/', 'Connect your agent', '/streams/'], // walks through the demos there: no page without them
  ['npm.md', '/docs/npm/', 'npm packages'],
];

// The guides, by file. Each is a page, and also plain Markdown for agents, at `md`.
export const GUIDES = [['getting-started.md', '/docs/hosts/'], ...DOC_CONTENT]
  .map(([name, path]) => ({ file: `site/content/${name}`, path, md: `${path.slice(0, -1)}.md` }));

// The cards on /docs/: the three ways in. A link to a page that is not built is left out.
export const DOCS_HUB = [
  { kicker: 'for apps', title: 'Show an avatar', text: 'Copy a few files, add one HTML tag, pick an avatar.',
    links: [['/docs/hosts/', 'Get started'], ['/docs/component/', 'The <as-avatar> component'], ['/docs/talking/', 'Make avatars talk'], ['/spec/#8-the-host-contract', 'Rules for apps']] },
  { kicker: 'for artists', title: 'Make an avatar', text: 'A folder with your art and one file that describes it.',
    links: [['/docs/authors/', 'Make a package'], ['/gallery/', 'Sample avatars'], ['/examples/', 'Example avatar.json files'], ['/spec/#7-the-avatar-package', 'The package format']] },
  { kicker: 'for agents', title: 'Connect your agent', text: 'Your agent sends small updates, and its avatar follows.',
    links: [['/docs/producers/', 'Connect your agent'], ['/streams/', 'Demos for popular AI SDKs'], ['/stream/', 'The stream spec']] },
];

// Section sidebars, in order. A path that is not built is left out, so a sidebar never links nowhere.
// In the docs pages' menu, the pages in a section's `group` share one closed entry.
export const SECTIONS = {
  spec: { label: 'Specification', group: { label: 'Voice (draft)', paths: ['/voice/', '/voice/performance/', '/voice/services/', '/schema/voice/0.1', '/conformance/voice/'] }, items: [
    ['/spec/', 'Spec'], ['/stream/', 'Stream'], ['/scene/', 'Scene'], ['/mappings/', 'Mappings'],
    ['/schema/0.1', 'Schemas'], ['/registry/', 'Registries'], ['/conformance/', 'Conformance'],
    ['/voice/', 'Voice (draft)'], ['/voice/performance/', 'Performance file (draft)'], ['/voice/services/', 'Voice services (draft)'],
    ['/schema/voice/0.1', 'Voice schemas (draft)'], ['/conformance/voice/', 'Voice tests (draft)'],
  ] },
  docs: { label: 'Docs', items: [
    ['/docs/', 'Overview'], ['/docs/hosts/', 'Get started'], ['/docs/authors/', 'Make an avatar'],
    ['/docs/producers/', 'Connect your agent'], ['/docs/component/', 'The <as-avatar> component'], ['/docs/talking/', 'The <as-talk> player'],
    ['/docs/packages/', 'How the packages were made'], ['/docs/npm/', 'npm packages'],
  ] },
  project: { label: 'Project', items: [
    ['/governance/', 'Governance'], ['/governance/charter/', 'Charter'], ['/governance/versioning/', 'Versioning'],
    ['/governance/trademarks/', 'Trademarks'], ['/governance/maintainers/', 'Maintainers'], ['/security/', 'Security'],
    ['/changelog/', 'Changelog'], ['/contributing/', 'Contributing'], ['/brand/', 'Brand'], ['/license/', 'License'],
  ] },
};

// The page that talks to the live service (live/). While it is off, its folder is held back whole and nothing on the site
// may reach the service. While it is on, `path` is the one address that may, and only `connect`. site/policy.mjs checks both.
export const LIVE_PAGE = { on: false, from: 'demo/live', path: '/gallery/live/', connect: ['https://live.avatarspec.org', 'wss://live.avatarspec.org'] };

// Headings whose words changed, by file: the address the new words would get, and the published one the heading keeps.
export const KEPT_IDS = {
  'site/content/getting-started.md': { 'if-your-site-has-a-strict-security-policy': 'under-a-strict-policy' },
  'site/content/authors.md': { licenses: 'licences' },
  'site/brand/BRAND.md': { color: 'colour' },
  'component/README.md': { license: 'licence' },
  'site/content/streams.md': { 'what-you-have-to-add-yourself': 'what-the-streams-cannot-say', license: 'licence' },
};

// Long items in a docs page's lists that start closed, by file: how the item starts, and the line that stands for it.
export const FOLDED_ITEMS = {
  'conformance/README.md': [
    ['every manifest under', 'Every manifest: required fields, safe paths, and files that match their checksums.'],
    ['a sweep of every file', 'Every file in a package: nothing missing, nothing extra, nothing over its size limit.'],
  ],
};

// Docs pages whose tables stack on a phone. The others are easier to read as tables.
export const STACKED_TABLES = ['/docs/component/', '/conformance/', '/streams/'];

// Repository folders served at another site path. Demos resolve their data relative to the page, so each
// demo's index.html is set in the site's shell in place, in its own folder. A mount whose folder does not
// exist yet (a demo branch not merged) is skipped. `tabs` is the section's sub-navigation, in order;
// a tab whose folder is missing is left out. `folded` names the sections of the overview that start closed.
export const MOUNTS = [
  { from: 'demo', to: 'gallery', nav: 'gallery', label: 'Gallery', tabs: [
    ['', 'Faces'], ['voice', 'Talking'], ['live', 'Live'], ['scene', 'Shared space'], ['worlds/corner', 'Street corner'], ['worlds', 'Courtyard'],
    ['platformer', 'Side-scroller'],
  ] },
  { from: 'examples/stream-adapters', to: 'streams', nav: 'streams', label: 'Streams', folded: ['what-has-been-tested', 'layout', 'tests'], tabs: [
    ['', 'Overview'], ['claude-agent-sdk', 'Claude Agent SDK'], ['claude-code-hooks', 'Claude Code hooks'], ['openai-agents', 'OpenAI Agents SDK'],
    ['openai-responses', 'OpenAI Responses'], ['vercel-ai-chat', 'Vercel AI SDK'], ['openai-compatible-gateway', 'OpenAI-compatible'], ['anthropic-messages', 'Anthropic Messages'],
  ] },
];

// The cards on /worlds/, each one a demo folder: the picture of it, its name and a line about it.
export const WORLDS = [
  { dir: 'worlds/corner', picture: 'worlds/people/still.webp', size: [1600, 900], name: 'Street corner', text: 'One scene, two looks: realistic people or blocks.' },
  { dir: 'worlds', picture: 'worlds/still.webp', size: [1600, 900], name: 'Courtyard', text: 'A blocky world where you pick who joins next.' },
  { dir: 'scene', picture: 'scene/still.webp', dark: 'scene/still-dark.webp', size: [1280, 800], name: 'Shared space', text: 'Six avatars meet in one room.' },
  { dir: 'platformer', picture: 'platformer/still.webp', size: [1536, 864], name: 'Side-scroller', text: 'A small game: run, jump and find five letters.' },
];

// Old addresses → new ones, so links written against earlier drafts keep working. Permanent, unless the third value is
// `false`: browsers keep a permanent one for good, so a new move starts as a temporary one.
export const REDIRECTS = [
  ['/adapters/', '/mappings/'],
  ['/getting-started/', '/docs/hosts/'],
  ['/demo/', '/gallery/'],
  ['/component/', '/docs/component/'],
  ['/packages/', '/gallery/', false],
  ['/packages/blockbuddies/', '/gallery/', false],
  ['/gallery/sprite/', '/packages/toon-adventurer/', false],
  ['/gallery/3d/', '/packages/understudy/', false],
];

// Folders copied as they are, at the same path, so `$schema` references and package `urls` resolve.
export const COPY = ['schema', 'packages', 'registry', 'examples', 'resolver', 'conformance', 'LICENSES', 'demo', 'adapters'];

// Single files copied as they are.
// The Talking page loads the voice player's parts, and voice/dist/as-talk.js is the one file for other people's pages.
// cli/avatar.mjs is the avatar tool, one file to download. The build also serves each version under its own name.
export const COPY_FILES = ['cli/avatar.mjs', 'component/as-avatar.js', 'voice/dist/as-talk.js',
  ...['as-talk', 'face', 'features', 'listener', 'listener-model', 'live', 'mouth', 'performance', 'sound', 'turn'].map((n) => `voice/${n}.js`)];

// Copied files with no ending in their name, which a host would offer as a download: sent as plain text instead.
export const TEXT_FILES = ['adapters/LICENSE', 'registry/LICENSE', 'resolver/LICENSE', 'schema/LICENSE'];

// Never published, even inside a copied folder. An entry ending in `/` holds that whole folder.
// The build fails if anything held reaches the output or an entry matches nothing (site/check.mjs).
export const HOLD = [
  'demo/README.md',
  'demo/screenshot.png',
  'demo/index.html', // the site has its own /gallery/ page (site/gallery/)
  'demo/demo.js', // that file's own script
  'examples/stream-adapters/live-test/', // a harness for a local run against a real gateway; never served
  ...(LIVE_PAGE.on ? [] : [`${LIVE_PAGE.from}/`]), // needs the live service and a security read before it may be served
  'demo/voice/README.md',
  'demo/wall/index.html', // the site sets it on the Talking page, /gallery/voice/
  'demo/wall/page.css', // that file's own page
  'demo/wall/script.json', // what the recording is made from
  'demo/platformer/README.md',
  'demo/platformer/screenshot.png',
];

// A folder's address on the site: /schema/0.1 has no slash, every other folder has one (see pageAddress).
export const folderUrl = (dir) => pageAddress(`/${dir}/`);

// Folders that get a generated file listing at their own path (when no page sits there).
export const LISTINGS = ['schema/0.1', 'schema/voice/0.1', 'resolver', 'examples', 'examples/module-demo'];

// A listing's title, where the folder's path says too little, and a line above it.
export const LISTING_TITLES = { 'schema/0.1': 'Schemas, version 0.1', 'schema/voice/0.1': 'Voice schemas, version 0.1', resolver: 'Resolver', examples: 'Examples' };
export const LISTING_NOTES = {
  'schema/0.1': 'Files that check your avatar.json and your stream messages.',
  'schema/voice/0.1': 'Draft: these change with the voice companion until it is released.',
};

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

// Footer columns, each a group that opens on a phone. Paths that are not built are left out.
export const FOOTER = [
  ['Spec', [['/spec/', 'Spec'], ['/stream/', 'Stream'], ['/scene/', 'Scene'], ['/voice/', 'Voice'], ['/mappings/', 'Mappings'], ['/schema/0.1', 'Schemas'], ['/registry/', 'Registries'], ['/conformance/', 'Conformance']]],
  ['Examples', [['/gallery/', 'Gallery'], ['/worlds/', 'Worlds'], ['/gallery/voice/', 'Talking'], ['/packages/toon-adventurer/', 'Sprite'], ['/gallery/scene/', 'Shared space'], ['/packages/understudy/', '3D'], ['/gallery/worlds/corner/', 'Street corner'], ['/gallery/worlds/', 'Courtyard'], ['/gallery/platformer/', 'Side-scroller'], ['/streams/', 'Streams']]],
  ['Developers', [['/docs/', 'Docs'], ['/docs/hosts/', 'Get started'], ['/docs/component/', 'Web component'], ['/docs/talking/', 'Talking'], ['/docs/npm/', 'npm'], ['/llms.txt', 'llms.txt']]],
  ['Project', [['/governance/', 'Governance'], ['/governance/versioning/', 'Versioning'], ['/governance/trademarks/', 'Trademarks'], ['/security/', 'Security'], ['/changelog/', 'Changelog'], ['/contributing/', 'Contributing'], ['/brand/', 'Brand'], ['/license/', 'License']]],
];

// The pages site/next/ builds, by their exact addresses. site/join.mjs gives each its own policy header, and fails if
// site/next/ builds any other page. With NEXT_LIVE set to false, the site publishes its own version of them instead.
export const NEXT_LIVE = true;
export const NEXT_PAGES = [
  '/spec/', '/stream/', '/scene/', '/mappings/', '/schema/0.1', '/registry/', '/registry/well-known/', '/conformance/',
  '/voice/', '/voice/performance/', '/voice/services/', '/voice/sources/', '/voice/sources/five-bodies/', '/schema/voice/0.1', '/conformance/voice/',
  '/docs/', '/docs/packages/', '/docs/hosts/', '/docs/authors/', '/docs/producers/', '/docs/component/', '/docs/talking/',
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
