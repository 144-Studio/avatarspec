# The Avatar Spec site

A static site generated at build time from this repository's own files, in two parts. Next.js builds the document pages (`site/next/`). `site/build.mjs` builds everything else as plain HTML and one stylesheet, where the only scripts are the `<as-avatar>` component, the home page's stage and crowd (`assets/front/`), the wall on the Talking page with its voice player, the theme switch (`assets/theme.js`) and the demos' own scripts. `site/join.mjs` puts the two together.

```sh
npm ci --ignore-scripts
npm ci --ignore-scripts --prefix site/next   # the document pages have their own lockfile
npm run build:site                           # writes site/dist/ and checks it
npm run build --prefix site/next             # writes site/next/out/
npm run join:site                            # puts those pages into site/dist/ and checks the whole site
cd site/dist
python3 -m http.server 8137                  # then open http://localhost:8137/
```

`node site/publish.mjs install` and `node site/publish.mjs build` run all of these, as CI and the host do. Then they check `site/dist` against the two files `npm run site:record` writes: `vercel.json` at the root and `site/published.sha256`.

Run these in this order. `build:site` starts `site/dist` again from nothing, so join again after each one: without the join, the site has its own plainer version of the document pages.

`packages/` is the sample packages repository, mounted as a git submodule pinned by commit. Check it out before building: clone with `git clone --recurse-submodules`, or run `git submodule update --init` in an existing clone. The CI checkout needs `submodules: true`. A build without it fails its check: `site/check.mjs` refuses a site with no package in `packages/`. From it the site publishes only the package folders, `PACKAGES.md`, `README.md`, `LICENCES.md` and `LICENSES/`: never its `tools/`, `.github/`, `.git` file or any other dotfile. `site/packages.mjs` also lists the file types a package folder may publish; any other type, or a symbolic link, fails the build.

