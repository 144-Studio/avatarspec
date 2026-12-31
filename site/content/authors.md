# Make an avatar

An avatar is a folder: your art, and `avatar.json`, which describes it.

Start with a picture for each state. Add movement, moods or 3D later.

The short version:

1. Get the tool, one file that needs Node 22 or newer, and start a folder:

   ```sh
   curl -O https://avatarspec.org/cli/avatar-0.1.1.mjs
   node avatar-0.1.1.mjs new my-avatar
   ```

2. Draw over its [eight SVGs](#draw-the-eight-states), one for each thing an agent can be doing. Set the name and license in `avatar.json`.
3. Make the PNGs and hashes, and check the result:

   ```sh
   node avatar-0.1.1.mjs build my-avatar
   ```

   `build` needs `rsvg-convert`. On a Mac with Homebrew: `brew install librsvg`. On Debian or Ubuntu: `sudo apt install librsvg2-bin`.

4. Look at every state, small and large, on light and dark:

   ```sh
   node avatar-0.1.1.mjs preview my-avatar
   ```

**Working with a coding agent?** Give it the [`make-an-avatar` skill](https://github.com/144-Studio/avatarspec/tree/avatar-tool-v0.1.1/skills/make-an-avatar). It teaches these steps and carries its own copy of the tool:

```sh
npx skills add '144-Studio/avatarspec#avatar-tool-v0.1.1' -s make-an-avatar
```

[`skills`](https://github.com/vercel-labs/skills) is another project’s installer. It tells skills.sh, its directory, which skill was installed, for which agents, and which agent ran it. It also asks skills.sh whether the skill has known security warnings. To switch both off on macOS or Linux, put `DISABLE_TELEMETRY=1` in front of the command.

You can also do each step by hand. The rest of this page says how.

## What a package is

We call the folder a *package* and `avatar.json` its *manifest*. Paths inside it are relative.

The [schema](../../schema/0.1/avatar.json) checks it, and [§7 of the spec](../../SPEC.md#7-the-avatar-package) has every rule. For a still avatar, this page is enough.

An *instance* is one avatar. A *generator* makes a face for any name. It needs `seed`, plus `renderer` or `urls`.

There are four *levels*:

- L0, Still: one picture per state.
- L1, Animated: adds a loop per state.
- L2, Embodied 2D: adds a body that turns and walks.
- L3, Rigged 3D: adds a 3D model with a skeleton (glTF 2.0).

Every package must include L0.

## Draw the eight states

| State | What it means |
|---|---|
| `idle` | Nothing right now. It’s ready for you |
| `listening` | Taking something in: you’re typing or talking to it |
| `thinking` | Working out an answer, with nothing to show yet |
| `working` | Using tools, or busy with a long task |
| `speaking` | Giving its answer, in text or out loud |
| `needs-you` | Stopped until a person answers, approves or chooses |
| `error` | Its last turn failed |
| `offline` | It can’t run right now. This doesn’t mean “quiet for a while” |

Some advice for the drawings:

- **Make each state look different,** and not by color alone. Change the eyes, the mouth or a hand, or add a mark. No tool can judge this for you.
- **Keep the head in the same place and at the same size.** Otherwise the avatar jumps when its state changes.
- **Draw for small sizes.** Look at each picture at 24 px and at 16 px. If your states only read when larger, say so: `"display": { "minPx": 48, "below": "badge" }` tells apps to show their own badge below 48 px.
- **Keep the bottom-right corner free,** about a third of the width and height. Apps put their badge there, and it covers more at small sizes. Put your own marks, such as a `?`, in the upper half.
- **Use a square canvas, and keep the face near the middle.** Apps may crop the picture to a circle, or tilt it a little for `thinking` (`<as-avatar>` turns it 3°).

## The smallest package

L0 is one still for each of the eight states. Make a PNG at 64 px and at 512 px. SVG is optional beside it. `label` is what an app reads out, with `{name}` for the agent’s name. This is adapted from the `minimal-l0` [sample package](https://github.com/144-Studio/avatarspec-packages/tree/main/minimal-l0):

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

**The files.** `files` names one file for each state. Each PNG takes that name and its size, `{file}-{size}.png`: `disc-idle.svg` goes with `disc-idle-64.png` and `disc-idle-512.png`.

**If you only have PNGs.** Each state then needs three files: `idle-64.png` and `idle-512.png`, which are both required, and `idle.png`, a copy of the 512 px one. `files` names the copy, and so on for all eight states:

```json
"L0": {
  "formats": ["image/png"], "sizes": { "image/png": [64, 512] },
  "files": { "idle": "idle.png", "listening": "listening.png" }
}
```

Version 0.1 needs the copy because every name in `files` must be a real file. The copy counts toward the size limits below. If it takes the set over 512 KB, copy the 64 px picture instead.

**The sizes.** 64 and 512 px are the two to start with. Adding 32, 128 and 256 px gives sharper results, because apps take the next size up and never enlarge a picture. Make a file for every size you list in `sizes`.

**The `id`.** Any address or URN that stays the same for good. If you’ll publish the avatar, use the `https:` address of its `avatar.json`. If not, `urn:uuid:` and a new random UUID works. `urn:avatarspec:example:` is for our samples.

The size limits for L0:

| What | Limit |
|---|---|
| A still at 64 px or less | ≤ 20 KB |
| A still at 512 px | ≤ 100 KB |
| An SVG | ≤ 128 KB |
| The set of the 8 core states, per format | ≤ 512 KB |
| The whole L0 set, per format | ≤ 2 MB |

Mood and event stills are extra to the set of 8, within the limits for one still.

An SVG may contain no script, event handler, external reference, `<foreignObject>` or SMIL animation.

**The hashes.** Add `integrity`, with a hash for every file except `avatar.json`. Make them last, because any change to a file changes its hash:

```json
"integrity": { "disc-idle-64.png": "sha256-QShSweOQcrrNtSC54eWCVNdEAQSu0/nAWj5mfF/HTLY=" }
```

`build` writes them for you. By hand, this prints one, to go after `sha256-`:

```sh
openssl dgst -sha256 -binary disc-idle-64.png | openssl base64 -A
```

## Keep it recognizable

People find an agent by its face, so keep something that says who it is in every state: the outline, the colors or the eyes. If thinking turns the whole character into three dots, nobody can tell whose dots they are. Put the dots beside the character instead.

## Adding motion

L1 adds one loop per core state in animated WebP or APNG. Frame 0 of every loop is that state’s rest pose, the same pose as its L0 still; a host holds it under reduced motion. One pass of a loop lasts at most 5 seconds. The loop repeats until the state changes, though an app may stop it sooner and hold a still picture. The last frame must run smoothly into the first. Allow at most 3 flashes per second, counting across the point where the loop starts again. The L1 budget line, [specification](../../SPEC.md) §8.4: per loop ≤ 512 KiB (animated WebP or APNG) or ≤ 64 KB (Lottie subset); ≤ 12 state and mood clips (8 states, 3 moods, 1 spare) plus at most one clip per event; package ≤ 2 MB per format.

## Moods and events

Both are optional.

A *mood* (`glad`, `curious`, `sheepish`) shows only while the agent is idle.

An *event* (`celebrate`, `greet`) is a gesture of up to 3 seconds. After `celebrate` the avatar is `glad`; after `greet` it goes back to its state.

Add them as extra keys in `files`.

## Generators

A generator gives every name its own face. Its `seed` block says what to start from (`name` or `id`) and how to scramble it (`sha256`). A raw agent id never reaches a renderer or a URL. Pre-rendered files are `urls` templates (`{hash}`, `{variant}`, `{mode}`, `{size}`) plus an `index` template, a per-avatar `index.json` with every file's `sha256`; a host fetches them through its own proxy, never the viewer's browser, and refuses a file the index does not list.

For a DiceBear style, set `renderer.type` to `dicebear-definition/3` and let the converter in the [sample packages repository](https://github.com/144-Studio/avatarspec-packages) (`tools/convert/`) build the remix, stills, baked loops and samples from a style table under `styles/` and a remix under `inputs/`.

Some apps won’t run your code, and some can’t draw your style. Give them a picture to show instead. Ready-made files (`urls`) do this if each avatar’s `index.json` lists an `idle` still. Otherwise, add one `idle` still under `assets.L0`, as in the smallest package above. It can be generic, such as your style’s logo or a plain character, because the app shows the agent’s name with it.

## Check it

`build` checks the avatar when it’s done. To only check, which changes nothing:

```sh
node avatar-0.1.1.mjs check my-avatar
```

`my-avatar` is the folder with your `avatar.json`. In a copy of [the repository](https://github.com/144-Studio/avatarspec), the same file is `cli/avatar.mjs`.

A *problem* breaks a rule. Each one says what to try. A *warning* is worth fixing, but your avatar conforms without it. Add `--json` to read the result with a program. The [tool’s page](../../cli/README.md) has the details.

**Passing isn’t the whole job.** The checks can’t tell whether `thinking` looks like thinking, or whether two different pictures look too much alike. Run `preview`, and look at every state. To see your avatar in a web page, follow [Get started](getting-started.md) with your folder in place of the sample.

Smooth loops need your own eyes too. The [conformance suite](../../conformance/README.md) lists everything a person has to check.

## Licenses

A package carries its own license: the required `license` member gives `code` and `art` as SPDX ids, or `"TBD"`, with optional `url`, `marks` and a `permissions` block with restrictive defaults that hosts must not silently violate. The sample packages' code is Apache-2.0 and their art CC0 1.0. Credit the artist: a remix of a DiceBear style keeps the original artist in `meta.creator` and names the remixer in `upstream.remixer`, and generated SVGs carry `<metadata>` naming creator, source and license.

## Publish it

Serve the folder from any `https:` origin with `avatar.json` at the root; hosts accept only `https:` and `data:` sources. Keep the URLs stable: a changed hash is a changed avatar.

To show it:

- **In your own web page:** use [`<as-avatar>`](../../component/README.md). It loads packages only from the page’s own site, so put the folder there.
- **In your own app:** follow the [host contract](../../SPEC.md#8-the-host-contract).
- **In someone else’s app:** give the app your `avatar.json` address, if it has a setting for that. The spec also lets an agent name its avatar in its own manifest or card, or in a [discovery file](../../registry/well-known.md) at `/.well-known/avatarspec.json`. This is a draft, so ask whether the app reads either one.

The [gallery](https://avatarspec.org/gallery/) shows this project’s own samples. It has no way to submit an avatar yet.
