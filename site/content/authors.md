# Make an avatar

An avatar is a folder: your art, and `avatar.json`, which describes it.

Start with a picture for each state. Add movement, moods or 3D later.

## What a package is

We call the folder a *package* and `avatar.json` its *manifest*. Paths inside it are relative.

The [schema](/schema/0.1) checks it, and [§7 of the spec](/spec/#7-the-avatar-package) has every rule.

An *instance* is one avatar. A *generator* makes a face for any name. It needs `seed`, plus `renderer` or `urls`.

There are four *levels*:

- L0, Still: one picture per state.
- L1, Animated: adds a loop per state.
- L2, Embodied 2D: adds a body that turns and walks.
- L3, Rigged 3D: adds a 3D model with a skeleton (glTF 2.0).

Every package must include L0.

## The smallest package

L0 is a still per core state, `idle`, `listening`, `thinking`, `working`, `speaking`, `needs-you`, `error` and `offline`: PNG at 64 and 512 px, SVG optional beside it. `label` is what a host reads out, with `{name}` for the agent's name. This is adapted from the `minimal-l0` [sample package](/gallery/):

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

Name each PNG `{file}-{size}.png`, such as `disc-idle-64.png`. Ship 32, 64, 128, 256 and 512 px, because apps never enlarge them.

The size limits for L0:

| What | Limit |
|---|---|
| A still at 64 px or less | ≤ 20 KB |
| A still at 512 px | ≤ 100 KB |
| An SVG | ≤ 128 KB |
| The set of the 8 core states, per format | ≤ 512 KB |
| The whole L0 set, per format | ≤ 2 MB |

Mood and event stills are extra to the set of 8, within the limits for one still.

An SVG may contain no script, event handler, external reference, `<foreignObject>` or SMIL animation. Add `integrity`, a Subresource Integrity hash per file.

## Adding motion

L1 adds one loop per core state in animated WebP or APNG. Frame 0 of every loop is the rest pose, the same picture as the L0 still; a host holds it under reduced motion. A loop lasts at most 5 s, then holds, is seamless where the last frame wraps to the first, and flashes at most 3 times per second. The L1 budget line, [specification](/spec/) §8.4: per loop ≤ 512 KiB (animated WebP or APNG) or ≤ 64 KB (Lottie subset); ≤ 12 state and mood clips (8 states, 3 moods, 1 spare) plus at most one clip per event; package ≤ 2 MB per format.

## Moods and events

Both are optional.

A *mood* (`glad`, `curious`, `sheepish`) shows only while the agent is idle.

An *event* (`celebrate`, `greet`) is a gesture of up to 3 seconds. After `celebrate` the avatar is `glad`; after `greet` it goes back to its state.

Add them as extra keys in `files`.

## Generators

A generator gives every name its own face. Its `seed` block says what to start from (`name` or `id`) and how to scramble it (`sha256`). A raw agent id never reaches a renderer or a URL. Pre-rendered files are `urls` templates (`{hash}`, `{variant}`, `{mode}`, `{size}`) plus an `index` template, a per-avatar `index.json` with every file's `sha256`; a host fetches them through its own proxy, never the viewer's browser, and refuses a file the index does not list.

For a DiceBear style, set `renderer.type` to `dicebear-definition/3` and let the converter in the [sample packages repository](https://github.com/144-Studio/avatarspec-packages) (`tools/convert/`) build the remix, stills, baked loops and samples from a style table under `styles/` and a remix under `inputs/`.

## Check it

Put your package in `packages/<name>/`. From the repository root, run `npm ci`, then:

```sh
node conformance/run.mjs
node tools/validate.mjs
```

Each check prints `ok`, `FAIL`, `skip` or `note`. A note isn’t a failure.

Some things need your own eyes, such as smooth loops. Check those against the [conformance suite](/conformance/) and record them in a public report.

## Licenses

A package carries its own license: the required `license` member gives `code` and `art` as SPDX ids, or `"TBD"`, with optional `url`, `marks` and a `permissions` block with restrictive defaults that hosts must not silently violate. The sample packages' code is Apache-2.0 and their art CC0 1.0. Credit the artist: a remix of a DiceBear style keeps the original artist in `meta.creator` and names the remixer in `upstream.remixer`, and generated SVGs carry `<metadata>` naming creator, source and license.

## Publish it

Serve the folder from any `https:` origin with `avatar.json` at the root; hosts accept only `https:` and `data:` sources. Keep the URLs stable: a changed hash is a changed avatar. An agent names its package in its own manifest or card, or at `/.well-known/avatarspec.json` on its host. The [reference component](/docs/component/) loads packages only from its own origin; a host of your own follows the [host contract](/docs/hosts/). The [gallery](/gallery/) shows the sample packages.
