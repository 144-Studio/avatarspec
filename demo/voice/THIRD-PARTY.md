# Third-party sources

For the talking faces and their player, which are a draft.

## Committed here

| What | Source | License |
|---|---|---|
| `faces/*.json`, 25 DiceBear, Zoish, Lisa Wischofsky and Pablo Stanley avatars | The sample packages in this repository, drawn with [DiceBear](https://www.dicebear.com) styles | CC0 1.0 |
| `faces/toon-adventurer.json` | The sample package, from [Kenney's](https://kenney.nl) Toon Characters | CC0 1.0 |
| `faces/{gritty-sphinx,heavy-kakapo,trench-trawler}.json` | The Block Buddies package (art CC0 1.0, code MIT). The names and marks are not licensed | CC0 1.0 |
| `faces/minimal-l0.json` | This repository | CC0 1.0 |
| `exchange/*.flac` | Speech made with [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), stock voices `af_heart` and `am_puck` | Model and voices: Apache-2.0 |
| `line.flac` | Speech made with Kokoro-82M, stock voice `am_puck` | Model and voice: Apache-2.0 |
| `voice/listener-model.js` | Trained here on computer-made speech: 18 stock Kokoro voices, and the Piper voices `ljspeech`, `norman` and `kristin` | Ours. Training voices: Apache-2.0, and public domain per their model cards |

Each face file names its creator and license. Its mouths are the style's own, or drawn for this project and CC0 1.0 too. No voice is a clone made for this project.

## Whose voices these are

- No recording of a person was used to train `voice/listener-model.js` directly. The three Piper voices were themselves built from volunteers' public-domain [LibriVox](https://librivox.org) recordings: Linda Johnson for `ljspeech`; the model cards for `norman` and `kristin` don't name the reader.
- Kokoro's model card gives no origin for any single voice. It says the audio was permissive or not copyrighted, and that some of it came from commercial speech systems it doesn't name. We can't confirm whether a Kokoro voice is based on a real person.
- The timing labels are the speech tools' own, with p and b corrected from the sound. The sentences spoken were the Harvard Sentences (IEEE, 1969), as found in HeadAudio's repository. We found no license for the sentences themselves, and they are not included here.

## Not committed: the in-browser voice

`tools/voice/copy-voice.mjs` copies these into `tools/voice/say/vendor/`, unchanged, and stops if a file does not match `tools/voice/copy-voice.sha256.json`.

| What | Version | License |
|---|---|---|
| [HeadTTS](https://github.com/met4citizen/HeadTTS) | 2.0.0, commit `a6f0e1e08c3a8229fae76ed82caf776da6452e92` | MIT, © 2025 Mika Suominen |
| The English dictionary inside HeadTTS, from the [CMU Pronouncing Dictionary](http://www.speech.cs.cmu.edu/cgi-bin/cmudict) | as in HeadTTS | BSD, Carnegie Mellon University |
| [Kokoro-82M v1.0, ONNX, with timings](https://huggingface.co/met4citizen/Kokoro-82M-v1.0-ONNX-HeadTTS) | `model_quantized.onnx` | Apache-2.0 |
| [Transformers.js](https://github.com/huggingface/transformers.js) | 4.3.2 | Apache-2.0 |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) | 1.31.0-dev.20260914-8d85527a0 | MIT |

Publishing `vendor/` would mean shipping each license text with it.

## Used only to measure and train, never shipped

| What | Version | License |
|---|---|---|
| [HeadAudio](https://github.com/met4citizen/HeadAudio) | commit `fda35c9b21197001787ddebdc877e0cd05ffc52e` | MIT |
| [wawa-lipsync](https://www.npmjs.com/package/wawa-lipsync) | 0.0.2 | MIT |
| [Piper](https://github.com/OHF-Voice/piper1-gpl), run as a separate program | local tool | GPL-3.0 |
| Piper voices `joe`, `bryce`, `ljspeech`, `norman`, `kristin` | medium | CC0 or public domain, per their model cards. The card for `bryce` says it was built on another voice, which it doesn't name |
