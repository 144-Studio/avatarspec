# The Avatar Spec site

A static site generated at build time from this repository's own files. There is no framework at runtime: the pages are plain HTML and one stylesheet, and the only scripts are the `<as-avatar>` component, the theme switch (`assets/theme.js`) and the demos' own scripts.

```sh
npm ci
npm run build:site            # writes site/dist/ and checks it
cd site/dist
python3 -m http.server 8137   # then open http://localhost:8137/
```

`packages/` is the sample packages repository, mounted as a git submodule pinned by commit. Check it out before building: clone with `git clone --recurse-submodules`, or run `git submodule update --init` in an existing clone. The CI checkout needs `submodules: true`. A build without it fails its check: `site/check.mjs` refuses a site with no package in `packages/`. From it the site publishes only the package folders, `PACKAGES.md`, `README.md`, `LICENCES.md` and `LICENSES/`: never its `tools/`, `.github/`, `.git` file or any other dotfile. `site/packages.mjs` also lists the file types a package folder may publish; any other type, or a symbolic link, fails the build.

Serve `site/dist` from its root: links are root-relative. `site/dist/` is not committed. The host builds it with `npm ci && npm run build:site` and publishes `site/dist`, and nothing else: the response headers come only from the `vercel.json` the build writes into it.

## What the build does

| Source | Site |
|---|---|
| `SPEC.md`, `STREAM.md`, `SCENE.md`, `ADAPTERS.md` | `/spec/`, `/stream/`, `/scene/`, `/mappings/`, one "spec" section with a shared sidebar and a table of contents per page. `§3.2` in SPEC.md links to its section. |
| `GOVERNANCE.md`, `CHARTER.md`, `VERSIONING.md`, `TRADEMARKS.md`, `MAINTAINERS.md` | `/governance/` and its sub-pages |
| `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`, `LICENSE` | `/contributing/`, `/security/`, `/changelog/`, `/license/` |
| `registry/`, `component/`, `conformance/` READMEs, and `packages/PACKAGES.md` | `/registry/`, `/docs/component/`, `/conformance/`, and `/packages/` |
| `schema/`, `packages/`, `registry/`, `examples/`, `resolver/`, `conformance/`, `LICENSES/` | copied as they are, at the same paths, so `$schema` references and package `urls` resolve |
| `component/as-avatar.js` | `/component/as-avatar.js` |
| `demo/` (the gallery and every demo folder with an `index.html`) and `examples/stream-adapters/` | served at `/gallery/` and `/streams/` (`MOUNTS` in `config.mjs`); each `index.html` is set in the site's shell in its own folder, so paths it resolves against the page still work. Tabs list the demos that exist. |
| `site/content/getting-started.md` | `/docs/hosts/`, under `/docs/` |
| `site/brand/` | `/brand/` (the kit: tokens, mark, favicon, fonts) and the `/brand/` page from `BRAND.md` |
| The four spec documents and four governance documents | raw at `/<NAME>.md`, listed in `/llms.txt` |
| every page written | `/sitemap.xml`, named in `/robots.txt`, which allows all |
| `site/config.mjs` `HEADERS` | `/vercel.json` and a `/_headers` twin |

Links between repository files are rewritten to their site pages. A link to a file the site does not serve goes to the source repository. `site/config.mjs` lists what is served, what is held back (`HOLD`) and the headers.

## Checks

The build fails if any of these fail (`site/check.mjs`):

- every local `href` and `src` resolves, including `#fragments`; a site path in a markdown file (`/spec/`) is used as written;
- every link into this repository on GitHub (`blob/main/…`, `tree/main/…`) names a file or folder git has; links to other hosts are not checked;
- no inline `<script>`, `<style>`, `style=""` or `on…=""` anywhere, so the strict policy holds;
- no personal names, chat or agent ids, or local paths in any published text file.

## Headers

`vercel.json` sets these on every response: `Content-Security-Policy` (`default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and `Permissions-Policy: camera=(), microphone=(), geolocation=()`. `/schema/*` also sends `Access-Control-Allow-Origin: *`, so validators running in a browser can fetch the schemas. Every page carries the same policy as a `<meta>` fallback, without `frame-ancestors`, which a `<meta>` cannot set.

## Look

Brand v1.0 (`site/brand/BRAND.md`): Atkinson Hyperlegible Mono for the wordmark, headings, navigation and labels, Atkinson Hyperlegible Next for reading, both self-hosted; off-white and near-black; one accent, signal ultramarine, for links, focus and the mark. Light and dark follow the reader's system, with a switch in the header (`assets/theme.js`). Separation comes from whitespace and tint, not rules. Tokens are in `site/brand/tokens.css`, chrome in `site/assets/site.css`; a demo's own stylesheet keeps its layout and takes the brand from the shell. The navigation, sidebars, tabs and footer leave out any page the build does not produce. Old addresses (`/adapters/`, `/getting-started/`, `/demo/`, `/component/`) redirect in `vercel.json`.
