# Authors: make a package

An avatar package is a folder: a manifest, `avatar.json`, and the art for each state an agent can show. This page goes from the smallest conforming package to motion, moods and generators, then how to check and publish it.

## What a package is

A package is a directory with `avatar.json` at its root and relative paths inside it. The manifest validates against the [schema](/schema/0.1) and follows [§7 of the specification](/spec/#7-the-avatar-package).

An `instance` carries the assets for one avatar. A `generator` produces an avatar for any identity from a seed, and needs `seed` plus `renderer` or `urls`.

There are four fidelity levels. L0, Still, is one still per core state. L1, Animated, adds one loop per core state. L2, Embodied 2D, adds a body with facings and locomotion clips. L3, Rigged 3D, adds a glTF 2.0 model with a humanoid rig. Every package must include L0.

## The smallest package

L0 is a still per core state, `idle`, `listening`, `thinking`, `working`, `speaking`, `needs-you`, `error` and `offline`: PNG at 64 and 512 px, SVG optional beside it. `label` is what a host reads out, with `{name}` for the agent's name. This is adapted from the `minimal-l0` [sample package](/packages/):

```json
{
  "$schema": "https://avatarspec.org/schema/0.1/avatar.json",
  "avatarSpec": "0.1",
  "kind": "instance",
  "id": "urn:avatarspec:example:minimal-l0",
  "name": "Disc",
  "levels": ["L0"],
  "label": {
    "idle": "{name}", "listening": "{name}, listening", "thinking": "{name}, thinking",
    "working": "{name}, working", "speaking": "{name}, speaking",
    "needs-you": "{name}, needs you", "error": "{name}, error", "offline": "{name}, offline"
  },
  "assets": {
    "L0": {
      "formats": ["image/svg+xml", "image/png"], "sizes": { "image/png": [64, 512] },
      "files": {
        "idle": "disc-idle.svg", "listening": "disc-listening.svg", "thinking": "disc-thinking.svg",
        "working": "disc-working.svg", "speaking": "disc-speaking.svg",
        "needs-you": "disc-needs-you.svg", "error": "disc-error.svg", "offline": "disc-offline.svg"
      }
    }
  },
  "license": { "code": "Apache-2.0", "art": "CC0-1.0" }
}
```

PNG sizes follow `{file}-{size}.png`: `disc-idle-64.png`, `disc-idle-512.png`. Ship 32, 64, 128, 256 and 512 px; hosts never upscale. The L0 budget: ≤ 20 KB per still at ≤ 64 px, ≤ 100 KB at 512 px, SVG ≤ 128 KB; the set of the 8 core states ≤ 512 KB per format, mood and event stills extra within the per-still caps, and the whole L0 set ≤ 2 MB per format. An SVG may contain no script, event handler, external reference, `<foreignObject>` or SMIL animation. Add `integrity`, a Subresource Integrity hash per file.

## Adding motion

L1 adds one loop per core state in animated WebP or APNG. Frame 0 of every loop is the rest pose, the same picture as the L0 still; a host holds it under reduced motion. A loop lasts at most 5 s, then holds, is seamless where the last frame wraps to the first, and flashes at most 3 times per second. The L1 budget line, [specification](/spec/) §8.4: per loop ≤ 512 KiB (animated WebP or APNG) or ≤ 64 KB (Lottie subset); ≤ 12 state and mood clips (8 states, 3 moods, 1 spare) plus at most one clip per event; package ≤ 2 MB per format.

## Moods and events

Both are optional. The three core moods are `glad`, `curious` and `sheepish`; a mood shows only while the resolved state is `idle`, so a runtime state always wins. The two core events are `celebrate` and `greet`, one-shot gestures live for at most 3 s; `celebrate` resolves into the mood `glad`, `greet` into the current state. They are extra keys in `files`.

## Generators

A generator gives every name a face. Its `seed` block names the input, `name` or `id`, and the derivation, `sha256`; a raw agent id never reaches a renderer or a URL. Pre-rendered files are `urls` templates (`{hash}`, `{variant}`, `{mode}`, `{size}`) plus an `index` template, a per-avatar `index.json` with every file's `sha256`; a host fetches them through its own proxy, never the viewer's browser, and refuses a file the index does not list. For a DiceBear style, set `renderer.type` to `dicebear-definition/3` and let the converter in the [sample packages repository](https://github.com/144-Studio/avatarspec-packages) (`tools/convert/`) build the remix, stills, baked loops and samples from a style table under `styles/` and a remix under `inputs/`.

## Check it

Put the package in `packages/<name>/`. From the repository root, run `node conformance/run.mjs`, then `node tools/validate.mjs` for schema validation (after `npm ci`). The runner prints one line per check, `ok`, `FAIL`, `skip` or `note`, and exits 1 on any failure. A `note` is worth knowing but is not a failure: a manifest whose files are not beside it gets one, while a package under `packages/` must carry its files. What needs a renderer or a person, frame 0, seams and budgets, you run yourself against the [conformance suite](/conformance/) and record in a public implementation report.

## Licences

A package carries its own licence: the required `license` member gives `code` and `art` as SPDX ids, or `"TBD"`, with optional `url`, `marks` and a `permissions` block with restrictive defaults that hosts must not silently violate. The sample packages' code is Apache-2.0 and their art CC0 1.0. Credit the artist: a remix of a DiceBear style keeps the original artist in `meta.creator` and names the remixer in `upstream.remixer`, and generated SVGs carry `<metadata>` naming creator, source and licence.

## Publish it

Serve the folder from any `https:` origin with `avatar.json` at the root; hosts accept only `https:` and `data:` sources. Keep the URLs stable: a changed hash is a changed avatar. An agent names its package in its own manifest or card, or at `/.well-known/avatarspec.json` on its host. The [reference component](/docs/component/) loads packages only from its own origin; a host of your own follows the [host contract](/docs/hosts/). The sample packages live at [/packages/](/packages/); the [gallery](/gallery/) shows them at every size and mood.
