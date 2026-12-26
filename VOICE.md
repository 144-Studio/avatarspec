# Avatar Spec: voice companion (VOICE)

Version 0.1.0-draft (2026-12-26). A companion to [Avatar Spec](SPEC.md) with its own version. Status: draft, not released; anything here may change.

This document defines the **voice layer**: how an agent's speech drives a face. It covers five messages, a shared set of mouth shapes, the clock that keeps lips and sound together, what happens when a person cuts in, captions, and a file that records all of it. It is a companion rather than part of the core because most hosts never play speech, and because mouth timing runs on an audio clock that the state protocol ([STREAM.md](STREAM.md)) does not have.

The key words MUST, MUST NOT, REQUIRED, SHOULD, SHOULD NOT, RECOMMENDED, MAY and OPTIONAL are to be interpreted as described in BCP 14 when, and only when, they appear in all capitals.

---

## 1. Scope

In scope: when an utterance starts, stops and is cut off; mouth shapes and words with times; reducing the shapes to what a face can draw; captions; the performance file.

Out of scope, deliberately: making speech, understanding speech, choosing or cloning a voice, moving audio over a network, deciding whose turn it is, turning letters into sounds, video avatars, and how a face looks. A host with no voice layer shows the `speaking` state as it does today, and nothing breaks.

## 2. Terms

- An **utterance** is one unbroken piece of an agent's speech, with one piece of audio. It has an id.
- A **voice source** makes the messages: a speech service's adapter, or a listener that works shapes out from sound.
- The **player** plays the audio, keeps the clock and works out what each face shows. A **live player** receives messages as they happen. A player that reads files plays a performance file (§11).
- A **face** draws one agent. It is given a shape and a weight. It has no clock of its own.
- The **position** of an utterance is how many milliseconds of its audio have been heard.

## 3. Time

1. All times are milliseconds: finite JSON numbers, 0 or more. They MAY have a fraction.
2. `at` is on the player's own clock, which starts at 0 and never runs backwards. The player stamps `at` when a message takes effect. A voice source on another machine does not know this clock and does not send `at` (§14).
3. `t` and `d` in a cue count from the **first audio sample of the utterance**: never from a chunk, a flush, a session or the time of day. A voice source whose service counts from somewhere else MUST convert.
4. The player owns the clock, because only it knows what is being heard. Faces show what the player says is being heard now. A player MUST NOT start timers when cues arrive.
5. Position is where the sound **leaves the speaker**, not where it was scheduled. A player SHOULD subtract the output delay its platform reports (in browsers, `AudioContext.outputLatency`).

The position of an open utterance at time `now` comes from its latest anchor at or before `now`. When two anchors have the same `at`, the one received last counts.

```
voice.start          sets the anchor { at, position: 0, playing: true }
voice.clock          sets the anchor { at, position, playing }

position(now) = anchor.position + (anchor.playing ? now - anchor.at : 0)
```

## 4. The five messages

Each message is one JSON object: `type`, `agent`, `data`, and `at` when it has been stamped by a player.

```jsonc
{ "at": 300, "type": "voice.start", "agent": "nova", "data": { "utterance": "u1", "audio": "u1.flac", "text": "Hi Bob." } }
{ "at": 300, "type": "voice.cues",  "agent": "nova", "data": { "utterance": "u1", "cues": [
    { "t": 80, "d": 90, "viseme": "kk", "weight": 0.4 },
    { "t": 170, "d": 210, "viseme": "aa", "weight": 0.9 },
    { "t": 80, "d": 300, "word": "Hi" } ] } }
{ "at": 700, "type": "voice.clock", "agent": "nova", "data": { "utterance": "u1", "position": 400, "playing": false } }
{ "at": 900, "type": "voice.input", "agent": "nova", "data": { "speaking": true } }
{ "at": 950, "type": "voice.end",   "agent": "nova", "data": { "utterance": "u1", "reason": "interrupted", "heard": 400 } }
```

