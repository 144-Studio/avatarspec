# Avatar Spec charter

This charter says what Avatar Spec is for, what it covers and what it promises. [GOVERNANCE.md](GOVERNANCE.md), [MAINTAINERS.md](MAINTAINERS.md) and [VERSIONING.md](VERSIONING.md) hold the details.

## Mission

Any agent, any host, any fidelity, with no code written for the pair.

Avatar Spec lets an AI agent have an avatar that shows its live state. A producer publishes what the agent is doing. A host resolves those claims into one expression. A package draws it at the highest level the host and the package share.

## Scope

The specification covers:

- the core vocabulary (eight states with precedence and time-to-live rules, three moods, two events) and the extension rule for adding values with a core fallback;
- the expression record a renderer receives;
- four nested fidelity levels, from L0 (a still) to L3 (rigged 3D);
- the avatar package and its `avatar.json` manifest, for one character (`instance`) or any identity (`generator`);
- the host contract: resolve, render, sandbox, budgets, accessibility and privacy;
- the state protocol (STREAM.md) and the scene companion (SCENE.md, which has its own version);
- conformance, the test vectors and the registries.

The text is written for hosts, packages and producers in general. No implementation gets special status in it, including the reference implementations named in README.md and any product of the steward.

## Not in scope

- Image, animation and model formats. The specification profiles existing ones.
- Worlds, physics, voice and identity.
- How a host's interface looks.
- Certification. Conformance is self-declared (SPEC.md §9.2).

## Principles

1. **Data over code.** A state is a fact about the agent, never an instruction to a renderer. A package describes itself in its manifest, so no pairing needs code of its own.
2. **Declarative first.** Images, animation files and models are data. Renderer code is optional, sandboxed and refusable. Every package carries L0, so a host that refuses all package code still shows every avatar.
3. **The host draws the trust marks.** The host draws the attention badge for `needs-you` and `error` over any package it has not reviewed and pinned. It always draws the labels. A package cannot hide that a person is needed.
4. **Privacy by default.** Live state leaves the producer's trust boundary only after a recorded opt-in for that agent. `detail` and `reason` stay host-local by default. A private agent id never goes in a URL. Hosts fetch remote assets through their own proxy, never from the viewer's browser.
5. **The public profile.** The public profile is the smallest form of an agent's state: `state`, `attention`, `cause`, `mood`, `event`, `since`, `ttl` and `source`. Producers should offer it to consumers outside their trust boundary. It is all a third-party renderer module receives.
6. **No identity claims.** A face is cosmetic. Anyone can compute any public seed, so the same face does not mean the same agent. A host never presents an avatar, or a package's own marks, as proof of identity.

## What implementers can rely on

- Unknown members, values, types and extensions are ignored, never fatal.
- Every extension value names a core fallback, so a host that knows only the core still renders every avatar.
- Levels nest. A package at level *n* carries everything a level *n−1* host needs.
- Breaking changes come only in a new version (before 1.0, a new minor), with a migration note and, where feasible, a migrator.
- A `stable` name never changes meaning and is never removed. A mistake is marked `deprecated` and kept. Core values are `experimental` in 0.1 and meant to become `stable` at 1.0.
- An extension identifier never changes when its registry stage changes.
- The resolver vectors are normative and change only with the version.
- Version 1.0 comes when two independent hosts and two independent packages conform.

## The steward

144 Studio, LLC is the steward. It holds the name, the marks and the project's domains. It breaks ties between maintainers, adds and removes maintainers and receives security reports. Its own proposals go through the same process as anyone else's.

Stewardship is meant to widen as the specification is adopted:

- When a second organisation contributes, the steward intends to open a W3C Community Group as a neutral venue.
- At 1.0, the steward intends to propose a change to this charter that hands its tie-break to a small technical steering group.
- Some events call for a neutral foundation: two or more unaffiliated vendors shipping conformant hosts, an implementer making neutrality a condition of adoption, or a patent question the steward cannot answer. When one happens, the steward intends to propose the move.

144 Studio, LLC intends to transfer the name, the marks and the domains to any foundation the specification joins, on terms agreed at that time. Published versions keep their licences whatever happens to stewardship.

## Licences and marks

- [LICENSE](LICENSE): the Apache License 2.0 covers the specification text, schemas, code and tests.
- [LICENSES/CC0-1.0.txt](LICENSES/CC0-1.0.txt): CC0 1.0 covers the sample art and fixtures.
- [TRADEMARKS.md](TRADEMARKS.md): neither licence covers the name "Avatar Spec" or its marks. Anyone may say a product is "compatible with Avatar Spec" when it is true. Forks must rename, as GOVERNANCE.md explains.

## Changing this charter

This charter changes by pull request, decided as GOVERNANCE.md describes. Changes to the principles, the stability promise or the steward's section also need the steward's approval.
