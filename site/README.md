# The Avatar Spec site

A static site generated at build time from this repository's own files. There is no framework at runtime: the pages are plain HTML and one stylesheet, and the only scripts are the `<as-avatar>` component and the gallery's `demo.js`.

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
| `SPEC.md`, `STREAM.md`, `SCENE.md`, `ADAPTERS.md` | `/spec/`, `/stream/`, `/scene/`, `/adapters/`, each with a table of contents. `§3.2` in SPEC.md links to its section. |
| `GOVERNANCE.md`, `CHARTER.md`, `VERSIONING.md`, `TRADEMARKS.md`, `MAINTAINERS.md` | `/governance/` and its sub-pages |
| `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`, `LICENSE` | `/contributing/`, `/security/`, `/changelog/`, `/license/` |
| `registry/`, `component/`, `conformance/` READMEs, and `packages/PACKAGES.md` | `/registry/`, `/component/`, `/conformance/`, and `/packages/` |
| `schema/`, `packages/`, `registry/`, `examples/`, `resolver/`, `conformance/`, `LICENSES/` | copied as they are, at the same paths, so `$schema` references and package `urls` resolve |
| `component/as-avatar.js` | `/component/as-avatar.js` |
| `demo/index.html`, `demo.js`, `demo.css` | `/demo/`, the gallery, set in the site's header and footer |
| `site/content/getting-started.md` | `/getting-started/` |
| The four spec documents and four governance documents | raw at `/<NAME>.md`, listed in `/llms.txt` |
| `site/config.mjs` `HEADERS` | `/vercel.json` and a `/_headers` twin |

Links between repository files are rewritten to their site pages. A link to a file the site does not serve goes to the source repository. `site/config.mjs` lists what is served, what is held back (`HOLD`) and the headers.

## Checks

The build fails if any of these fail (`site/check.mjs`):

- every local `href` and `src` resolves, including `#fragments`;
- no inline `<script>`, `<style>`, `style=""` or `on…=""` anywhere, so the strict policy holds;
- no personal names, chat or agent ids, or local paths in any published text file.

## Headers

`vercel.json` sets these on every response: `Content-Security-Policy` (`default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and `Permissions-Policy: camera=(), microphone=(), geolocation=()`. `/schema/*` also sends `Access-Control-Allow-Origin: *`, so validators running in a browser can fetch the schemas. Every page carries the same policy as a `<meta>` fallback, without `frame-ancestors`, which a `<meta>` cannot set.

## Look

A quiet specification look: system fonts, off-white and near-black, one blue accent, light and dark from the reader's system setting. Separation comes from whitespace and tint, not rules. Styles are in `site/assets/site.css`. The gallery's `demo/demo.css` uses the same tokens, so it reads the same on its own.
