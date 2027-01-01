# Gallery demo

A static page that shows the packages in [`../packages/`](../packages/) through the [`<as-avatar>`](../component/) web component: every core state and mood, for a few sample seeds, with controls for state, mood and reduced motion. Dark follows the system, or `data-theme` on the document when the site sets it. It is also the source of the gallery on the Avatar Spec site.

There is no build step. The page loads `../component/as-avatar.js` and `../packages/*/avatar.json` by relative URL, so serve the whole repository root, not this folder. `packages/` is a submodule: check it out first with `git submodule update --init`, or the gallery has no avatars.

```sh
# from the repository root (the folder that holds SPEC.md)
python3 -m http.server 8137
# then open http://localhost:8137/demo/
```

Any static file server works. Opening `index.html` from disk does not: browsers refuse module scripts and `fetch()` on `file:` URLs.

The page sets a strict Content Security Policy (`default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'`), with no inline script or style, to show that the component runs under one.

`trusted` is set here because this repository pins these packages by commit and checks them. Never set it for a package you have not reviewed and pinned: it hides the component's own needs-you and error badge.

| File | What it is |
|---|---|
| `index.html` | The page and its policy |
| `demo.js` | Builds the grid, mounts the avatars of the rows within one screen of the viewport (and removes them again), wires the controls; plays a short scripted session on the hero avatar through `setClaims()` |
| `demo.css` | Page styles, light and dark |
| `sprite/` | Draws an L2 body, [`../packages/toon-adventurer/`](../packages/toon-adventurer/), from its sprite atlas on one canvas, for its package page. `atlas.js` checks an atlas, for this and `scene/` |
| `steer.js`, `steer.css` | Steering for every demo with a character to walk around: WASD, the arrow keys, and a stick for touch. Keys count only while the demo has the focus |
| `scene/` | Six made-up agents in one room, replayed from a recorded stream, and a body for the visitor to walk around. [`../tools/scene/README.md`](../tools/scene/README.md) has the details |
| `platformer/` | A side-scrolling game: one character with a sprite sheet, walked, run and jumped with the keyboard or thumbs while its agent's state shows over it. Not on the site yet. [`platformer/README.md`](platformer/README.md) |
| `voice/` | Two avatars talk, and 30 faces follow one mouth track: [`voice/README.md`](voice/README.md) |
| `wall/` | One voice in five bodies, the wall at the top of the site's Talking page. Sources and licences: [`wall/THIRD-PARTY.md`](wall/THIRD-PARTY.md) |
| `3d/` | Draws the L3 bodies on their package pages. `vrm-stage.js` is Polybot’s scene, in three.js; `vrma.js` plays a VRM 1.0 package’s own clips. `roam.js` is where a body stands, which way it faces and the camera, for walking it around. Run `npm ci --ignore-scripts` and `node tools/3d/copy-vendor.mjs` once first, to copy its pinned libraries into place |
| `3d/understudy/` | What Understudy says on its package page, and the picture that stands there until it is drawn. `tools/3d/hello.json` holds the words. Speak them with `tools/voice/synthesize.mjs`, then run `tools/3d/make-hello.mjs`. The voice is Kokoro-82M's stock voice `am_michael` (Apache-2.0), through HeadTTS (MIT). The character is `wall/understudy-stack.vrm`, our own, CC0 1.0 |
| `worlds/` | Two small 3D worlds that play recordings: a courtyard (`worlds/`) and a street corner (`worlds/corner/`). "Walk around" puts the visitor in either one, steered with `steer.js`, while the recording plays on (`worlds/visitor.js`, `worlds/stroll.js`). Run `npm ci --ignore-scripts` and `node tools/worlds/copy-vendor.mjs` once, then `node tools/worlds/serve.mjs`. Sources and licences: [`worlds/THIRD-PARTY.md`](worlds/THIRD-PARTY.md) |
| `screenshot.png` | A capture of the gallery at 0.1 draft 3. The site does not publish it |
