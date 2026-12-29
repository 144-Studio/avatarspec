# Versioning

This file says how Avatar Spec numbers its versions and what may change in each. SCENE.md has its own version number under the same rules. ADAPTERS.md is informative and may change in any release.

## Version numbers

- While the specification is a draft, its versions are `0.x`. They follow semantic versioning with one shift: before 1.0 the minor number does the job a major does later, so `0.2` may break `0.1`. A patch release never breaks anything.
- Releases are tagged `v0.1.0`, `v0.1.1`, `v0.2.0` and so on.
- `"avatarSpec": "0.1"` in a manifest names the vocabulary version, as major and minor only. A patch release does not change it. A stream names the same version in its `schema` member (`https://avatarspec.org/schema/0.1`).
- Schemas live at versioned paths: `schema/0.1/` in this repository and `https://avatarspec.org/schema/0.1/avatar.json` once published. A patch release only adds optional members to them. A new minor gets a new folder, and old folders stay published.
- Hosts accept any `0.x` they know and ignore unknown members (SPEC.md §10.3).
- Version 1.0 comes when two independent hosts and two independent packages conform. From then on, minors are additive and breaking changes happen only at a major (SPEC.md §10.1).
- Drafts before the first tag are working copies. These rules bind from `v0.1.0`.
- The `<as-avatar>` element has its own version number, which goes up with every change to its built file (`component/versions.json`). It says nothing about the specification's version.

## Breaking changes

A change is breaking when a conforming package, host or producer could stop conforming, or a valid document could be read differently. For example:

- removing or renaming a core state, mood or event, or a manifest member;
- changing what a core value or a member means;
- making an optional member required, or adding or changing a MUST that a conforming implementation might not meet;
- changing the precedence order, a default TTL or a TTL limit;
- changing the stream frame, the six core members that STREAM.md §2 defines;
- changing or removing a resolver vector.

A breaking change needs a new minor before 1.0 and a new major after. It ships with a migration note in `CHANGELOG.md` and, where feasible, a migrator.

After 1.0 one limit holds even at a major: a `stable` core value is never removed or renamed. A mistake is marked `deprecated`, with a "replaced by" note, and kept (SPEC.md §10.2). In 0.1 every core value is `experimental`, so a 0.x minor may still change one.

Two kinds of change break nothing but still wait for a minor: a value entering `core` (SPEC.md §5.4), and new timings for the standard motion set (registry/REGISTRY.md). Any change to a MUST in the core vocabulary also needs two independent implementations before its version is released (GOVERNANCE.md).

## Additive changes

These land in the same version:

- new optional members in the manifest, the expression record or a stream frame;
- new registry values: namespaces, extension values, generator types, moves and presets;
- new levels, which only append and are never renumbered;
- new stream event types, which consumers ignore if unknown (STREAM.md §9);
- clarifications and fixes that change no requirement.

Before 1.0 they ship in a patch release, and `avatarSpec` stays the same. After 1.0 they ship in a minor of the same major.

## Resolver vectors

`resolver/vectors.json` is normative for behaviour (SPEC.md §8.1). A host may use its own resolver if it passes the vectors. The vectors change only with the version:

- Changing or removing a vector is a breaking change.
- A new vector may land in a patch release only when it tests a MUST the text already states. The release notes name it.
- `resolver/resolver.mjs` passes every vector of its own version.

## Extension values and registry stages

- An extension value is written `<namespace>:<name>` and names a core fallback.
- Its stage in `registry/values.json` (`experimental`, `beta`, `stable` or `core`) records how far it has come. The identifier never changes when the stage changes.
- A breaking change to an extension value is a new identifier, never a new meaning for the old one. Before `stable`, its owner may mark a break with the optional `revision` string (SPEC.md §10.3).
- A breaking change to how a generator type is read is a new major of that type, such as `dicebear-definition/4`, never a redefinition.
- In the stream, a breaking change to a payload is a new `type`, such as `state.changed.v2`.
- Registry entries can land between releases. Each release records the registry as it stood.
- Reference packages have their own semantic versions. Exact pins are recommended.

## Release checklist

1. Every change for the release is merged. `CHANGELOG.md` has an entry with the date, the version, each normative change, and each breaking change with its migration note.
2. Version strings agree: the document headers, the `avatarSpec` member, the `$schema` URLs, the `schema/` folder and the examples.
3. The conformance suite passes. `node resolver/test.mjs` passes every vector, the sample packages at each level pass the cases in `conformance/`, and the examples validate against the schemas.
4. The security reviewer has done the pre-release read.
5. Every `$comment` in `examples/` is fit to publish.
6. The release commit is tagged, starting with `v0.1.0`.
7. The release notes record the SHA-256 hash of each normative file: SPEC.md, STREAM.md, SCENE.md, every file in `schema/0.1/`, `resolver/resolver.mjs`, `resolver/vectors.json`, every file in `conformance/` and every file in `registry/`. Anyone can then check a copy against the release.
