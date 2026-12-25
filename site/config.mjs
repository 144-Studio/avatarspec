// What the site publishes and where. The build reads everything else from the repository itself.

export const SITE = {
  name: 'Avatar Spec',
  origin: 'https://avatarspec.org',
  source: 'https://github.com/144-Studio/avatarspec',
  packagesSource: 'https://github.com/144-Studio/avatarspec-packages', // mounted at packages/ as a submodule
  description: 'An open specification for agent avatars that show what the agent is doing. Any agent, any host, any fidelity, with no code written for the pair.',
};

// Markdown files rendered as pages: repository path → site path, title for the tab and nav.
export const PAGES = [
  { file: 'SPEC.md', path: '/spec/', title: 'Specification', toc: 'full', nav: 'spec' },
  { file: 'STREAM.md', path: '/stream/', title: 'Stream', toc: 'full', nav: 'stream' },
  { file: 'SCENE.md', path: '/scene/', title: 'Scene', toc: 'full', nav: 'scene' },
  { file: 'ADAPTERS.md', path: '/adapters/', title: 'Adapters', toc: 'full', nav: 'adapters' },
  { file: 'GOVERNANCE.md', path: '/governance/', title: 'Governance', nav: 'governance', section: 'governance' },
  { file: 'CHARTER.md', path: '/governance/charter/', title: 'Charter', nav: 'governance', section: 'governance' },
  { file: 'VERSIONING.md', path: '/governance/versioning/', title: 'Versioning', nav: 'governance', section: 'governance' },
  { file: 'TRADEMARKS.md', path: '/governance/trademarks/', title: 'Trademarks', nav: 'governance', section: 'governance' },
  { file: 'MAINTAINERS.md', path: '/governance/maintainers/', title: 'Maintainers', nav: 'governance', section: 'governance' },
  { file: 'CONTRIBUTING.md', path: '/contributing/', title: 'Contributing' },
  { file: 'SECURITY.md', path: '/security/', title: 'Security' },
  { file: 'CHANGELOG.md', path: '/changelog/', title: 'Changelog' },
  { file: 'registry/REGISTRY.md', path: '/registry/', title: 'Registries', listing: 'registry' },
  { file: 'registry/well-known.md', path: '/registry/well-known/', title: 'Well-known document' },
  { file: 'packages/PACKAGES.md', path: '/packages/', title: 'Sample packages' },
  { file: 'component/README.md', path: '/component/', title: 'The <as-avatar> component' },
  { file: 'conformance/README.md', path: '/conformance/', title: 'Conformance', listing: 'conformance' },
];

// The governance pages, in the order their sub-navigation shows them.
export const GOVERNANCE = ['/governance/', '/governance/charter/', '/governance/versioning/', '/governance/trademarks/', '/governance/maintainers/'];

// Folders copied as they are, at the same path, so `$schema` references and package `urls` resolve.
export const COPY = ['schema', 'packages', 'registry', 'examples', 'resolver', 'conformance', 'LICENSES', 'demo'];

// Single files copied as they are.
export const COPY_FILES = ['component/as-avatar.js'];

// Never published, even inside a copied folder. An entry ending in `/` holds that whole folder.
// The build fails if anything held reaches the output (site/check.mjs).
export const HOLD = [
  'demo/README.md',
  'demo/screenshot.png',
  'demo/index.html', // the site builds its own /demo/ page from it
  'examples/stream-adapters/live-test/', // a harness for a local run against a real gateway; never served
];

// Folders that get a generated file listing at their own path (when no page sits there).
export const LISTINGS = ['schema/0.1', 'resolver', 'examples', 'examples/module-demo', 'packages/moods-states', 'packages/lorelei-states', 'packages/open-peeps-states', 'packages/minimal-l0', 'packages/toon-adventurer'];

// Raw markdown served for llms.txt, at /<FILE>.md.
export const RAW_MD = ['SPEC.md', 'STREAM.md', 'SCENE.md', 'ADAPTERS.md', 'CHARTER.md', 'GOVERNANCE.md', 'VERSIONING.md', 'TRADEMARKS.md'];

export const NAV = [
  { key: 'spec', href: '/spec/', label: 'Spec' },
  { key: 'stream', href: '/stream/', label: 'Stream' },
  { key: 'scene', href: '/scene/', label: 'Scene' },
  { key: 'adapters', href: '/adapters/', label: 'Adapters' },
  { key: 'demo', href: '/demo/', label: 'Gallery' },
  { key: 'start', href: '/getting-started/', label: 'Get started' },
  { key: 'governance', href: '/governance/', label: 'Governance' },
];

export const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'";
export const HEADERS = {
  'Content-Security-Policy': `${CSP}; frame-ancestors 'none'`,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};
