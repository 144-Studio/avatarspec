# Contributing to Avatar Spec

Thank you for helping. This repository holds the specification, its JSON Schemas, a reference resolver, test vectors and sample packages. Everything in it is public.

## Propose a change

1. **Open an issue first for any change to a MUST.** A MUST is a rule that every host or package has to follow, so changing one changes what "conforming" means. Say what problem it solves, what you propose and who it affects. Wait for a maintainer to agree on the direction before you write the pull request. An issue first is also welcome for any other change to a requirement, a schema or the resolver.
2. **Typos, clarifications, examples and registry entries can go straight to a pull request.**
3. **Add one line to `CHANGELOG.md`** under the next version. Say what changed and where, in plain words.
4. **Schema and resolver changes come with vectors.** A resolver change adds or updates cases in `resolver/vectors.json`. A schema change comes with an example under `examples/` or `packages/` that exercises it, and the conformance runner and the validator must stay green. A change without its vectors will not be merged.
5. **Run the tests for what you changed before you push.** [AGENTS.md](AGENTS.md#build-and-test) lists them, and the pull request runs the rest. To run most of them at once, use `npm run check`: it runs the resolver vectors, the component, voice, site and demo tests, the conformance cases and the schema validator. Run `npm ci` first. You need Node 22 or newer for the tests, and Node 24 to record the site (step 6).
6. **If your change affects the site, record it.** The site publishes the specification, these documents, the schemas, the examples and the sample packages. On Node 24, run `node site/publish.mjs install` once, then `npm run site:record`, and commit `vercel.json` and `site/published.sha256`. Never edit or merge those two by hand. [AGENTS.md](AGENTS.md#publishing-the-site) says what to do when they conflict.

Work on a branch or in a fork, and open a pull request against `main`. Two CI jobs, `check` and `site-next`, must pass before it can be merged, and the branch must be up to date with `main`. **Merging publishes the site**, so a pull request should be ready to go live.

Sample packages have [their own repository](https://github.com/144-Studio/avatarspec-packages). A change merged there reaches the site only when a later pull request here moves the `packages` submodule to it.

Keep each pull request to one idea. Small changes are reviewed faster. Maintainers decide by rough consensus, as [GOVERNANCE.md](GOVERNANCE.md) describes.

## Everything here is public

Treat every file, comment, commit message and issue as published. Do not add:

- internal notes, plans or links to private documents,
- personal names, except the credit a licence requires (for example the artist named in a remix's metadata), and no personal email addresses or other personal data,
- secrets, tokens, keys or credentials,
- comments in manifests (`$comment` members) that you would not want to read in public. Hosts ignore them, but everyone else can read them.

If you find something here that should not be public, tell the maintainers privately, using the contact in [SECURITY.md](SECURITY.md).

## Licences

- The specification text, schemas, code and tests are licensed under Apache-2.0 ([LICENSE](LICENSE)).
- Sample art and fixtures are licensed under CC0 1.0 ([LICENSES/CC0-1.0.txt](LICENSES/CC0-1.0.txt)).
- You contribute under the same licence as the files you change: Apache-2.0 for text, schemas, code and tests, and CC0 1.0 for sample art. Only submit work you have the right to license that way.

Neither licence covers the name "Avatar Spec". See [TRADEMARKS.md](TRADEMARKS.md).

## Where to read more

- [GOVERNANCE.md](GOVERNANCE.md): how decisions are made.
- [CHARTER.md](CHARTER.md): the project's purpose and scope.
- [TRADEMARKS.md](TRADEMARKS.md): what you may call your own work.
- [SECURITY.md](SECURITY.md): how to report a vulnerability.
