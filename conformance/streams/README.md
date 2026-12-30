# Stream-adapter conformance (proposed)

Vectors for the adapters that turn a runtime's stream into Avatar Spec claims (ADAPTERS.md), in the shape of the rest of the suite: a fixture in, the sequence of distinct resolved states out. They are the demos' tests lifted into the suite so that any adapter, not only the reference ones, can be checked against the same recordings.

| Path | What |
|---|---|
| `vectors.json` | Ten vectors: the vendor stream (`source`), the adapter name, the fixture path, and the expected states (or first/last/contains/never for a long recording), plus expected events. Fixtures are the demos' files under `examples/stream-adapters/`. |
| `cases.json` | The same ten as cases in the suite's shape (`id`, `title`, `level`, `class`, `requirement`, `procedure`, `pass`), class `producer`: an adapter is a producer, and the vendor is the vector's `source`. Kept beside the main case files with its own runner through 0.1.x; folding into `conformance/run.mjs` waits for 0.2, when the class gets a formal procedure. |
| `run.mjs` | The runner. |

## Run it

From the repository root:

```sh
node conformance/streams/run.mjs
node conformance/streams/run.mjs --adapters path/to/your/adapters/index.mjs   # check your own adapters
```

Needs Node 22 and nothing else. `npm run check` runs it after the main suite, and CI runs it on every pull request. A fixture line `{"__wait": ms}` is skipped (timing is the demo page's concern, not the adapter's); a line `{"__host": "...", ...}` calls the adapter's host-side method of that name, standing in for the application that runs the loop (a permission prompt opening and closing, a run completing with interruptions, an approval being answered).

An adapter module exports `ADAPTERS`, a map from name to `(emit) => adapter`, where `adapter.feed(event)` takes one source event and `emit(claim)` receives `{ state, attention?, cause?, detail?, ttl? }`, `{ mood, reason, ttl? }` or `{ event, target? }`. Host-side methods are optional and named in the runner.

## What a pass means

The adapter produced exactly the expected sequence of distinct states for that stream, with the attention or cause the vocabulary requires at each step, and emitted the expected events. It says nothing about timing, coalescing or renewal, which are the producer's job (STREAM.md §5) and covered by `cases/producer-stream.json`.
