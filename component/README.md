# `<as-avatar>`

The reference web component for Avatar Spec 0.1 (SPEC.md §8.6). One element renders any L0 or L1 package, instance or generator, draws the host's attention badge and accessible label itself, and never runs package code.

```html
<script type="module" src="component/as-avatar.js"></script>
<as-avatar src="packages/moods-states/avatar.json" name="scout" state="working" size="64"></as-avatar>
```

It is a plain ES module with no dependencies. It imports the reference resolver from `../resolver/resolver.mjs`, so serve it from the repository layout (or keep that relative path when you copy it). It works under a strict Content Security Policy with no `'unsafe-inline'`: styles are a constructed stylesheet, images are `blob:` URLs, and nothing is evaluated. The gallery in [`../demo/`](../demo/) runs it under `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'`.

## From npm

Not published yet: this command works once the package is on npm.

```sh
npm install --save-exact @avatarspec/as-avatar
```

The package is one file, `dist/as-avatar.js`, with no dependencies and no imports: the reference resolver is inlined into it. Bundlers resolve `@avatarspec/as-avatar` to it. Without a bundler, serve that one file and load it with a plain `<script type="module">`; it needs no import map, so the strict policy above still holds. The file is generated from `as-avatar.js` and `../resolver/resolver.mjs` by `node tools/build-component.mjs`, which records both sources' SHA-256 in its first lines, and a test fails if it is out of date. To use the resolver on its own, install `@avatarspec/resolver`.

## Attributes

| Attribute | Value | Meaning |
|---|---|---|
| `src` | URL | The package's `avatar.json`. Same-origin or relative in this version; the package root is its folder. |
| `seed` | text | For generators: the identity string, derived per the manifest's `seed` (sha256 with an optional `prefix`, as hex). Defaults to `name`. For instances it spreads candidate picks across a crowd. |
| `name` | text | Display name for the label. `{name}` in the package's label is replaced exactly once, as text. |
| `state` | core state | The page's own state claim. Held while the attribute is set; it does not lapse. |
| `attention` | `input` `approval` `auth` `select` `alert` | Qualifies `needs-you`. An unknown value is treated as `alert`. |
| `mood` | `glad` `curious` `sheepish` | Shown only while the resolved state is `idle`. |
| `mood-reason` | text | The mood's reason (SPEC.md §3.5). Defaults to the mood's name. Never displayed by the component. |
| `expression` | JSON | One expression record (SPEC.md §4). TTLs lapse from its `since`. |
| `level` | `L0` `L1` | A cap. Default: the highest the package has and the motion settings allow. |
| `size` | px | Width and height. Default 64. |
| `motion` | `on` `working` `off` | The host's animation setting (SPEC.md §8.2): always, only while listening, thinking, working or speaking, or never. The operating system's reduced-motion preference always wins. |
| `stream` | URL | A Server-Sent Events stream per STREAM.md. Same-origin or relative. One connection is shared by every avatar on the page that names the same URL. |
| `agent` | text | The agent id to follow on `stream`. |
| `hero` | boolean | Gets a loop first when the page is over its loop budget. |
| `trusted` | boolean | The page has reviewed and pinned this package: the badge is drawn only for states the package has no asset for. |

One input drives the avatar at a time:

- **A stream keeps control.** While `stream` and `agent` are set, changing `state`, `mood` or `attention` doesn't take over, whichever was set first.
- **`expression`, `setExpression()` and `setClaims()` take over**, even from a running stream. Changing `state`, `mood` or `attention`, or removing `expression`, ends that: control goes back to the stream if there is one, else to those attributes. So does setting `stream` or `agent` again.
- **Removing `stream`** hands control to `state`, `mood` and `attention`.
- **Adding the element to the page** connects its stream, which then has control.

Set `agent` whenever you set `stream`: without it nothing connects, and the avatar may show `idle` instead of its `state`.

## Events

All are `CustomEvent`s dispatched on the element. They do not bubble.

| Event | `detail` | When |
|---|---|---|
| `as-state` | the resolved expression | The resolved state, attention, cause, mood, event or detail changed |
| `as-level` | `{ level, file, mode, fallback, reason }` | The shown file changed. `reason` says why it is not L1: `package`, `requested`, `reduced-motion`, `motion-off`, `motion-working`, `below-min`, `budget`, `module-refused`, `emoji` |
| `as-error` | `{ code, message }` | Something was refused or failed. Codes: `src-refused`, `stream-refused`, `fetch`, `manifest`, `path`, `integrity`, `sniff`, `budget`, `seed`, `asset`, `module-refused`, `unsupported`, `expression`, `stream`, and `internal` for a fault the element did not expect |
| `as-below-min` | `{ size, minPx, below }` | The element became smaller than the package's `display.minPx`, so the page can substitute another avatar |

`message` is for developer tools; show it to people only as text.

## JavaScript API

```js
const el = document.querySelector('as-avatar');
el.setExpression({ state: 'needs-you', attention: 'approval', since: new Date().toISOString(), source: 'runtime' });
el.setClaims([
  { kind: 'state', value: 'working', since: Date.now(), source: 'runtime' },
  { kind: 'mood', value: 'glad', reason: 'Shipped the fix', since: Date.now(), source: 'agent' },
]);
el.expression; // the last resolved expression
```

Claims take the shape the reference resolver's `resolve()` takes. The element re-resolves every second, so TTLs lapse and moods return when the agent goes idle.

## What it does

