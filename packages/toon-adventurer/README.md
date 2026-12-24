# Toon Adventurer: an L2 sprite package

An Avatar Spec 0.1 **instance** package at **L2 (embodied 2D)**. It is one sprite character that walks left and right and acts out the eight core states, `glad` and a greet. It also carries the L0 stills and L1 loops that lower hosts need (SPEC.md §6.2).

The art is **Kenney's Toon Characters 1, Female adventurer**, CC0 1.0. It is used as Kenney drew it: same poses, same palette. Provenance and hashes are in [`LICENCES.md`](LICENCES.md). The manifest's `upstream` and `license` members record the same facts.

## What is in the folder

| Path | What it is |
|---|---|
| `avatar.json` | The manifest: `levels` L0, L1 and L2, a label per state, `display.minPx: 48`, `body`, and `integrity` for every file |
| `body/sheet.png` | The atlas: Kenney's HD sheet with 45 poses at 192×256, on a 1728×1280 sheet. Re-encoded losslessly |
| `body/sheet.json` | The atlas data in TexturePacker JSON (array) form, with an `animations` map: animation name → ordered frame names. It validates against [`demo/sprite/atlas.schema.json`](../../demo/sprite/atlas.schema.json) |
| `l0/<mode>.png`, `l0/<mode>-{64,128,512}.png` | The L0 stills. Each is the mode's pose, centred and standing on the bottom edge of a transparent square. `<mode>.png` is the native 256 px square |
| `l1/<mode>.webp`, `l1/<mode>.apng` | The L1 loops, 512 px. They are baked from the same animations the body plays |
| `checks.json` | The report of the build's checks |

## The body

`body.directions` is 2, `order` is `["e"]` and `mirror` is `horizontal`. The art faces east, and a host flips it for west. `order` lists only the facings the atlas has rows for, so the mirrored west facing is not in it. Every animation plays at `body.fps` (8 steps a second). A frame listed twice is held for two steps.

| Clip | Animation | Frames (Kenney pose names) |
|---|---|---|
| `locomotion.idle`, `idle` | `idle` | idle |
| `locomotion.walk` | `walk` | walk0–walk7 |
| `locomotion.run` | `run` | run0–run2 |
| `listening` | `listen` | behindBack |
| `thinking` | `think` | think |
| `working` | `work` | interact, then switch0/switch1 twice |
| `speaking` | `talk` | talk and idle, 250 ms each |
| `needs-you` | `call` | hang (one arm raised) and idle, 500 ms each |
| `error` | `flinch` | hit |
| `offline` | `away` | back (turned away), held |
| `glad` | `cheer` | cheer1 |
| `interact.greet.initiator`, `.responder` | `greet` | idle, cheer0, cheer1, cheer0, cheer1, idle |

`needs-you`, `error` and `offline` are told apart by pose. The package draws no attention marks, so a host adds its standard badge (SPEC.md §8.2). Host moves (`tilt` on thinking, `bob` on glad and greet) are the host's job and are not baked in.

## L0 and L1

Each still is the first frame of its mode's animation. Each loop starts on that frame, so frame 0 is the rest pose and equals the still pixel for pixel. Poses held alone loop as one frame. Stills and loop frames are reduced once to a 256-colour palette, with no dither, so the L0 set fits its 512 KB budget and the loops share the stills' exact pixels. The figure is 192×256 inside a square, so it does not read below 48 px. The package declares `display.minPx: 48`, and below that a host shows its badge.

## Notes on the manifest

These follow the core lead's answers for 0.1; the specification text catches up in a 0.1.1 editorial patch.

- **`assets.L0.files` names a file that exists**, `l0/<mode>.png`, the native 256 px still. It may be any size; hosts SHOULD prefer the `{file}-{size}.png` files that `sizes` lists.
- **One loop, two formats.** `assets.L1.files` names the `.webp`; for each entry in `formats` the file is the sibling with that extension, so `l1/<mode>.apng` is the same loop in APNG. An array would mean seeded candidates, not formats.
- **Top-level `upstream`** records the art's source for an instance package, in the same shape as a generator's `renderer.upstream`.

## Rebuilding

```sh
# Kenney's pack, unzipped anywhere; pass the character's Tilesheet folder
node tools/sprite/build.mjs --src "<pack>/Female adventurer/Tilesheet" --zip <pack>.zip --deps <folder with sharp, upng-js, ajv>
```

[`tools/sprite/kenney-xml-to-atlas.mjs`](../../tools/sprite/kenney-xml-to-atlas.mjs) turns Kenney's XML into the TexturePacker JSON. It has no dependencies and also runs on its own. The animations and clips come from [`tools/sprite/inputs/toon-adventurer.clips.json`](../../tools/sprite/inputs/toon-adventurer.clips.json). The build is deterministic: the same pack gives the same bytes. It refuses to run unless the HD sheet and XML match their pinned sha256 (and the zip, when `--zip` is given).

## Licence and provenance

| | |
|---|---|
| Pack | Toon Characters 1, by Kenney (www.kenney.nl), created 2019-09-26 |
| Page | https://kenney.nl/assets/toon-characters-1 |
| File used | https://opengameart.org/sites/default/files/kenney_toonCharacters1.zip, from the OpenGameArt mirror at https://opengameart.org/content/toon-characters-1. Kenney uploaded it there, and the licence field there says CC0 |
| zip sha256 | `54e585338e05bb4662da78a1b19283a3dda1f90dbe527353b65a4bb88b5f6297` |
| Licence | CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/ |

The pack's `License.txt`, at the root of the zip, reads:

```
Toon Characters Pack 1

Created/distributed by Kenney (www.kenney.nl)
Creation date: 26-09-2019

License: (Creative Commons Zero, CC0)
http://creativecommons.org/publicdomain/zero/1.0/

This content is free to use in personal, educational and commercial projects.
Support us by crediting Kenney or www.kenney.nl (this is not mandatory)
```

Hashes of each file taken from the pack are in [`LICENCES.md`](LICENCES.md).

Art: Kenney (www.kenney.nl), CC0 1.0. Manifest, atlas data and tools: Apache-2.0.
