## What changed and why

<!-- One idea per pull request. Link the issue if there is one. A change to a MUST needs an agreed issue first. -->

## Checks

- [ ] The tests for what I changed pass. The pull request runs the rest.
- [ ] `npm run build:site` passes
- [ ] For a change to anything the site publishes: `npm run site:record` passes, on top of the latest `main`, and `vercel.json` and `site/published.sha256` are committed
- [ ] `CHANGELOG.md` has a line, if the change is to the specification, schemas, resolver or registries
- [ ] Resolver and schema changes come with vectors or example documents
- [ ] Nothing private is in the files or commit messages: no secrets, personal data or local paths

<!-- Say which checks you did not run, and why. -->