Serve `site/dist` from its root: links are root-relative. `site/dist/` is not committed. When a commit reaches `main`, the host builds the site from it with `node site/publish.mjs build`, and publishes `site/dist` only if it matches the two recorded files. The redirects and response headers come from the `vercel.json` at the root, which has to match the one the build writes. [AGENTS.md](../AGENTS.md#publishing-the-site) has the steps for a pull request.

## What the build does

| Source | Site |
|---|---|
| `SPEC.md`, `STREAM.md`, `SCENE.md`, `ADAPTERS.md` | `/spec/`, `/stream/`, `/scene/`, `/mappings/`, one "spec" section with a shared sidebar and a table of contents per page. `§3.2` in SPEC.md links to its section. |
| `GOVERNANCE.md`, `CHARTER.md`, `VERSIONING.md`, `TRADEMARKS.md`, `MAINTAINERS.md` | `/governance/` and its sub-pages |
| `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`, `LICENSE` | `/contributing/`, `/security/`, `/changelog/`, `/license/` |
| `registry/REGISTRY.md`, `registry/well-known.md`, `component/README.md`, the READMEs of `conformance/` and `conformance/voice/`, and `packages/PACKAGES.md` | `/registry/`, `/registry/well-known/`, `/docs/component/`, `/conformance/`, `/conformance/voice/`, and `/packages/` |
| `site/front/` and `site/assets/front/` | `/`: the page, its first pictures, drawn from the packages at build time, and its scripts. `tools/front/crowd.mjs` takes the crowd's one picture again when a face in it changes |
| `schema/`, `packages/`, `registry/`, `examples/`, `resolver/`, `conformance/`, `adapters/`, `LICENSES/` | copied as they are, at the same paths, so `$schema` references and package `urls` resolve |
| `component/as-avatar.js`, and the files of `voice/` named in `COPY_FILES` | the same paths |
| `VOICE.md`, `PERFORMANCE.md`, `VOICE-ADAPTERS.md` | `/voice/`, `/voice/performance/`, `/voice/services/`, in the "spec" section |
| `voice/README.md`, and the sources lists of `demo/voice/` and `demo/wall/` | `/docs/talking/`, `/voice/sources/` and `/voice/sources/five-bodies/` |
| `demo/wall/` | the wall at the top of the Talking page, `/gallery/voice/`. A comment in `demo/voice/index.html` marks its place. `demo/wall/index.html` is held back: the build takes the wall from it. Its files are at `/gallery/wall/`, and it shares three.js with the 3D demo, from `/gallery/3d/vendor/`. `start.js` loads the wall: a file that does not load is tried once more, and then the big button offers to try again |
| `demo/` (the gallery and every demo folder with an `index.html`) and `examples/stream-adapters/` | served at `/gallery/` and `/streams/` (`MOUNTS` in `config.mjs`); each `index.html` is set in the site's shell in its own folder, so paths it resolves against the page still work. Tabs list the demos that exist. |
| `site/content/`: `getting-started.md`, `authors.md`, `producers.md` | `/docs/hosts/`, `/docs/authors/`, `/docs/producers/`, under `/docs/` |
| `site/brand/` | `/brand/` (the kit: tokens, mark, favicon, fonts) and the `/brand/` page from `BRAND.md` |
| `site/type/` | `/type/`: the fonts, their stylesheet and their licences. The old font files stay at `/brand/fonts/` because their addresses were published |
| The seven spec documents and four governance documents | raw at `/<NAME>.md`, listed in `/llms.txt` |
| The guides in `site/content/` | also plain Markdown beside each page, such as `/docs/authors.md`, with full addresses for links (`GUIDES` in `config.mjs`) |
| every page written | `/sitemap.xml`, named in `/robots.txt`, which allows all |
| `site/config.mjs` `HEADERS` | `/vercel.json` and a `/_headers` twin |

Links between repository files are rewritten to their site pages. A link to a file the site does not serve goes to the source repository. `site/config.mjs` lists what is served, what is held back (`HOLD`) and the headers.

## Checks

The build fails if any of these fail (`site/check.mjs`):

- every local `href` and `src` resolves, including `#fragments`; a site path in a markdown file (`/spec/`) is used as written;
- every link into this repository on GitHub (`blob/main/…`, `tree/main/…`) names a file or folder git has; links to other hosts are not checked;
- no inline `<script>`, `<style>`, `style=""` or `on…=""`, so the strict policy holds (the Next.js pages have their own rules, below);
- no personal names, chat or agent ids, or local paths in any published text file.
- every address in `site/addresses.json` still works (`site/addresses.mjs`);
- every page has one title, description and `<h1>`, correct canonical and social tags, and a line in the sitemap (`site/seo.mjs`).

### Published addresses

`site/addresses.json` lists every page, its headings and other link targets, the files other software reads, and the redirects. The build fails if one stops working. When the build says there are new addresses, run `npm run site:addresses` and commit the list. To retire an address on purpose, delete its line by hand and say why in the pull request.

```sh
node site/addresses.mjs live https://avatarspec.org     # check the list against the live site
node site/addresses.mjs compare <build> <build>         # list every file that differs between two builds, browser scripts first
```

### Accessibility

`npm run check:a11y` runs axe-core on every page of `site/dist`, in light and dark, in the Chrome already on the machine. Set `CHROME` to the path of another Chromium to use that instead. It also points at every avatar on the home page at 320 and 359 pixels wide, to see that no name makes the page scroll sideways. Any problem fails it. `A11Y_KNOWN` in `site/config.mjs` can list known ones, and is empty. An automated check finds only some problems, so it does not replace trying the page with a keyboard and a screen reader.

### WebKit and Firefox

`npm run check:browsers` opens one page of each kind in WebKit and Firefox and tries search, typing a name and a talking demo. It fails on an uncaught error, a file that is blocked or does not load, and an avatar that never gets its name. `KINDS` in `site/browsers.mjs` lists the pages: add a line for a new kind of page. The `browsers` workflow runs it on pull requests that change what the pages load. To run it here, first run `node node_modules/playwright-core/cli.js install webkit firefox`. The talking demo needs a sound device in Firefox; on a machine without one, `pulseaudio --start` offers a silent one. On Linux without a display, put `xvfb-run -a` in front of the command: Firefox has no WebGL there otherwise, and the check fails because it cannot test 3D.

Playwright's WebKit is not Safari, so look at sound, 3D and layout changes in Safari itself.

## The documents in Next.js

`site/next/` builds every page the sidebar links to with Next.js and Fumadocs, as static files: the pages that come from Markdown, and `/docs/`, `/schema/0.1`, `/brand/` and `/license/`. The site publishes these in place of `site/build.mjs`'s own version of the same pages, which is still built to compare with. Every other page comes from `site/build.mjs`.

```sh
npm run build:site              # the site builder's version, to compare with
cd site/next
npm ci --ignore-scripts         # its own package.json and lockfile
npm test                        # the Markdown rules
npm run build                   # writes site/next/out/
npm run compare                 # fails if a page says anything different; run it before the join
cd ../..
npm run join:site               # puts these pages into site/dist/, checked
```

- The documents stay plain Markdown, never MDX. Nothing in one can run: raw HTML is shown as text, and a raw `<script>` fails the build.
- A document may link to the web, to an email address or within the site. Any other kind of address fails the build, in both builders, and so does a page file that is a symbolic link.
- Page addresses, headings and links come from the same files as the rest of the site: `config.mjs`, `headings.mjs` and `links.mjs`.
- `config.mjs` also says what is folded or stacked: `KEPT_IDS` keeps an old `#address` working when a heading changes, `FOLDED_ITEMS` closes long list items, `STACKED_TABLES` stacks a table's rows on a phone, and a section's `group` puts some of its pages in a closed menu group. `assets/folds.js` opens a closed part when a link leads into it.
- The header and footer are the same markup on every page, from `shell.mjs`. The stylesheet is kept in parts in `styles/`: the build joins them into `/assets/site.css`, and these pages use `shell.css`, `cards.css` and `prose.css`. `site/next/app/global.css` only puts the brand's tokens onto Fumadocs' own parts.
- Search is on these pages only. Its code loads when the pointer or the focus reaches a search button, and its index when it opens. Letters typed before its box is ready go into the box. It holds plain text and shows plain text, and the build fails if a record would show as anything else.
- Versions are exact. No dependency needs an install script, and a new version waits about a week unless it fixes a security problem.
- Two builds of one commit give the same files. `node site/addresses.mjs compare <one build> <another>` lists any that differ.

## Headers

`vercel.json` sets these on every response: `Content-Security-Policy` (`default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and `Permissions-Policy: camera=(), microphone=(), geolocation=()`. `/schema/*` also sends `Access-Control-Allow-Origin: *`, so validators running in a browser can fetch the schemas. The `LICENSE` files in `TEXT_FILES` (`site/config.mjs`) are sent as `text/plain`, so they open instead of downloading. Every page carries the same policy as a `<meta>` fallback, without `frame-ancestors`, which a `<meta>` cannot set.

### A policy for each Next.js page

These pages have inline scripts and a style block, so each gets a `Content-Security-Policy` of its own. `site/join.mjs` puts the pages into the site and writes one policy rule per page into `vercel.json`, naming that exact address. It also moves the site's own policy, unchanged, out of the rule for every address and into a rule that skips exactly those pages. So every address matches one policy rule, and a page without its own gets the strict policy. The other headers stay in the rule for every address.

- A page's policy is the site's, plus a hash for each inline script and style block in its final HTML, plus `style-src-attr 'unsafe-inline'` for inline style attributes. `script-src` and `style-src` never allow `'unsafe-inline'`.
- The build fails on an inline script or style block without its hash, a hash nothing uses, an `on…=""` attribute, a `<meta http-equiv>`, a `<form>`, or an inline script that isn't one of the kinds Next.js writes (`site/policy.mjs`).
- A page may load scripts only from `/_next/static/chunks/`, `/assets/theme.js` and `/component/as-avatar.js`, and each must be a file in the build. Every page has exactly one style block, the same on all of them.
- The check reads only plain markup: comments, text, and tags whose attributes are bare or in double quotes. The build fails on anything else, so a page can't mean one thing to the check and another to a browser.
- The build fails unless every address matches exactly one policy rule, the right one. It tries every published file and page, the redirects, some addresses that don't exist, and near misses of each page, such as `/docs`, `/docs/x` and `/schema/0x1`.
- The joined site passes the same link, address and search tag checks as the rest: every address in `site/addresses.json` still works, down to the headings.
- `NEXT_PAGES` in `site/config.mjs` lists the pages, and both kinds of rule come from it. The build fails if `site/next/` makes any other, or would replace a file the site already serves. Next.js's own 404 pages are left out.
- The `/_headers` twin carries only the site-wide policy. On a host that reads it, these pages show their text, but their scripts don't run.
- To publish the site without these pages, set `NEXT_LIVE` in `site/config.mjs` to `false`: the join then leaves `site/dist` as `build:site` wrote it. `node site/join.mjs --preview` writes the joined site to `site/joined/` either way.

### The page that talks to the live service

`LIVE_PAGE` in `site/config.mjs` publishes `demo/live/` at `/gallery/live/`. It is off: the folder is held back, and the build fails if any page's policy names the service. When it is on, that one address gets the site's policy with `https://live.avatarspec.org` and `wss://live.avatarspec.org` added to `connect-src`, in its header and in its `<meta>`, and the build fails if any other page has them. No page may use a microphone. After switching it on, run `npm run build:site`, `npm run site:addresses`, build `site/next` and join, then `node live/test/site.mjs`, which opens the joined site in a browser under its own headers.

## Look

The brand is in `site/brand/BRAND.md`. Three self-hosted fonts, set in `site/type/type.css`: Anybody for the wordmark and for headlines from 20px up, Atkinson Hyperlegible Next for everything else, and Atkinson Hyperlegible Mono only for code, file names, ids and event names. In a stylesheet, use `--as-font-display`, `--as-font-text` and `--as-font-code`. The colours are off-white and near-black; one accent, signal ultramarine, for links, focus and the mark. Light and dark follow the reader's device until they use the switch in the header (`assets/theme.js`), and then the site remembers their choice. Separation comes from whitespace and tint, not rules. Tokens are in `site/brand/tokens.css`, chrome in `site/styles/`; a demo's own stylesheet keeps its layout and takes the brand from the shell. The navigation, sidebars, tabs and footer leave out any page the build does not produce. Old addresses (`/adapters/`, `/getting-started/`, `/demo/`, `/component/`) redirect in `vercel.json`.
