# A side-scrolling game

![Pocket standing on the grass with a "needs you" label over its head and a badge at its feet](screenshot.png)

A small level you play in the browser. Pocket has five letters to find and a mailbox to reach. You move its body with
the keyboard or with buttons on a phone, and its agent does something else at the same time: both show.

It is an example of the `body` block of Avatar Spec 0.1 ([SPEC §7.6](../../SPEC.md)) in a game that moves sideways,
and of what a game does for movement the spec has no name for.

## Play it

There is no build step. Serve the whole repository root as static files, as for the other demos
([`../README.md`](../README.md)), and open `demo/platformer/`:

```
python3 -m http.server 8137
# then open http://localhost:8137/demo/platformer/
```

| | |
|---|---|
| Walk | `A` `D` or the left and right arrows |
| Run | hold `Shift` |
| Jump | `W`, the up arrow or `Space`; hold it to jump higher |
| What the agent is doing | `1` to `8`, or the choices under the game |

The keys work while the game has the keyboard focus: click it, or reach it with `Tab`. `Esc` gives them back to the page.
On a touch screen the game shows its own buttons. Under reduced motion, which the page takes from your system and lets you switch, each clip shows
its first picture only and the view moves a screen at a time.

## What is in the folder

| | |
|---|---|
| `game.js` | The rules: a level of tiles, 60 steps a second, walk, run, jump, fall, land. No drawing and no browser. |
| `pose.js` | Which clip the game asks the package for, from how the body moves and what the agent is doing. |
| `replay.js` | Plays a recording of keys and names the frame shown at each step. |
| `render.js`, `main.js`, `package.js` | The page: drawing, keys and touch, loading a package and checking its hashes. Left, right and run come from the demos' shared [`../steer.js`](../steer.js); jump is the game's own, because it must know how long the key is held. |
| `level.js` | The level, as rows of text. |
| `recording.json` | Ten seconds of keys and the picture the character must show at 17 moments. |
| `still.webp` | The game's picture on the site's Worlds page. |
| `characters/pocket/` | Pocket: one set of frames facing right, mirrored to face left. |
| `characters/pocket-courier/` | Pocket with a satchel on one hip: left and right are drawn apart. |

Each character is a whole Avatar Spec package: `avatar.json`, a sprite sheet with its atlas (`body/sheet.png`,
`body/sheet.json`), a still picture for each state for a host that draws no body (`l0/`), short loops (`l1/`), and
`LICENCES.md`. The art is CC0-1.0 and was drawn for this example by `tools/platformer/draw.mjs`.

## What is Avatar Spec here, and what is the game's own

**In Avatar Spec 0.1.** The `body` block with `locomotion.idle`, `locomotion.walk` and `locomotion.run`, one clip for
each of the eight states, `directions`, `order`, `mirror`, `fps` and the atlas. The label and the badge over the
character are the host's ([SPEC §8.2](../../SPEC.md)).

**The game's own.** A jump is not in 0.1. The game asks the package for three clips under names of its own. The names
follow the pattern [SPEC §5](../../SPEC.md) uses for extensions, and the 0.1 schema accepts them as clip names. What
they mean is this example's own:

```
org.avatarspec.examples:jump
org.avatarspec.examples:fall
org.avatarspec.examples:land
```

A package that has none of them is still played: in the air the character stands in its `locomotion.idle` picture and
landing is skipped. Tick "Take away the jump pictures" on the page to see it. These three names are this example's.
They are a proposal for a later version of the spec, not part of 0.1.

**Left and right.** Pocket's atlas has one animation for each clip (`walk`) and `mirror` is `"horizontal"`, so the game
flips the picture to face left. The courier's atlas has each animation once for each way it can face (`walk-e`,
`walk-w`) and `mirror` is `"none"`, because a flipped satchel would change hips. The facing follows sideways travel;
going straight up or down never turns the character round.

**Timing.** The clock is the game's: 60 steps a second. Pictures change 12 times a second, from `fps`. A picture that
must last longer is listed more than once in its animation.

**Movement and the agent's state are two things.** While the body moves, the moving clip plays and the state shows as
the label and the badge. When it stands still, the state's own clip plays.

| The body | The clip asked for |
|---|---|
| Going up | `org.avatarspec.examples:jump`, else `locomotion.idle` held |
| Coming down | `org.avatarspec.examples:fall`, else `locomotion.idle` held |
| Just landed | `org.avatarspec.examples:land` for 10 steps, else skipped |
| Moving faster than 2.5 m/s (or `runThreshold`) | `locomotion.run`, else `locomotion.walk` |
| Moving | `locomotion.walk` |
| Standing | the state's clip, else `idle`, else `locomotion.idle` |

## The recording

`recording.json` holds the keys held from each step to the next, the agent's state over time, and for each of 17
moments where the character must be and which clip and frame it must show: for both packages, for Pocket without the
jump clips, and for Pocket under reduced motion. The rules use whole steps and no clock, so the same keys give the same
game on every machine. "Play the recording" on the page plays it and ticks each moment off; the tests play it without
a browser. Another host can play the same file against its own code and compare.

## Changing it

```
node tools/platformer/draw.mjs       # draws both packages again, with new hashes
node tools/platformer/record.mjs     # plays the keys and writes recording.json
node --test tools/platformer/test/*.test.mjs
```

The tests fail if the pictures in the repository are not the ones `draw.mjs` draws, or if `recording.json` is not what
the game plays now. Read the difference before you keep it.

## Licence

Code: Apache-2.0, like the rest of the repository. Art: CC0-1.0; see `characters/pocket/LICENCES.md`.
