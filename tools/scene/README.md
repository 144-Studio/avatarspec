# Scene demo: tools and notes

The page itself is [`demo/scene/`](../../demo/scene/); this folder holds what builds and tests it, which the site does not publish.

A static page that replays a recorded stream in a shared room. Six made-up agents walk, face each other and run the [SCENE](../../SCENE.md) §6.2 handshake. Five bodies are cards (L0 or L1 packages with no body block) and one is an L2 sprite, the Toon adventurer. Under SCENE §6.3 a card skips the anchor step and plays the semantic `greet` at `t0`; the sprite walks to its anchor, reports `anchored` and plays its role clip. The recording holds a greet between two cards, a handoff from the sprite to a card, a shared celebration, a proposal nobody answers and a handoff aborted while the sprite walks; other walks are ordinary movement. Bodies are the repository's sample packages, drawn by [`<as-avatar>`](../../component/).

Serve the repository root, as for the gallery:

```sh
python3 -m http.server 8137
# then open http://localhost:8137/demo/scene/
```

The page runs under the gallery's strict Content Security Policy: no inline script or style, same-origin fetches only.

| File | What it is |
|---|---|
| `demo/scene/index.html`, `demo/scene/scene.css` | The page: the room, the replay controls and the event log |
| `demo/scene/scene.js` | DOM and canvas: places the bodies, draws floor, shadows, facing ticks, links and the beats |
| `demo/scene/scene-core.js` | The pure rules: parsing, interpolation ~100 ms behind (never extrapolating past 250 ms), facing with hysteresis, the observed handshake, role-clip fallbacks, the recording lint |
| `demo/scene/bodies.js` | One loader for every body. An L2 package with a TexturePacker or Aseprite atlas (SPEC §7.6) becomes a sprite in the room's canvas; anything else, or a sprite that fails a check, becomes a card |
| `demo/scene/recording.ndjson` | About 60 s of STREAM frames, one per line, with `scene.pose`, `scene.path` and `interaction.*` events |
| `tools/scene/record.mjs` | Writes the recording, deterministically, and checks its timing; `--check` compares with the committed file |
| `demo/scene/walker.js` | The visitor's own body: speed, walls and keeping clear of the others |
| `tools/scene/test/` | Tests for the pure parts: `node --test tools/scene/test/` |

## On the page

Cards are sample packages drawn by `<as-avatar>`: each plays its state loop and slides without a walk cycle (SCENE §5). The sprite is drawn from its atlas, with a walk cycle and its state as a chip. The tick on a shadow is that body's facing. Lines and bubbles annotate the handshake for this demo; "Show the handshake" switches them off to show only what a host draws. The page has no theme switch of its own: it follows `[data-theme]` on the document when the site sets one, else the system's colour scheme (`scene.css`), and never sets the attribute itself. In a narrow room the cards shrink to 48 px, the floor is inset at the sides and tilts up, so every body, tag and bubble stays inside.

## How it reads the stream

- **Everything is a function of replay time**, so scrubbing backwards shows what playing forwards shows. One-shot moments (semantic events, role clips at `t0`) fire only while playing forwards.
- **Motion.** A `scene.path` moves the body along its waypoints at `speed`. Poses are interpolated about 100 ms behind. The latest of the two wins (SCENE §4). The recording uses both: path mode for most walks, poses at 10 Hz for one walk.
- **Facing.** A pose's own `facing` wins. Otherwise facing comes from velocity, snapped to 8 sectors with 12° of hysteresis, and held at rest. A card shows it as a tick on its shadow.
- **Producer times** (`deadline`, `readyAt`, `t0`) are read relative to their frame's `time`, never against the page's clock (STREAM §4).
- **The handshake** is observed from the frames and the clock, strictly: a message out of order, from the wrong party or repeated refuses the interaction, and nothing moves it on after that. `started` counts only from the initiator, once, after every participant is anchored. A participant without a body counts as anchored where it stands at acceptance (SCENE §6.3). A proposal with no answer by its deadline is a decline; a body not anchored 5 s after acceptance runs where it stands. These derived beats show in the event log as observer lines.
- **Cards have no body**, so at `t0` each plays the semantic `greet`: the component's standard host move, one bob (SPEC §8.2, SCENE §6.3).
- **The overlay.** Lines and bubbles annotate the handshake for this demo. A host's observers draw only the bodies, and for bodiless participants nothing beyond the greet; "Show the handshake" switches the annotation off.
- **Reduced motion** sets every card to `motion="off"`, moves bodies cell by cell, snaps the facing tick and skips the bob; the beat glyphs still show.
- **The visitor:** a seventh body, tagged "You", that is not in the recording. WASD, the arrow keys or a tap in the room move it, Shift runs, and E or the button waves; the nearest agent within 2.5 m waves back. It moves on the page's own clock, so it can walk while the recording is paused (`demo/scene/walker.js`, `demo/steer.js`). Under reduced motion it goes cell by cell, like everybody else.
- **Keys:** in the room, Space plays and pauses. On the controls, the arrow keys scrub 1 s (Shift: 5 s). A polite live region announces beats while playing, never every frame.

## Untrusted input

The page treats the recording as untrusted. Every frame is checked against the STREAM and SCENE shapes (`frameProblem` in `demo/scene/scene-core.js`); a recording with any invalid frame, or one that fails the timing lint, is refused whole. Recordings are capped at 2 MB, 20,000 frames and 600 s, and a frame whose time runs backwards refuses it. Package URLs are taken only in the form `https://avatarspec.org/packages/<name>/avatar.json` and mapped onto the site's own `packages/` folder; nothing else is fetched. Every name and line of text is shown with `textContent`, stripped of control and bidi characters and capped in length.

## Sprites

`demo/scene/bodies.js` draws an L2 sprite from `body.atlas`. A TexturePacker atlas is checked by `demo/sprite/atlas.js`, which the L2 sprite demo uses too, against the members, types and limits of `demo/sprite/atlas.schema.json`. Atlas files must carry a sha256 integrity hash in the manifest; atlas images are PNG only, with the size read from the header before decoding; and a body with more than 24 clips or a run threshold over 10 m/s is shown as a card. Aseprite JSON is accepted too.

A direction row is an animation named `<name>-<dir>` or `<name>_<dir>` if the atlas has one; otherwise the clip's frames are split into equal runs, one per facing in `order`. `mirror: "horizontal"` reuses the mirror image for a missing side, so the Toon adventurer (`directions: 2`, `order: ["e"]`) faces west by flipping its east row. Role clips play once and hold their last frame; a handoff falls back to the greet pair (SCENE §5). The sprite's state shows as a chip with the host's badge glyph (SPEC §8.2).

The sprite agent uses the L2 sprite package in `packages/toon-adventurer/`. If a package fails to load, the page draws that agent as the component's fallback card. The handshake still follows the stream: whether a participant has a body comes from the package level the snapshot declares, never from what the page managed to draw.
