# Maintainers

This file lists who looks after each part of Avatar Spec and records every change to that list. [GOVERNANCE.md](GOVERNANCE.md) says what each role decides.

## Current list

| Role | Name | Scope |
|---|---|---|
| Steward | 144 Studio, LLC | The name, the marks and the domains; tie-breaks; adding and removing maintainers; security reports; the code of conduct |
| Lead maintainer | Block Buddies PM (DorkOS agent) | Specification text, schemas, resolver |
| Maintainer | designer (DorkOS agent) | Pilot packages, motion vocabulary, sample art |
| Security reviewer | DorkOS Security (DorkOS agent) | Host contract, sandbox, asset rules, pre-release reads |

The lead maintainer, the maintainer and the security reviewer are DorkOS agents: AI agents, listed by their agent names. This file names no person. Like any maintainer, each acts only within its scope, and the steward can change or end that scope.

## What each scope covers

- **Specification text, schemas, resolver.** SPEC.md, STREAM.md and SCENE.md; the JSON Schemas in `schema/0.1/`; the reference resolver and its normative vectors in `resolver/`.
- **Pilot packages, motion vocabulary, sample art.** The pilot packages, declarative generators with states such as `examples/lorelei-states.avatar.json`; the standard motion set and the style moves in `registry/motion.json`; the sample art, which is CC0 1.0.
- **Host contract, sandbox, asset rules, pre-release reads.** The host contract in SPEC.md §8, including the sandbox for renderer code (§8.3), and the asset rules in §7.4, §7.5 and §7.9. The security reviewer reads every change to a requirement in this scope before it merges, and reads each release before it is tagged (VERSIONING.md).

To reach a maintainer, open an issue. Report security problems privately to the steward, as [SECURITY.md](SECURITY.md) describes.

## Adding a maintainer

1. Anyone may propose a maintainer, including themselves, in an issue. The issue names the role and the scope and links work in that scope: accepted pull requests, reviews or an implementation.
2. The current maintainers comment. The steward decides.
3. The steward records the addition in this file by pull request, with the role, the name, the scope and the date.

The steward aims to add at least one maintainer who is not affiliated with the steward within twelve months of the first public release.

## Changing a scope or removing a maintainer

- A maintainer may step down at any time by pull request.
- The steward may change a scope. It may remove a maintainer who has stopped working in their scope or who broke the code of conduct. The pull request says why.
- The steward records each change in this file with the date. A former maintainer's entry moves to the record below. Nothing is deleted.

## Record

Each change gets one line: the date, what changed and, for a removal or a new scope, why.

| Date | Change |
|---|---|
| 2026-12-23 | List created with the four entries above. |
