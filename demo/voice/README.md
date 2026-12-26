# Talking faces demo

```sh
node tools/voice/serve.mjs
```

Open the address it prints, then `/demo/voice/`.

- **`/demo/voice/`**: Nova and Pip talk, and you can interrupt them. Below, all 30 sample 2D avatars follow one mouth track. It works from the committed files alone.
- **`/demo/voice/say/`**: type a line and hear it. The voice runs in your browser, so what you type stays on your computer. It needs about 120 MB that is not committed: see `tools/voice/copy-voice.mjs`.

## What each avatar can do

22 avatars draw six mouth shapes. The three Block Buddies draw seven, each at three sizes. Five only open and close. The drawings sit on top of the published art, which is unchanged, and a silent avatar shows its own idle picture.

- **Lorelei and Notionists, two versions each**: open and close only. Their own mouths don't line up well enough to run through six shapes.
- **Initial Face**: open and close only. Its mouth is a letter, so the letter squashes and stretches.
- **Open Peeps**: it talks but doesn't blink, because its eyes and mouth are one drawing.
- **Toon Adventurer**: the mouth is small. Below 48 pixels it is hard to read.

## Rebuild the files

`tools/voice/build-faces.mjs` writes `faces/` (run `npm ci --ignore-scripts` in `packages/tools/convert` first), and `tools/voice/make-exchange.mjs` writes `exchange/`. Sources and licences: [`THIRD-PARTY.md`](THIRD-PARTY.md).