| Type | `data` | Meaning |
|---|---|---|
| `voice.start` | `utterance`, `audio?`, `text?` | The utterance is heard from `at`, at position 0. `audio` says where the sound is (§12); leave it out when the player already has it, as in a call. `text` is what is said. |
| `voice.cues` | `utterance`, `cues` | Timed mouth shapes and words (§5). Any number of these, before or while the sound plays. |
| `voice.clock` | `utterance`, `position`, `playing` | Where the sound is. Sent when it stalls, resumes, jumps or drifts. Not needed while it runs normally. |
| `voice.end` | `utterance`, `reason`, `heard?` | The utterance is over (§8). `reason` is `completed`, `interrupted` or `error`. `heard` is the position when it stopped. |
| `voice.input` | `speaking` | The person started (`true`) or stopped (`false`) talking to this agent. |

Rules for all five:

- `agent` is REQUIRED. `agent` and `utterance` are opaque strings of 1 to 200 characters, compared exactly.
- An utterance id MUST NOT be used twice in one session or file, by any agent.
- `voice.start` comes before every other message about its utterance.
- A member whose value is missing is left out. It is never `null`.

Schemas: [`schema/voice/0.1/`](schema/voice/0.1/), one per message.

## 5. Cues

A cue is an object with a time and a mouth shape, a word, or both.

| Member | | Meaning |
|---|---|---|
| `t` | REQUIRED | When it starts, in the utterance's audio (§3) |
| `d` | OPTIONAL | How long it lasts. Without it, the cue lasts until the next cue of its kind |
| `viseme` | OPTIONAL | One of the 15 mouth shapes (§6) |
| `weight` | OPTIONAL | How far the mouth opens, 0 to 1. Default 1. It usually follows loudness |
| `word` | OPTIONAL | A word for captions (§10), with its punctuation, without spaces around it |

Shapes and words are two separate lists. A cue with both joins both. A cue with neither is ignored.

- Cues MAY arrive in any order and in several messages. A player sorts each list by `t`. Cues with the same `t` stay in the order they were received.
- **The shape showing at a position** is the last cue in the sorted list whose `t` is not after the position. If that cue has a `d` and the position is `t + d` or later, or if there is no such cue, the shape is `sil`. An earlier cue never comes back when a later one ends.
- A cue has no effect before the `at` of the message that brought it. One that arrives after its time has passed is not played late: it simply takes its place in the list.
- A player clamps `weight` to 0 to 1. The weight of `sil` is always 0.

A voice source SHOULD send `sil` cues, or give every cue a `d`, so that the mouth shuts in pauses.

## 6. Mouth shapes

The shared set is the 15 visemes that OpenXR names (Appendix B). Every voice source converts to these, and every face reduces from these.

| Viseme | Sounds | As in |
|---|---|---|
| `sil` | silence | |
| `PP` | p, b, m | **p**ie, **b**uy, **m**y |
| `FF` | f, v | **f**an, **v**an |
| `TH` | th | **th**ank, **th**ose |
| `DD` | t, d | **t**wo, **d**o |
| `kk` | k, g | **k**ey, **g**uy |
| `CH` | ch, j, sh | **ch**ew, **j**ust, **sh**oe |
| `SS` | s, z | **s**ue, **z**oo |
| `nn` | n, l | **n**o, **l**ow |
| `RR` | r | **r**un |
| `aa` | ah | sp**a** |
| `E` | eh | s**e**t |
| `ih` | i | s**i**t |
| `oh` | oh | n**o** |
| `ou` | oo | t**oo** |

Names are case-sensitive. A player MUST also accept `I`, `O` and `U` for `ih`, `oh` and `ou`, and any of these names with `viseme_` in front, because common tools write them that way. Any other name is shown as `sil`, so a set that grows later closes a mouth rather than breaking a player.

### 6.1 Reductions

Few faces can draw 15 shapes. A face says which set it draws, and the player reduces. A face that names one of these sets MUST get exactly this reduction:

| Set | Shapes |
|---|---|
| `openxr-15` | the viseme itself |
| `shapes-6` | `closed`: sil, PP · `teeth`: FF, TH, CH, SS, DD · `open`: kk, nn, E, ih · `wide`: aa · `round`: oh, RR · `pucker`: ou |
| `open-close` | `closed`: sil, PP · `open`: all others |
| `vrm-5` | the table below |

`vrm-5` gives weights for the VRM 1.0 expressions. Each is multiplied by the cue's `weight`. Expressions not listed are 0.

| Viseme | `aa` | `ih` | `ou` | `ee` | `oh` |
|---|---|---|---|---|---|
| sil, PP | | | | | |
| FF | | 0.2 | | | |
| TH, kk, nn | | 0.3 | | | |
| DD | | 0.35 | | | |
| SS | | 0.4 | | | |
| CH, RR | | | 0.4 | | |
| aa | 1 | | | | |
| E | | | | 1 | |
| ih | | 1 | | | |
| oh | | | | | 1 |
| ou | | | 1 | | |

**A trap:** VRM's `ee` is the vowel in "set". The vowel in "see" is VRM's `ih`.

A face MAY use a set of its own. Whatever the set, `sil` and `PP` MUST both show closed lips if the face can close its mouth at all. A mouth that misses the p in "map" looks wrong to everyone, more than any other mistake.

## 7. Drawing

These rules are for faces and players together. A machine cannot check them from messages alone.

- A face shows the shape and weight for the position being heard now. It MUST NOT show an open mouth while its agent has no open utterance.
- **Drawn (2D) faces** switch between pictures. Each picture SHOULD stay for at least 80 ms, or it flickers. When cues are shorter than that, a player SHOULD lengthen a `PP`, taking the time from what follows, and drop other short shapes.
- **3D faces** blend. RECOMMENDED: about 60 ms into a shape and 80 ms out of it, faster for `PP`.
- A still face with no mouth to move shows the `speaking` state, and captions (§10).
- Under reduced motion a player SHOULD keep the mouth and stop body movement. It MUST keep captions. SPEC.md §8.2 still applies to everything else.

Some faces only have sound to go on. A player MAY work shapes out from the sound itself, and MAY fall back to loudness with `open-close`. Because that answer comes late, it SHOULD delay the sound by the same amount.

## 8. Ending and interruption

- An utterance is **open** from its `voice.start` until its `voice.end`. Only a `voice.end`, a new `voice.start` for the same agent (below), or the end of a file (§11) closes it.
- When an utterance closes, its shape is `sil` from that moment. The face MUST have its lips shut within 150 ms, easing if it likes. The sound MUST stop within the same 150 ms.
- **`voice.input` never closes a mouth.** People say "mm-hm" while they listen, and some voices keep talking through it. Whoever decides that the agent should stop sends `voice.end`.
- `heard` is how much of the utterance the person heard. When it is missing, a player uses the position at `at`. Once closed, the utterance's position stays at `heard`.
- For `interrupted`, a player that stops the sound itself SHOULD report `heard`, so that the agent knows what was and was not said.
- **An agent has one voice.** A `voice.start` for an agent whose utterance is still open closes that one first, as if by a `voice.end` with the same `at`, `reason` `interrupted` and no `heard`.
- Different agents MAY talk at once.

The person speaking and the agent speaking are separate facts and can both be true. A face MAY show attention during `voice.input`.

## 9. Late, unknown and broken messages

A message can be fine, pointless or broken.

**Pointless** messages are ignored, and everything else carries on:

- a message about an utterance that has not started, or has closed;
- a message whose `agent` is not the agent that started the utterance;
- a message with a `type` the player does not know, and any member it does not know. A player that saves files SHOULD keep unknown types.

**Broken** messages are:

- a line that is not a JSON object, or has no `type`, or no valid `at` where one is required;
- one of the five types, or `state.changed`, without a valid `agent` and an object as `data`;
- a REQUIRED member that is missing, or any member defined here with the wrong kind of value: a negative or non-numeric time, a `cues` that is not a list, a `reason` not listed in §4, `null`;
- a second `voice.start` with an utterance id that was already used;
- an `at` smaller than the one before it.

