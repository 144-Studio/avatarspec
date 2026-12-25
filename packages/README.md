# Sample packages

Four Avatar Spec 0.1 packages, built by the converter in [`../tools/convert/`](../tools/convert/) and checked against the specification's conformance rules on every build. Code and manifests are Apache-2.0; the art is CC0 1.0.

| Package | Kind | Levels | Sizes | What it shows |
|---|---|---|---|---|
| [`moods-states/`](moods-states/) | generator, `dicebear-definition/3` | L0, L1 | every size | DiceBear's Moods style with the eight core states and three moods |
| [`lorelei-states/`](lorelei-states/) | generator, `dicebear-definition/3` | L0, L1 | 48 px and up (`display.minPx`) | DiceBear's Lorelei style, the same way |
| [`open-peeps-states/`](open-peeps-states/) | generator, `dicebear-definition/3` | L0, L1 | 48 px and up (`display.minPx`) | DiceBear's Open Peeps style, the same way |
| [`minimal-l0/`](minimal-l0/) | instance | L0 | every size | The smallest complete package: a hand-drawn disc face |
| [`toon-adventurer/`](toon-adventurer/) | instance | L0, L1, L2 | 48 px and up (`display.minPx`) | An embodied 2D sprite: Kenney's Toon Characters adventurer with a TexturePacker atlas, walking, the eight core states as body clips, and a greet |

Each package folder holds an `avatar.json` and a `checks.json`, the report of the checks it passed when it was built.

## The three generator packages

A DiceBear style gives every seed a face but knows nothing about state. These packages add states the way SPEC.md §7.3 describes, without a new algorithm:

- **`<style>-states.definition.json`** is a remix of the upstream style at DiceBear 11.2.1. It only adds: a `mark` component at `probability: 0` whose variants (`question`, `bang`, `dots`, `cross`, `zzz`) are all `weight: 0`, and part timelines (`blink`, `talk`) that emit nothing until their `<name>Animation` switch is on. The original artist stays in `meta.creator`, so the SVG `<metadata>` keeps crediting them.
- **`<style>-states.options.json`** is the options descriptor the DiceBear core builds for the remix. `renderer.options` and every `renderer.expressions[state]` validate against it.
- **`renderer.expressions`** maps each state and mood to a DiceBear options object that pins only the style's expression parts (`renderer.expressionParts`). Rendering state S is `new Avatar(definition, { seed, ...options, ...expressions[S] })` on a vanilla core.
- **`samples/`** holds eight sample avatars, one folder per avatar named by the seed hash (`sha256` of the name, as `seed` declares). The names are `scout`, `nova`, `echo`, `moss`, `pip`, `quill`, `juniper` and `atlas`. For each state and mood a folder has:
  - `<mode>.svg`, the L0 still (animation off);
  - `<mode>-64.png` and `<mode>-512.png`, the L0 PNGs;
  - `<mode>-512.webp` and `<mode>-512.apng`, the baked L1 loops.

  `index.json` in each folder lists every file with its `sha256`, as `urls.index` requires. `samples/index.json` lists the avatars and the hash of each index. The manifest's `integrity` covers the definition, the descriptor and every index, and the indexes cover every sample file.

How the loops are baked: each loop runs 4 s at 24 fps (`renderer.bake`), and identical frames are merged into one longer frame. Frame 0 is the state's rest pose: the converter checks that the baked frame 0 is byte-equal to the still SVG, and that it matches the 512 px L0 PNG pixel for pixel. A blink on a 6.5 s clock is placed at the end of the 4 s loop, so the loop stays seamless and frame 0 stays at rest. `speaking` alternates the `talkFrames` variants every 125 ms (4 Hz) in place of the live `talk` timeline. A state with no part timeline holds one frame. Whole-tile moves (`tilt`, `bob` and the other `renderer.hostMotion` entries) are the host's job and are not baked in.

Moods reads at every size. Lorelei and Open Peeps tell only four of the eight states apart at 24 px, by their marks, so they declare `display.minPx: 48` and ship as large-size only. Open Peeps draws its eyes and mouth as a single `expression` part. So it has no blink, and its eyes change with each talk frame.

