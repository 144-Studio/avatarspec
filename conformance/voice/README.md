# Voice conformance (draft)

Files, messages and answers that any voice player can check itself against ([VOICE.md](../../VOICE.md) §12, [PERFORMANCE.md](../../PERFORMANCE.md) §8). Draft: they change with the text until it is released.

| Path | What |
|---|---|
| `files/good/` | Performance files a player must read |
| `files/bad/` | Broken files a player must refuse whole |
| `vectors.json` | What to do with each file, plus live messages, sound addresses and mouth sets, with the answers |
| `cases.json` | What a person has to check, in the shape of the rest of the suite |
| `run.mjs` | The runner |
| `player.mjs` | This repository's own player, in the shape the runner calls |

## Run it

```sh
node conformance/voice/run.mjs                               # our player
node conformance/voice/run.mjs --player path/to/yours.mjs    # yours
```

It needs Node 22 and nothing else. `npm run check` runs it too.

## Test your own player

Write a module that exports these. In another language, read `vectors.json` and do the same.

| Export | Does |
|---|---|
| `openFile(text)` | Reads a performance file and returns a session. Throws if the file is refused |
| `openLive()` | Returns an empty session that also has `take(message)`: the message already has its `at`. `true` for a message that is neither broken nor pointless (VOICE.md §9), `false` if it was ignored. It never throws |
| `address(audio, file, allow)` | The full address to fetch, or `null` if refused. `file` is the performance file's address or `null`; `allow` is a list of origins such as `https://sounds.example` |
| `reduce(set, viseme)` | The shape for one of the 15 visemes in a set. For `vrm-5`, an object of the weights that are not 0; only `sil`, `PP` and the five vowels are asked for, because the other weights are yours to tune. Only the sets in VOICE.md §6.1 are asked for |
| `played(set, pictures)` | The name of the set you play a face with, when it names `set` and has these `pictures`. `null` if its mouth stays at rest |

A session has `at(agent, ms)`, which says what is so at that time. It may be asked for any agent and any time, in any order. The vectors are short, so a player that forgets old cues (VOICE.md §11) still passes:

| Member | What it holds |
|---|---|
| `state` | The agent's state, by the rule for files (PERFORMANCE.md §2), in live sessions too |
| `utterance` | The id of its latest utterance to have started, or `null` |
| `open` | Whether that utterance is open (§8) |
| `position` | Its position in ms, or 0 with no utterance (§3) |
| `reason` | Why it closed: `completed`, `interrupted` or `error`. `null` while open or with no utterance |
| `viseme`, `weight` | The shape showing (§5), after other spellings and unknown names are settled (§6) |
| `speaking` | Whether the person is talking to this agent (§4). `false` before any `voice.input` |
| `words`, `now`, `cut` | The caption (§10): its words as a list of strings, the index of the word being said or -1, and whether it was cut off |

## The vectors

- `good`: open `file`, then compare `at(agent, ms)` with `expect` for each check. Only the members listed are compared; numbers may differ by 0.001. `schema: false` marks a file no writer should make but every reader must accept.
- `bad`: `openFile` must refuse `file`. `schema` says whether the JSON Schemas alone catch it.
- `live`: give each `message` to `take` and compare the result with `used`, then run the checks.
- `addresses`: `address(audio, file, allow)` must equal `result`.
- `sets`: `reduce(set, viseme)` for each viseme listed.
- `unknown`: `played(set, pictures)` must equal `played`. The set names are made up, so no player knows them.

Drawing, sound, timing on a real screen and captions as people see them are in `cases.json`.