- **Resolution.** Every input goes through the reference resolver: precedence, TTLs, moods only while idle, events, extension fallbacks from the manifest's `states`, `moods` and `events` and from a stream's `vocabulary`.
- **Instance packages.** Files come from `assets.L0.files` and `assets.L1.files`. A list is a set of candidates, and the element picks one by a hash of `seed` and the state, so a crowd varies and one avatar stays stable. L0 takes the first supported format in `formats`; for PNG it takes the next size up in `sizes` and never shows a raster bigger than its largest size.
- **Generator packages.** This version renders from the package's pre-rendered `samples/` (see `packages/README.md`): it derives the seed, finds the folder in `samples/index.json`, and shows `<mode>-64.png` up to 64 device px or `<mode>.svg` above, and `<mode>-512.webp` (or `.apng`) at L1. A seed that is not among the samples shows the first sample and sets `data-fallback` on the element.
- **Missing states** fall back to the extension's core fallback, then to `idle`. `needs-you`, `error` and `offline` keep their badge.
- **The badge.** `?` for `input` and `select`, `!` for `approval`, `auth` and `alert`, `!` in a square for `error`, a muted `z` for `offline`. It is drawn over every package unless the element is `trusted`. Shape and glyph carry the meaning, never colour alone, and under forced colours it uses system colours.
- **Labels.** `role="img"` and `aria-label` from the package's `label` for the resolved state. The component never announces changes; a page that wants announcements uses its own polite status region (SPEC.md §8.2).
- **`display.minPx`.** Below it, the element shows the L0 still with the badge and label and no motion (`below: "badge"`), or the emoji fallback (`below: "fallback"`), and fires `as-below-min` either way.
- **Host moves.** `tilt` held on `thinking`, `tilt-6` held on `curious`, one `bob` on `glad` and `greet`, applied as transforms on the element's own stage with the timings of `registry/motion.json`. `renderer.hostMotion` overrides per state, and an empty list turns a state's move off. Under reduced motion or `motion="off"`, held poses are set at once and one-shot moves are skipped.
- **Loop budget.** At most 8 loops play per document: `hero` elements first, then document order. Others show their L0 still, which is frame 0 of the loop. Nothing loops off-screen or while the page is hidden. A loop starts after a delay seeded by `seed`, and each element gets its own `blob:` URL, so identical loops do not play in step.
- **Changes.** A state change swaps the image through a second `<img>` and cross-fades in 150 ms; the element's DOM is never rebuilt. Only the latest requested image is shown: an older request that finishes later is dropped. Removed from the page, the element frees its `blob:` URLs and drops any request still in flight; attached again, it draws its image again.
- **Emoji fallback.** If the package cannot be loaded or rendered, the element shows the emoji for the state from `registry/expressions.json`, with the badge and a label.

## Security

- Images are shown only through `<img>` elements from `blob:` URLs. SVG is never put into the document.
- `src` and `stream` must be same-origin or relative. Fetches use `credentials: 'same-origin'`, `mode: 'same-origin'`, `redirect: 'error'` and no referrer: the page's own credentials go with a request to its own origin and never to another. The same-origin `EventSource` for `stream` does the same (`withCredentials: false` is the same-origin credentials mode).
- Every manifest path is checked against SPEC.md §7.1 and must resolve inside the package root, or the whole manifest is refused.
- Files are checked against the package's hashes where it has them: `integrity` for instance files and `samples/index.json`, the per-sample `sha256` for each sample folder's `index.json`, and that index's hashes for every sample file. A sample file the index does not list is never fetched. A mismatch is refused with `as-error` code `integrity`.
- Bytes are sniffed before use. A file whose bytes do not match its extension is refused.
- Files over 2 MB are refused.
- Names and labels are set as text (`textContent`, attributes), with control and bidirectional formatting characters removed. `detail` and `reason` are never displayed.
- Renderer modules are never run. A package whose renderer is `type: "module"` shows its L0 still if it has one, else the emoji fallback, and fires `as-error` with code `module-refused`.
- No `eval`, no `innerHTML`, no inline styles.

## Limits

- **Manifest checks are partial.** The element checks the members it uses (version, kind, levels, label, assets, paths, seed) but does not validate the full JSON Schema. A host that accepts packages from strangers should validate them against `schema/0.1/avatar.json` before serving them.
- **Stream clocks.** TTLs are measured from each record's `since`, which is the producer's clock. A large clock difference between producer and viewer shortens or lengthens TTLs by that much.
- **Mood reasons on public streams.** A public stream omits `reason`, which the resolver requires. A mood that arrives already resolved on a stream is kept with an internal placeholder reason that is never shown.
- **`stream` uses `EventSource`.** It cannot send an `Authorization` header. Producers that need one need a fetch-based reader in the page.

## Not in this version

- No renderer modules (`allow-modules` is refused). No sandboxed frames, no Wasm.
- No L2 or L3: no bodies, scenes, sprite atlases or 3D models.
- No live rendering of DiceBear definitions. Generators render from their pre-rendered samples only; any other seed shows the first sample.
- No `urls` templates or remote packages. Hosts that need them proxy and verify the files on their own server (SPEC.md §7.9, §8.5) and point `src` at their copy.
- No animated SVG, Lottie, dotLottie or Rive.
- No `upscale` consent and no `purpose` (maskable or monochrome) handling.

## Tests

```sh
node --test component/test/
```

Run it from the repository root. The tests cover the pure parts: seed derivation, candidate picks, level and size selection, badge glyphs, host-move mapping, `display.minPx`, the loop budget order, labels, paths, and claims made from an expression. They also drive the image swap against a minimal fake DOM: overlapping requests for one image, an outdated request that fails, the emoji fallback overtaking a request in flight, and removal from the page (both object URLs freed, a request still decoding dropped, and an element attached again drawing again).

## Licence

Apache-2.0, like the rest of this repository.