## The minimal L0 package

`minimal-l0/` is the floor of the specification: an `instance` with one still per core state and mood. Each still ships as SVG and as PNG at 64, 128 and 512 px, with a label per state and an `integrity` entry for every file. The faces are drawn by hand in [`../tools/convert/inputs/minimal-l0/make.mjs`](../tools/convert/inputs/minimal-l0/make.mjs). Marks carry `thinking`, `needs-you`, `error` and `offline`, so no state is told by colour alone.

## The L2 sprite package

`toon-adventurer/` is the L2 (embodied 2D) sample: one sprite atlas, a `body` block (SPEC.md §7.6) and, under it, the L0 stills and L1 loops lower hosts need, all cut from the same frames. It is built by [`../tools/sprite/build.mjs`](../tools/sprite/build.mjs), not the converter. Its own [README](toon-adventurer/README.md) maps each clip to its frames, and its `checks.json` lists its checks.

## What the converter checks

The converter writes every result into `checks.json`. A build exits non-zero if any check fails.

| Check | Rule |
|---|---|
| `rule-a` | With animation off, `idle` is byte-identical to the upstream style at the pinned version for 1,000 seeds, `<metadata>` excluded (§7.3 a) |
| `rule-a-frame0` | With animation on, every animated wrapper sits at the rest transform at t = 0 with fill `none`. With its `<style>` and wrappers removed, each animated render is byte-equal to its still (100 seeds) |
| `rule-b`, `rule-b-names` | Between states only the expression parts change in the resolved record (1,000 seeds). Expressions name only those parts' variants, the state-only part's probability and animation switches |
| `rule-c`, `rule-d` | No `tags`. No pinned variant `hides` an identity part. No colour group is set |
| `rule-e`, `timelines` | The remix adds only probability-0 components, weight-0 variants and part timelines. Each timeline is named, has its switch, starts at the rest transform and has fill `none` |
| `descriptor`, `marks-talk` | Options validate against the descriptor. `attentionMarks` and `talkFrames` name real variants. `talkFrames.open` is the `speaking` still |
| `svg-definition`, `svg-output` | §7.4: no script, event handler, external reference (including `@import` and non-fragment `url()`), `<foreignObject>` or SMIL, in any definition fragment or generated SVG |
| `l1-frame0`, `l1-loops` | Frame 0 of every WebP and APNG loop equals the L0 still. Loops are ≤ 5 s and seamless, and states with motion stay animated |
| `budget` | §8.4: ≤ 20 KB per still at ≤ 64 px, ≤ 100 KB at 512 px, SVG ≤ 128 KB, L0 set ≤ 512 KB, loop ≤ 512 KiB, L1 set ≤ 2 MB |
| `schema`, `paths`, `integrity`, `json` | `avatar.json` validates against `schema/0.1/avatar.json`. Every path is relative and safe (§7.1) and exists. Every integrity hash matches. Every JSON file parses |

## Rebuilding

The converter needs Node.js 20 or later and pinned dependencies: DiceBear core and styles 11.2.1, `@resvg/resvg-js` to rasterise, `sharp` for animated WebP, `upng-js` for APNG, and `ajv` to validate the schema.

```sh
cd tools/convert
npm install --ignore-scripts      # exact versions are pinned in package.json
node convert.mjs --all            # rebuilds all four packages and runs every check
node convert.mjs moods            # or one style: moods, lorelei, open-peeps, minimal-l0
node convert.mjs --all --seeds 100   # a quicker run of rules a and b
```

`--deps <dir>` points the converter at a different folder whose `node_modules` holds the same dependencies. Builds are deterministic: the same inputs give byte-identical packages.

To convert another DiceBear style, add `tools/convert/styles/<style>.json` (the state table, `attentionMarks`, `talkFrames`, `hostMotion`, `display` and `bake`) and its remix under `tools/convert/inputs/`, then run `node convert.mjs <style>`.
