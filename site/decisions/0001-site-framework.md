# 0001: Build the documentation pages with Next.js and Fumadocs

Status: accepted 2026-12-25, in use since the move that month. Figures under Consequences were measured on the finished site on 2026-12-27.

## Context

Before this decision, a small script in this repository built the whole site. It turned Markdown into plain HTML, and its pages loaded under 1 KB of script unless they showed an avatar or a demo. It had no search, and every navigation feature was written and maintained by hand.

The maintainers wanted search and ready-made documentation navigation, on a widely used stack they can share with their other sites. The move could not break these:

- The specification stays plain Markdown that reads well on GitHub.
- Every published address and heading link keeps working. Software uses the schema and package addresses.
- Inline scripts that the site did not publish never run.
- The text is readable without JavaScript.

## Options

Measured before the move on the specification page, in a production build, in Chromium. Script sizes are compressed, on page load, and include the 19 KB `<as-avatar>` component that the test page showed.

| Option | Scripts | Change to the content security policy | Navigation and search |
|---|---|---|---|
| 1. Keep the builder as it was | Under 1 KB (no avatar on the page) | None | Written by hand |
| 2. The same builder, with React templates | Not measured | None expected | Written by hand |
| 3. Next.js, Fumadocs content tools, our own layout | 163 KB | A hash for each inline script | Search engine included, interface written by hand |
| 4. Next.js, Fumadocs' ready-made interface | 257 KB | A hash for each inline script and style block; inline style attributes allowed | Included |

Next.js puts page data in inline scripts, so options 3 and 4 do not work under the site's own policy with stable settings. An experimental Next.js setting removes those scripts, but this decision does not rely on experimental features.

## Decision

Use option 4 for the pages the sidebar links to (32 at the time of writing, listed as `NEXT_PAGES` in `site/config.mjs`): stable Next.js, exported as static files, with Fumadocs' ready-made interface.

The home page, demos, other file listings, schema files, packages and raw files stay with the site's own builder and its policy. One rule sends that policy to every address except the Next.js pages, so a page without a policy of its own gets the strict one, and no address gets two.

The documents stay plain Markdown, not MDX. Raw HTML in one is shown as text, and a raw `<script>` fails the build.

On the Next.js pages, the policy changes in two ways:

- `script-src` stays `'self'` plus the hash of each inline script on that page. `'unsafe-inline'` is not allowed for scripts.
- `style-src` stays `'self'` plus the hash of the page's style block, and `style-src-attr 'unsafe-inline'` allows inline style attributes. `'unsafe-inline'` is not allowed for `style-src` itself.

Nothing else in the policy changes. The build takes the hashes from the final HTML. It fails on an inline script or style block without a matching hash, a hash that matches nothing, an event handler attribute, or an inline script of an unknown kind.

## Consequences

**Better**

- Readers get search, a sidebar and a table of contents that others maintain.
- The Markdown files do not change, and heading links keep their names.

**Worse**

- Each of these pages loads about 240 KB of scripts, compressed. The first search also downloads an index of about 211 KB, compressed, which holds plain text only.
- An injected `style` attribute would take effect on those pages. An injected script or style block would still be blocked.
- The policy for those pages is sent only as a response header, so a copy served without the site's headers has no policy.
- The site needs many more dependencies. Its lockfile lists 284 packages; the repository's own lists 25. The site keeps its own lockfile, so work on the specification does not need them.
- Two builders produce the site, so both take their header and footer from `site/shell.mjs`.

**Reconsider if** Next.js can export pages without inline scripts using stable settings, or Fumadocs stops needing inline style attributes. Either would let the policy tighten again.

How it works today, with every check, is in [`site/README.md`](../README.md).
