# Changelog

All notable changes to Avatar Spec are listed here, newest first. Versions before 1.0 are drafts.

## Unreleased

- Four more avatars in the gallery, drawn for Avatar Spec and free to use under CC0 1.0: Postie, Neep, Dollop and Muffle. All but Muffle can be moved around on their pages (`packages/`).
- Another five avatars in the gallery, drawn for Avatar Spec and free to use under CC0 1.0: Bap, Twill, Tuft, Glim and Cubby. All but Glim can be walked around on their pages (`packages/`).
- The side-scrolling game is now on the site, at `/gallery/platformer/` and among the Worlds (`demo/platformer/`).
- The courtyard and the street corner have a "Walk around" button. It puts a body for the visitor in the world, steered with WASD, the arrow keys or a stick on touch screens, with a camera behind it. The recording plays on, and the visitor cannot walk through people, walls or things. Escape or the same button goes back to watching (`demo/worlds/visitor.js`, `demo/worlds/stroll.js`).
- Five more avatars in the gallery, drawn for Avatar Spec and free to use under CC0 1.0: Perry, Crackle, Nibble, Skip and Drift. All five can be moved around on their pages (`packages/`).
- A walking avatar stops far enough from the side of a wide stage that a raised arm or wing isn't cut off, and its badge stays on the stage (`demo/sprite/`).
- Polybot and Understudy can be walked around on their package pages, with WASD, the arrow keys, or a tap on the floor. Q, E, a drag and a slider for screen readers turn them (`demo/3d/roam.js`, `site/assets/package/`).
- Five new avatars in the gallery, drawn for Avatar Spec and free to use under CC0 1.0: Quince, Clover, Purl, Heft and Thatch. The first four can be walked around on their pages (`packages/`).
- The demo sprite player picks an animation by facing: it reads `walk-s`, `walk-w`, `walk-e` and `walk-n` in a sheet, and plays left and right drawn apart without flipping them (`demo/sprite/`, `demo/scene/`).
- Package pages offer a wave only when the avatar has one (`site/`).
- Characters in the demos can be steered with WASD as well as the arrow keys, while the demo has the focus. The shared space has a body for the visitor, who can walk around the room and wave at the agents (`demo/steer.js`, `demo/scene/`, `demo/sprite/`).
- The avatar tool 0.1.1 and the conformance runner now measure animated WebP and APNG loops against the limits the specification already had: one pass of at most 5 s, a canvas of at most 512 px, and at most 30 frames a second, or 60 at 128 px or smaller. Every published package passes. The tool also says when an avatar that lists L1 has no loops or misses some, when none of its loops move, when a loop for a state or mood stops by itself, and when part of a loop runs too fast. Its results now name the folder and not its full path (`conformance/rules.mjs`, `cli/`).
- `<as-avatar>` 0.1.3 fixes two faults. A generator drawn by a renderer module now shows its `assets.L0` still, as the README said, and not an emoji. A PNG in a package for one character is no longer shown larger than its largest size, and its loop and badge keep to the size it is shown at (`component/as-avatar.js`).
- The reference producer's public profile is now an explicit list of members (`adapters/producer.mjs`).
- New optional, experimental member `unread` on the expression: the agent has finished, and this person has not looked at the result yet. It is private, and apps that do not know it ignore it (`SPEC.md` §4.1 and §12, `STREAM.md` §4, §5 and §8, `schema/0.1/expression.json`).
- The guide advises a still picture for every generator, and a character people can recognize in every state (`site/content/authors.md`). The module demo now has a still (`examples/module-demo/`).
- Loops: one pass lasts at most 5 s and repeats until the state changes. A host may still stop it and hold a still frame. The text now says how people stop motion (`SPEC.md` §7.4, §8.4).
- A body may face 1, 2, 4 or 8 ways everywhere in the text, as the schema already allowed (`SPEC.md` §6.1, §7.6).
- `glad`, `curious` and `sheepish` now have a meaning in words (`SPEC.md` §3.5).
- Clearer text on seeds used as they are, path defaults in the drawing list, why SMIL is not allowed, and hover and focus, which the bridge does not carry (`SPEC.md` §7.3, §7.4, §8.3).
- Codex pets and OpenPets have their own rows, with corrected states (`ADAPTERS.md` §9).
- The text now says that frame 0 of a loop is the rest pose of its own state, and which way an avatar with no face tilts (`SPEC.md` §6.1 and §7.4, `registry/motion.json`).
- The guide to making an avatar says what each state means, how to draw for small sizes, which PNG sizes to make, how to pick an `id` and how to write the hashes. The README, `AGENTS.md` and `llms.txt` now lead to it, and each guide on the site also has a plain Markdown address (`site/content/`).
- A checker for one avatar folder, wherever it is: `node cli/avatar.mjs check <folder>`. It is one file with no installs. Each problem says what is wrong, what was expected and what to try, and `--json` gives the same to a program. It uses the conformance runner's own rules, which are now in `conformance/rules.mjs`, and adds warnings, such as for listed PNGs that are missing, one picture used for two states, or a generator with no still picture, which we plan to require in 0.2 (`cli/`).
- The avatar tool also makes avatars. `new` starts a folder with eight pictures to draw over, `build` makes the PNGs, lists and hashes from the SVGs, and `preview` shows every state on one page. `build` needs `rsvg-convert` (`cli/`).
- A skill, `make-an-avatar`, that teaches a coding agent to make a still avatar with the avatar tool, which it carries (`skills/make-an-avatar/`).
- The conformance runner matches the template in `urls.index` in one pass (`conformance/rules.mjs`).
- The conformance runner no longer fails when the dependencies of a tool in `packages/tools/` are installed (`conformance/run.mjs`).
- `<as-avatar>` now has its own version number, starting at 0.1.1. It goes up with every change to the element's file and is apart from the specification's version, which stays 0.1.0 (`component/versions.json`).
- New optional, experimental members of `avatar.json`: `version`, `summary`, `tags`, `samples`, `mouth`, `color.stage` and `origin`, which tells where the art came from, step by step. Every package that was valid still is (`SPEC.md` §7.10, `schema/0.1/avatar-experimental.json`).
- New optional, experimental member `renderer.initial`: a DiceBear style that draws an initial shows the first letter or digit of the agent's name, not of the hash made from it. The rule for picking it has test names (`SPEC.md` §7.10, `conformance/initials.json`). Initial Face uses it, so its letter now fits the name and its page takes any name.
- The SVG content rule of `SPEC.md` §7.4 also covers the pictures in a package's mouth file, and the conformance runner checks them (`SPEC.md` §7.10, `conformance/run.mjs`).
- Stricter SVG content check, with the rule in `SPEC.md` §7.4 spelled out to match. Every published package still passes (`conformance/run.mjs`).
- `<as-avatar>` 0.1.2 finds a package's samples in the folder its manifest names, so redrawn samples can have new addresses. It also checks sha384 and sha512 hashes, and refuses a file whose hash it cannot check. The next version of Initial Face needs 0.1.2 or newer (`component/as-avatar.js`).
- Initial Face 0.3.0: Firefox now shows the colors of the eyes and the letter, which it drew in black. Other browsers show the same picture as before. The new samples have new addresses and need `<as-avatar>` 0.1.2 or newer; the earlier ones stay where they are.
- When a package's samples are redrawn, the site keeps serving the earlier ones at their old addresses, unchanged (`site/frozen/`, `site/packages.mjs`).
- A remix of a DiceBear style may move a blend mode or an opacity to an enclosing element, if the drawing stays the same pixel for pixel (`SPEC.md` §7.3 rules (a) and (e), `conformance/cases/generator-declarative.json`).
- `<as-avatar>`: removing the `expression` attribute gives control back to the stream when one is set, as changing `state` already did (`component/as-avatar.js`).
- `<as-avatar>` reports every fault while rendering as `as-error`, with the code `internal` for one it did not expect, and a request that gets no answer as `fetch`. `as-below-min` fires each time the element becomes too small, not only the first time (`component/as-avatar.js`).
- The reference resolver and `<as-avatar>` ignore claims with an unknown kind or an invalid session, and other claim and manifest values of the wrong type. Two new test vectors (`resolver/vectors.json`).
- Drawn faces open for quick words, and show every f and v. Short open shapes no longer give their time to shut lips, which had left mouths shut through phrases like "bubbles and people" (`VOICE.md` §7, `voice/mouth.js`).
- Speech from HeadTTS: p, b, m, f and v now start 60 ms earlier and end 40 ms earlier, closer to the sound (`voice/headtts.js`). The recordings on the site are updated.
- Speech from HeadTTS: the mouth opens wide for the vowels in "wide" and "now", starts round for "boy", and no longer hangs open through the pause after a word (`voice/headtts.js`). The recordings on the site are updated.
- A drawn face whose mouth set a player does not know is no longer refused. The player uses `shapes-6` or `open-close` if the face has those pictures. Otherwise the mouth stays at rest, and the player still shows that the agent is speaking. Players published before this change still refuse such a face (`VOICE.md` §6.1, `voice/mouth.js`).
- A new mouth set, `shapes-7`: `shapes-6` with its own shape for f and v, the top teeth on the lower lip. `shapes-6` is unchanged (`VOICE.md` §6.1, `voice/mouth.js`).
- A face file that lacks a mouth its set needs is refused with a clear message (`voice/face.js`).
- A face file may list one or two drawings for a mouth, not only three (`voice/face.js`).
- The talking gallery: new mouths for 16 of the 30 faces, easier to tell apart when small. Six of them have the new shape for f and v (`tools/voice/mouths.mjs`).
- Faces that only open and close no longer look stuck in a long phrase: at a quiet consonant the open mouth is drawn small for a moment (`voice/mouth.js`).
- Drawn faces with more than one open shape no longer keep one of them for half a second or more while several short sounds go by: the strongest of those sounds is drawn too. One long sound stays as it is (`voice/mouth.js`).
- `<as-talk>` on an iPhone: a player that listens to a live voice now comes before one that plays, and a microphone counts until the page stops its tracks (`voice/sound.js`).
- `<as-talk>`: `listen()` now stops a performance file that is playing. Before, the file's sound went on under the live voice, and its faces kept talking (`voice/as-talk.js`).
- `<as-talk>` hears one live voice at a time: a second `listen()` ends the first once the second is ready, and changes nothing if it fails. `stop()` also ends a voice that is still opening. The same `<audio>` element can be heard again (`voice/as-talk.js`).
- `<as-talk>`: Play is off until the file and its faces have loaded. Before, a face that could not be loaded left a conversation that played with no faces and no captions, and never ended. When `src` changes twice quickly, the last file is always the one shown (`voice/as-talk.js`).
- `<as-talk>`: Pause is off while a live voice is heard, and `pause()` and `seek()` do nothing then. Before, the faces froze while the voice went on (`voice/as-talk.js`).
- `<as-talk>`, and the package pages when an avatar talks, no longer freeze now and then in Firefox on Linux. Before version 164, asking that browser how late the speakers are can lock it up, so they assume 40 ms there. With Bluetooth headphones, those versions show the mouths ahead of the sound (`voice/sound.js`).
- A note for people who write players: before version 164, Firefox on Linux can freeze a page that asks for `outputLatency`. The rule itself is unchanged (`VOICE.md` §3).
- `<as-talk>` plays on without sound when the browser cannot start any: captions and mouths run, and a note says why. Before, Play showed only the note. Sound that starts late comes in where the talk is, and each new start tries it again. While it waits for the sound, the button says "Loading", and pressing it again changes nothing (`voice/as-talk.js`).
- Understudy, a CC0 VRM 1.0 character with all 15 mouth shapes, can be heard and downloaded on the gallery's 3D page.
- The Worlds pages: with the Tab key, the scene's buttons now come before the links below the scene, as on the screen (`demo/worlds/`).
- The shared space: a speech bubble moves aside when it would cover a neighbor's face (`demo/scene/`).
- `<as-talk>`: the button says "Loading" when the sound takes longer than half a second to start. Before, it was 0.3 seconds (`voice/as-talk.js`).

