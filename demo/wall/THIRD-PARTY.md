# Sources and licenses

For the five bodies on the site's Talking page. They use the voice player, which is a draft.

| What | Source | License |
|---|---|---|
| `understudy-stack.vrm`, `poster.webp`, `poster-wide.webp` | Our own 3D character, made by script with no third-party art | CC0 1.0 |
| The Block Buddy, the 2D face (Bears, by DiceBear) and the pixel sprite (Pixel Art, by DiceBear). The page draws their eyes itself, so that they can follow you | `demo/voice/faces/`; see its [sources](../voice/THIRD-PARTY.md) | CC0 1.0. The Block Buddies names and marks are not licensed |
| `sound/*.flac` | Speech made with [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) through [HeadTTS](https://github.com/met4citizen/HeadTTS): stock voices `af_heart` (Juno) and `am_puck` (the person) | Model and voices: Apache-2.0. HeadTTS: MIT |
| Fonts: Anybody, Atkinson Hyperlegible Next and Mono | `site/type/` | SIL OFL 1.1 |
| three.js and three-vrm | Copied in at build time; see [their notices](../3d/vendor/THIRD-PARTY.md) | MIT |

The person who cuts in is computer-made too: nobody was recorded. No voice is a clone made for this project. Kokoro's model card gives no origin for any single voice, so we can't confirm whether one is based on a real person.

## Making it again

`script.json` holds the words. Speak them with `tools/voice/synthesize.mjs`, then run `tools/voice/make-wall.mjs`, which writes `wall.ndjson` and `sound/`. `tools/voice/wall.mjs` makes the posters and films, and checks the speed and the stopping times. Run `tools/3d/copy-vendor.mjs` once before opening the page.
