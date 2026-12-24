# Avatar Spec registries

Seven registries live in this folder. Their policies follow the "least strict policy that suits the registry" rule of RFC 8126.

## namespaces.json

Short namespaces for extension values (`<namespace>:<name>`). **Vendor namespaces are first come, first served**: open a pull request adding your token, your organisation or project, a contact and a one-line description. The shared namespace (`avatarspec`) is reserved and its values are added only through the specification itself. The tokens `avatarspec`, `as` and `core` are reserved. Anyone may skip registration by using a reverse-DNS namespace (`com.example:dancing`).

## values.json

Extension states, moods and events with their core fallbacks, owners and stages:

| Stage | Meaning | To enter |
|---|---|---|
| `experimental` | in use by its owner | registration |
| `beta` | documented, fallback fixed | a short written description and one implementation |
| `stable` | safe to depend on | two independent interoperating implementations and a conformance scenario |
| `core` | part of the vocabulary | `stable` plus a minor version of the specification |

An identifier never changes when its stage changes. A breaking change is a new identifier.

## generator-types.json

The values of `renderer.type` (SPEC.md §7.3): `module` and the declarative generator types, each with its major version, owner, stage and the rules a package of that type must meet. A new type enters at `experimental` with a written description of how a host renders it and one package; `beta` needs one host that renders it from the description alone; `stable` needs two independent hosts and a conformance scenario. Changing how a type is interpreted in a breaking way is a new major (`dicebear-definition/4`), never a redefinition.

## motion.json

The **standard motion set** every L1 package SHOULD implement where its style allows (`blink`, `tilt`, `bob`, with timings), plus style-specific moves at `experimental`. A move's name is the `<name>Animation` switch in a DiceBear remix or the clip name in a baked package. Timings change only with a minor version of the specification; a new move enters at `experimental` with one package that plays it.

## normalizations.json

The values of `seed.normalize` (SPEC.md §7.3): `none` and `simple` are core; a vendor adds its own documented rule under its namespace (`blockbuddies/name/v1`) by pull request, first come first served. A host refuses a name it does not know, so a new name reaches hosts only through this file.

## expressions.json

The default map from tier-1 states, moods and events to tier-2 VRM 1.0 presets with weights, and the emoji fallback for text-only hosts (SPEC.md §3.9). A package overrides the presets in `body.expressions`. New presets or blendshape names enter at `experimental` and never rename.

## well-known.md

The discovery document `/.well-known/avatarspec.json` (SPEC.md §7.8). To be registered with IANA's well-known URI registry when the specification reaches 1.0.