## Voice companion 0.1.0-draft (2026-12-26)

A first draft with its own version. The core specification is unchanged.

- `VOICE.md`: how an agent's speech drives a face. Five messages, 15 mouth shapes, one clock, interruptions and captions.
- `PERFORMANCE.md`: a file that records a conversation and plays it the same way every time.
- Schemas in `schema/voice/0.1/`, and tests any player can run in `conformance/voice/`.
- `<as-talk>` in `voice/`: a reference player with no dependencies. It can also work out mouth shapes from sound alone.
- Flat faces look around with depth: eyes travel on a curve, and nose, mouth and brows each move by their own share (`voice/turn.js`, and an optional `turn` in a face file). Not part of the standard.
- `VOICE-ADAPTERS.md`: notes on voice services, from their documents and not tried.

## 0.1.0 (2026-12-24)

- Two security reviews of the host contract are applied (§7.4, §7.9, §8.3, §11): a module gets only the public profile, runs in an opaque-origin frame that is killed if it navigates, loads from hash-pinned bytes sent over the port, and returns data, never DOM.
- Declarative generators with option overrides (§7.3): a state is an options object over a style definition, checked by six conformance rules, with a remix format for state-only art and timelines and a baking step for L1 loops.
- Expression tiers (§3.9): semantic states, then expression presets, then optional blendshapes, so a host can always fall back one tier. The defaults are in `registry/expressions.json`.
- `display.minPx` and `display.below` (§7.2, §8.2): a package that reads only at larger sizes says so, and a host shows its badge and label, or a fallback generator, below that size.
- Attention marks (§3.4): `?` for `input` and `select`, `!` for `approval`, `auth` and `alert`, chosen per package with `renderer.attentionMarks`.
- Standard host moves (§7.3, §8.2): `tilt` held on `thinking` and `curious`, one `bob` on `glad` and `greet`, applied by the host as a CSS transform for every package. `renderer.hostMotion` overrides them.
- `seed.defaultName` (§7.3): an optional one-way name derived from an agent id, stored once and used as the seed, so a private id never reaches a URL.
- Resolver hygiene (§3.3): a bad `ttl` takes the default, a bad or future `since` is dropped, and one bad claim never changes another agent's result. The reference resolver passes 36 of 36 vectors.
- A conformance suite in `conformance/` (§9): machine-readable cases, 1,000 test seeds and sample packages, run with `node conformance/run.mjs`.
- The renderer bridge schema, `schema/0.1/bridge.json`: every message of `avatarspec-renderer/0.1` as a closed schema, with the public-profile expression subset (§8.3).
- Governance and policy documents: `CHARTER.md`, `GOVERNANCE.md`, `CONTRIBUTING.md` and `SECURITY.md`, beside `TRADEMARKS.md` and the licences.
- CI and `npm run check`: resolver vectors, conformance cases, and validation of the schemas, example manifests and stream transcripts (`tools/validate.mjs`) on every push and pull request.
