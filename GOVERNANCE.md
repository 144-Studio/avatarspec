# Governance

This file says who does what in Avatar Spec and how decisions are made. [MAINTAINERS.md](MAINTAINERS.md) lists who holds each role.

## Roles

- **Steward: 144 Studio, LLC.** Owns the name, the marks and the domains. Breaks ties. Adds and removes maintainers. Receives security reports. Enforces the code of conduct.
- **Maintainers.** Listed in MAINTAINERS.md, each with a scope, including the security reviewer. They review and merge pull requests in their scope, keep the registries, record decisions and cut releases.
- **Contributors.** Anyone who opens an issue or a pull request. No contributor licence agreement is needed. A contribution is licensed like the files it changes: Apache-2.0 (its section 5), or CC0 1.0 for sample art and fixtures.
- **Implementers.** Anyone who builds a host, a package or a producer. They need nobody's permission. They may claim conformance when it is true and record it in a public implementation report in this repository (SPEC.md §9.2). Their implementations move values through the registry stages.

## How decisions are made

Discussion happens in public, in issues and pull requests. Maintainers decide by rough consensus. Rough consensus is neither a vote nor unanimity: every objection has been heard and answered, even if not every objector agrees.

- A change that alters no requirement, such as a typo, a link or clearer wording, needs one maintainer's approval.
- A change to a requirement (a MUST, SHOULD or MAY), a schema, the resolver or its vectors needs rough consensus among the maintainers. If it touches the host contract, the sandbox or the asset rules, it also needs the security reviewer's read.
- A change that adds, removes or alters a MUST in the core vocabulary needs a new minor version and two independent implementations that show it works. That is the bar SPEC.md §5.4 sets for a value entering `core`; SPEC.md §10 and VERSIONING.md say how versions move.
- When the maintainers cannot reach rough consensus, the steward decides and gives the reason.
- Decisions about the marks and the domains are the steward's alone.

Every decision is recorded in the repository, with its reason, in the issue or pull request that settled it. A normative decision also gets a line in `CHANGELOG.md`. Rejected proposals are closed with their reason too.

## How changes come in

1. **Open an issue.** Say what problem it solves, what you propose, the core fallback of any new value, and who will implement it.
2. **Open a pull request against the current draft** once the issue has a direction. Add one line to `CHANGELOG.md` saying what changed.
3. **Bring vectors.** A resolver change adds or updates cases in `resolver/vectors.json`, and `node resolver/test.mjs` passes. A schema change adds valid and invalid sample documents to the cases in `conformance/`.
4. **Check VERSIONING.md.** It says whether the change is additive or breaking, and so which version it lands in.

A new runtime mapping for ADAPTERS.md (informative) needs one maintainer's approval.

## Registries

The registries and their policies are in [registry/REGISTRY.md](registry/REGISTRY.md).

**Namespaces** are first come, first served. Open a pull request that adds your token, your organisation or project, a contact and a one-line description to `registry/namespaces.json`. Maintainers check that the entry is complete and the token is free. The tokens `avatarspec`, `as` and `core` are reserved. A reverse-DNS namespace such as `com.example` needs no registration.

**Extension values** in `registry/values.json` move through four stages: `experimental` → `beta` → `stable` → `core`. A value enters `experimental` on registration. `beta` needs a short written description and one implementation. `stable` needs two independent interoperating implementations and a conformance scenario. `core` needs `stable` plus a minor version of the specification. A promotion is a pull request that changes the stage and links the evidence. An identifier never changes when its stage changes. A breaking change is a new identifier. Generator types, motion and expressions follow their own rules in REGISTRY.md.

## Security

Report a vulnerability privately to the steward, never in a public issue. [SECURITY.md](SECURITY.md) says how. Disclosure is coordinated: the steward confirms the report, works on a fix with the security reviewer and the implementers affected, and publishes the fix and the advisory together. Until then the fix may skip the public issue. It is recorded in the repository when the advisory goes out.

## Code of conduct

Be kind. Be specific: comment on the text and the code, not the person, and say what would fix the problem. No harassment of anyone, in any form, in any project space. The steward enforces this and may hide comments or block anyone who breaks it. Report a problem privately to the steward, by the route in SECURITY.md.

## Forks

The licences allow forks. A fork must rename, as [TRADEMARKS.md](TRADEMARKS.md) requires:

- It takes a new name, not "Avatar Spec" or `avatarspec`, and does not use the wordmark or logo.
- It replaces the reserved namespaces `avatarspec` and `as` with its own, so its values and events can never be mistaken for Avatar Spec's or collide with them. That includes identifiers built on them, such as `org.avatarspec.` event types and `urn:avatarspec:` ids.
- It does not suggest that the steward endorses it.

A fork keeps the notices the Apache License 2.0 requires.