A live player MUST ignore a broken message and carry on. One bad cue makes its whole message broken. A player reading a file MUST refuse the whole file, before any sound plays: a file is finished work, and a broken one is a mistake to report.

An unknown viseme or a `weight` outside 0 to 1 is not broken (§5, §6).

## 10. Captions

A host that plays an agent's speech MUST offer captions, and SHOULD show them until the person turns them off.

The caption for an agent at a time is about its latest utterance to have started, open or closed:

- **The words** are the word cues in order. If there are none, the whole `text` counts as one word at `t` 0. If there is no `text` either, the caption is empty.
- **The word being said** is, while the utterance is open, the last word whose `t` is not after the position. There is none before the first word and none after the utterance closes.
- **When it is cut off** (`interrupted` or `error`), only words whose `t` is less than `heard` stay, and the caption SHOULD show that it was cut off. Text without word times cannot be shortened, so it stays whole when anything was heard.

Captions MUST name the speaker when more than one agent can talk, MUST NOT cover a face, and MUST work with the avatar hidden. The word being said MUST NOT be marked by colour alone. A screen reader SHOULD get each utterance once, when it closes, and not word by word.

`text`, `word`, names and titles are untrusted text under SPEC.md §8.2: shown as text, never as markup.

## 11. The performance file

A performance file records a conversation so that it plays the same way every time. It is [NDJSON](https://github.com/ndjson/ndjson-spec): UTF-8 with no byte order mark, one JSON object per line. Blank lines are ignored.

```jsonc
{"type":"performance","format":"avatarspec-performance/0.1-draft","durationMs":2400,"cast":{"nova":{"name":"Nova"}}}
{"at":0,"type":"state.changed","agent":"nova","data":{"state":"speaking"}}
{"at":0,"type":"voice.start","agent":"nova","data":{"utterance":"u1","audio":"u1.flac","text":"Hi Bob."}}
{"at":0,"type":"voice.cues","agent":"nova","data":{"utterance":"u1","cues":[{"t":120,"d":200,"viseme":"aa"}]}}
{"at":2100,"type":"voice.end","agent":"nova","data":{"utterance":"u1","reason":"completed"}}
```

**The first line is the header.**

| Member | | Meaning |
|---|---|---|
| `type` | REQUIRED | `performance` |
| `format` | REQUIRED | `avatarspec-performance/0.1-draft`. A player MUST refuse a format it does not know |
| `durationMs` | OPTIONAL | How long the performance is. If it is missing, or less than the last frame's `at`, the last frame's `at` is used |
| `title` | OPTIONAL | A name for people |
| `cast` | OPTIONAL | An object from agent id to `{ "name"? }`, the name to show for each |

**Every other line is a frame**: a message with an `at`. Frames are in order of `at`; frames with the same `at` take effect in the order they are written.

- Besides the five messages, a file MAY hold any STREAM.md or SCENE.md event, with the type written without its `org.avatarspec.` prefix.
- `state.changed` carries an expression (SPEC.md §4). In a file only `state` is REQUIRED, and it holds until the agent's next `state.changed`; there is no time to live. An agent with none is `idle`.
- A file SHOULD close every utterance. Any still open at the end of the performance is closed there, as if by a `voice.end` with `reason` `completed` and no `heard`.
- **What a file shows is a pure function of the file and a time.** Playing, seeking and replaying MUST agree. No frame has any effect before its own `at`, even though the player has already read it. A player MUST NOT use chance or the time of day to choose a mouth.
- A player that records a live conversation writes what happened, not what was planned: an utterance that was cut off is written with the `voice.end` that cut it. It MAY put the sound inside the file (§12), so the file plays with no network.

## 12. Where sound may come from

`audio` is a request to fetch something, written by whoever made the file. A player MUST check it before fetching. It accepts exactly three forms:

1. **A relative path**, resolved against the address the file came from. It follows the path rule of SPEC.md §7.1: no scheme or colon, no leading slash, no backslash, no `%`, no spaces, and no `.` or `..` segment, so it cannot leave the file's own folder.
2. **`data:audio/…;base64,…`**, sound inside the file. Any other media type is refused.
3. **An `https:` address on an origin the host has chosen to allow**, compared by scheme, host and port, with no user name or password in it. None are allowed by default, and nothing in the file can add one.

Everything else is refused, including `http:`, `file:`, `blob:`, `//host/path`, and a relative path when the file has no address.

A player MUST fetch without credentials, MUST NOT follow a redirect to an address this section would refuse, and MUST let the audio decoder, not the declared type, decide whether the bytes are sound. A player that fetches on a server also follows the server-side rules of SPEC.md §7.9.

A refused address, or sound that cannot be fetched or decoded, does not break the file. The utterance is silent, its captions still show, and the mouth MAY still move. The player SHOULD say that sound is missing.

The same rules apply to any other address a player follows from a performance file.

## 13. Security and privacy

- **Sound never starts by itself.** A player in a page waits for the person to press something. Opening or loading a file makes no sound.
- **Limits.** A player MUST have limits on what it accepts, and refuses a file, or ignores a live message, that goes past them. RECOMMENDED: 64 MB for a file, 100,000 frames, and 100,000 cues in an utterance. It SHOULD also limit the size of each sound it fetches.
- **A voice layer carries what was said.** Words do so plainly, and mouth shapes partly give it away. Voice messages and performance files are private by default: a producer MUST NOT put them on a public profile stream (STREAM.md §8), and a host MUST NOT record or send a conversation elsewhere without the consent its people would expect.
- **`voice.input` is about a person.** It says only that they are speaking, never what they said, and SHOULD stay on their device.
- Agents are keyed by connection and `agent`, as in STREAM.md §8, so one source cannot move another's mouth.
- A mouth that moves with a voice does not prove who is speaking (SPEC.md §12).

## 14. Sending messages between machines

Often the player makes these messages itself, from a speech service's own events, and nothing here crosses a network. When messages do:

- Each is a STREAM.md §2 frame with the full type (`org.avatarspec.voice.start`), and `seq`, `time` and `id` as defined there. It has no `at`: the receiving player adds one when the message takes effect. STREAM.md §4 discards out-of-order frames.
- They go on a stream of their own, with its own `seq`, never on the state stream. The 250 ms coalescing of STREAM.md §5 does not apply, and the state stream still says `speaking` once.
- If the sound plays somewhere else than the face is drawn, whoever plays the sound sends `voice.clock` at the start, at every stall and jump, and about once a second. The face will be late by the network delay.

**This section has not been built or tested yet.** Everything else here has been, in one player.

## 15. Conformance

A **voice player** conforms when it passes the vectors in [`conformance/voice/`](conformance/voice/) and meets every MUST above that they cannot check. `conformance/voice/cases.json` lists those for a person to check. A player that only takes live messages skips the file vectors, and says so.

A **voice source** or file writer conforms when everything it writes is valid under the schemas and breaks no rule in §9.

## 16. Open questions

- Whether captions should mark where one speaker talks over another.
- Blendshape frames, for services that send 52 or 55 face values instead of visemes.
- A way for a package to declare its mouth set, and where its mouth pictures live (SPEC.md §7).
- Whether `voice.start` should name the language.
- Mood and emphasis inside an utterance.
- The minimum time for a drawn shape: 80 ms suits the faces tried so far, in English.

---

## Appendix A. What voice services send today (informative)

Services give one of three things. The table says how each becomes cues.

| What you get | From | How to convert |
|---|---|---|
| **Times by sound** | Azure Speech, Azure Voice Live, Amazon Polly, Inworld, Cartesia | Map each sound or service viseme to one of the 15 (below) |
| **Times by letter or word** | ElevenLabs; Google Cloud (marks only); LiveKit and Vapi pass on word times when the voice has them | Good for captions. For the mouth, letters must first become sounds, which needs rules for each language |
| **No times** | OpenAI Realtime, Gemini Live; most voices heard over WebRTC | Work the shapes out from the sound (§7), or use loudness with `open-close` |

Conversions of time, and the event that means "stop":

| Service | Time counts from | To get `t` in ms | Send `voice.end` `interrupted` on |
|---|---|---|---|
| ElevenLabs Agents (WebSocket) | the audio chunk | add the length of the audio before the chunk | `interruption` |
| Azure Speech | the audio | ticks ÷ 10,000 | your own stop |
| Azure Voice Live | the audio | `audio_offset_ms` as it is | OpenAI-style events |
| Amazon Polly | the audio | `time` as it is; `d` is the gap to the next mark | your own stop |
| Inworld | each flush | seconds × 1,000, plus the audio before the flush | OpenAI-style events |
| Cartesia | not checked after a flush | seconds × 1,000 | `clear` or `cancel` |
| OpenAI Realtime (WebRTC) | no times | | `output_audio_buffer.cleared` |
| Gemini Live | no times | | `output.interrupted` |

**How far this was checked:** the services' own documentation, read in December 2026. None of it was tried on a live call. Services change, so check before you build. Two known doubts: ElevenLabs' documents and code disagree on whether WebRTC calls get letter times, and Cartesia does not say where time starts after a flush.

Suggested maps to the 15, for English. They follow each service's published sound tables; nobody has judged the result on a face yet.

| Azure viseme id | Viseme | | Azure viseme id | Viseme |
|---|---|---|---|---|
| 0 | `sil` | | 11 | `aa` then `ih` |
| 1, 2 | `aa` | | 12 | `kk` |
| 3, 8 | `oh` | | 13, 5 | `RR` |
| 4 | `E` | | 14 | `nn` |
| 6 | `ih` | | 15 | `SS` |
| 7 | `ou` | | 16 | `CH` |
| 9 | `aa` then `ou` | | 17 | `TH` |
| 10 | `oh` then `ih` | | 18 | `FF` |
| 19 | `DD` | | 20 | `kk` |
| 21 | `PP` | | | |

"Then" means two cues, each with half the time.

| Polly viseme (US English) | Viseme | | Polly viseme | Viseme |
|---|---|---|---|---|
| `p` | `PP` | | `i` | `ih` |
| `t` | `DD` | | `r` | `RR` |
| `S` | `CH` | | `s` | `SS` |
| `T` | `TH` | | `u` | `ou` |
| `f` | `FF` | | `@`, `e`, `E` | `E` |
| `k` | `kk` | | `a` | `aa` |
| `l` | `nn` | | `o`, `O` | `oh` |
| `sil` | `sil` | | | |

**Another trap:** some speech engines give the time of p and b as the moment the lips open. The lips shut earlier. In one engine (Kokoro, through HeadTTS) moving the start of p and b 60 ms earlier matched the sound; m needed no change.

## Appendix B. Where the 15 shapes come from (informative)

The names and their order are those of `XrFaceTrackingVisemeMETA` in the OpenXR extension [`XR_META_face_tracking_visemes`](https://registry.khronos.org/OpenXR/specs/1.1/man/html/XR_META_face_tracking_visemes.html) (a vendor extension, not ratified by Khronos), written in the shorter form tools use: `kk` for `XR_FACE_TRACKING_VISEME_KK_META`. The OpenXR reference pages are © The Khronos Group Inc., [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

The set is older. It is the one used by Oculus Lipsync, whose [viseme reference](https://developers.meta.com/horizon/documentation/unity/audio-ovrlipsync-viseme-reference/) points in turn to the MPEG-4 visemes for how it was chosen. That page spells the last three `I`, `O` and `U`, which is why §6 accepts both. The sounds in §6 follow these two sources; the example words are ours.

The five VRM expressions are from [VRM 1.0](https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_vrm-1.0/expressions.md). The reductions in §6.1 are this project's own. OpenXR, Khronos, Oculus, Meta and the services named in Appendix A do not endorse this document.
