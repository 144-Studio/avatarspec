# Talking faces (draft)

One script tag gives a page 2D avatars that talk, with captions, a Cut in button and a session you can save and replay. The rules it follows are in [VOICE.md](../VOICE.md) and [PERFORMANCE.md](../PERFORMANCE.md), also drafts.

```html
<script type="module" src="https://avatarspec.org/voice/dist/as-talk.js"></script>
<as-talk src="https://avatarspec.org/gallery/voice/exchange.ndjson"></as-talk>
```

Paste that into an empty page and press Play. It uses our sample conversation. For your own site, download [`as-talk.js`](dist/as-talk.js) and serve it yourself: this is a draft, and our copy will change.

`dist/as-talk.js` is the whole thing in one file: no dependencies, no network calls of its own, and it works under `script-src 'self'; style-src 'self'; img-src data:; connect-src 'self'`.

| File | What it does |
|---|---|
| `mouth.js` | The shared mouth shapes: 15 visemes, and how each face reduces them to what it can draw |
| `performance.js` | The performance file: one line per event, the same picture every time for the same moment. Also checks where sound may come from |
| `face.js` | Draws one face from a face file |
| `turn.js` | How a flat face looks around and seems to have depth |
| `headtts.js` | Turns HeadTTS timings into mouth cues and caption words |
| `listener.js`, `features.js`, `listener-model.js` | Works out mouth shapes from sound alone |
| `live.js` | Runs the listener on a live track and delays the sound to match |
| `sound.js` | Asks an iPhone on silent to play the sound, as it does for a video, except while a player listens to a live voice that may be a microphone. A page that uses a microphone sets `navigator.audioSession.type` to `'play-and-record'` itself, and this leaves it alone |
| `as-talk.js` | The `<as-talk>` element |

A file can only name sound and faces in its own folder or below. To let it use another site, list it: `<as-talk src="…" allow="https://sounds.example">`. It asks for them without cookies and follows no redirects. A sound can be up to 16 MB and a face 4 MB, and there are limits on how many a file can use, how much sound it can unpack to and how many pictures its faces hold (`LIMITS` in `performance.js`). If the file gives a sound's `sha256`, the player checks it, but only on https pages and localhost: browsers don't offer hashing elsewhere.

Only open performance and face files you trust: a small picture can still freeze the tab. If your page opens files from strangers, use your own faces instead of theirs. Give `load(text, base)` a `base` folder of your own, and leave out `allow`: the file can then only name faces that you put there.

## Three ways to move a mouth

- **The voice comes with timings.** Use them. Send `voice.cues` with the sound. This is the most accurate way.
- **A sound file with no timings.** Name it in `voice.start` and leave out the cues. The player works the shapes out when you press play, and writes them into the saved session.
- **The voice is only sound**, such as a call or a stream. `talk.listen('nova', stream)` works out the shapes in the page. The sound plays about 110 ms late so lips and sound stay together. In our test it put 87% of lip closures within 80 ms, on voices it had not heard before. It was not a blind first try: an earlier version failed, and this one was scored again after small fixes. That test used clean, synthetic English speech. It has not been tested on people, other languages or noisy rooms.

A player hears one live voice at a time. A second `listen()` ends the first as soon as the second is ready, so use one player for each agent that talks live. If the second fails, the first goes on. A performance file that is playing or paused gives way in the same way: its sound stops, and the saved session shows where it was cut off. The Pause button is off while a live voice is heard, and `pause()` and `seek()` do nothing, because the sound is yours: `stop()`, or the `end()` that `listen()` gives you, ends it. If `stop()` or a later `listen()` comes first, `listen()` rejects with an `AbortError`. The player never closes a microphone, because the stream is yours. Stop its tracks when you have finished with it, or sound may stay muted on an iPhone that is on silent. That has not been tried on a real iPhone. A microphone that you send through another Web Audio node, such as a gain, stops counting when its voice ends, so set `navigator.audioSession.type` to `'play-and-record'` yourself while it is open.

## A face on something else

`talk.canvas('nova', { size: 512 })` gives a canvas that always shows that agent's face, for a texture in a 3D scene. It fires `paint` only when the picture changes:

```js
const canvas = talk.canvas('nova'), texture = new THREE.CanvasTexture(canvas);
canvas.addEventListener('paint', () => { texture.needsUpdate = true; });
```

`<as-talk>` can be hidden, but it must stay in the page. Without the element, `Face.draw()` then `Face.paint(canvas)` does the same.

## A face that looks around

A face file with a `turn` part holds the drawing cut into eyes, brows, nose, mouth and so on. Set `face.look` before it is drawn, and each part moves by its own share, so a flat drawing seems to turn. The eyes travel on a curve: an arch over the top half of the face, a cup over the bottom half.

```js
const look = new Look();
const { face } = talk.faces.get('nova');
face.look = look.at(performance.now(), [0.8, -0.5]); // on every frame: a point from -1 to 1 each way, or null for straight at you
```

The player does not do this on its own. With reduced motion the face never turns, whatever `look` says. A face with no `turn` part ignores it. If you show a `Face` yourself, put it in a box with `overflow: hidden`, as the player does: a wrong number in a face file can move a part outside the picture. `node tools/voice/split-faces.mjs` cuts a face up, and checks that the parts put together give the same picture.

## Check it

```sh
npm run test:voice
npm run conformance:voice
npm run build:voice
node tools/voice/check-page.mjs --playwright <playwright-core folder>
```

`dist/as-talk.js` and `listener-model.js` are built files. Sources and licences are in [`demo/voice/THIRD-PARTY.md`](../demo/voice/THIRD-PARTY.md).
