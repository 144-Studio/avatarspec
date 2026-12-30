# Avatar Spec: voice companion (VOICE)

Version 0.1.0-draft (2026-12-26). A companion to [Avatar Spec](SPEC.md) with its own version. It is a separate draft, not part of Avatar Spec 0.1. Status: draft, not released; anything here may change.

This document defines the **voice layer**: how an agent's speech drives a face. It covers five messages, a shared set of mouth shapes, the clock that keeps lips and sound together, what happens when a person cuts in, and captions. One adapter for a voice service then drives every kind of face, drawn or 3D, and the same messages can be recorded and played again ([PERFORMANCE.md](PERFORMANCE.md)). It is a companion rather than part of the core because most hosts never play speech, and because mouth timing runs on an audio clock that the state protocol ([STREAM.md](STREAM.md)) does not have.

**The five messages in use.** Nova says hello, the sound stalls, and a person cuts in. Times are in milliseconds.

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

The key words MUST, MUST NOT, REQUIRED, SHOULD, SHOULD NOT, RECOMMENDED, MAY and OPTIONAL are to be interpreted as described in BCP 14 when, and only when, they appear in all capitals.

---

## 1. Scope

In scope: when an utterance starts, stops and is cut off; mouth shapes and words with times; reducing the shapes to what a face can draw; captions. The file that records a conversation is in [PERFORMANCE.md](PERFORMANCE.md). Notes for particular voice services are in [VOICE-ADAPTERS.md](VOICE-ADAPTERS.md).

Out of scope, deliberately: making speech, understanding speech, choosing or cloning a voice, moving audio over a network, deciding whose turn it is, turning letters into sounds, video avatars, and how a face looks. A host with no voice layer shows the `speaking` state as it does today, and nothing breaks.

## 2. Terms

- An **utterance** is one unbroken piece of an agent's speech, with one piece of audio. It has an id.
- A **voice source** makes the messages: a speech service's adapter, or a listener that works shapes out from sound.
- The **player** plays the audio, keeps the clock and works out what each face shows. A **live player** receives messages as they happen. A player that reads files plays a performance file (PERFORMANCE.md).
- A **face** draws one agent. It is given a shape and a weight. It has no clock of its own.
- The **position** of an utterance is how many milliseconds of its audio have been heard.

## 3. Time

1. All times are milliseconds: finite JSON numbers, 0 or more. They MAY have a fraction, and are compared as ordinary 64-bit numbers.
2. `at` is on the player's own clock, which starts at 0 and never runs backwards. The player stamps `at` when a message takes effect. A voice source does not send `at`; the player adds it.
3. `t` and `d` in a cue count from the **first audio sample of the utterance**: never from a chunk, a flush, a session or the time of day. A voice source whose service counts from somewhere else MUST convert.
4. The player owns the clock, because only it knows what is being heard. A face shows what is being heard now, asked for again at each picture. Timers started when cues arrive drift away from the sound.
5. Position is where the sound **leaves the speaker**, not where it was scheduled. A player SHOULD subtract the output delay its platform reports (in browsers, `AudioContext.outputLatency`).

   Note (advice, not a rule): on Linux, the first time a page asks for `outputLatency`, Firefox can freeze that page for good. We saw this in Firefox 162.0.2 ([issue 147](https://github.com/144-Studio/avatarspec/issues/147)). Mozilla has fixed it for Firefox 164 ([bug 2087988](https://bugzilla.mozilla.org/show_bug.cgi?id=2087988)). In older versions on Linux, a player can skip the question and assume a usual delay, such as 40 ms.

The position of an open utterance at time `now` comes from its latest anchor at or before `now`. When two anchors have the same `at`, the one received last counts.

```
voice.start          sets the anchor { at, position: 0, playing: true }
voice.clock          sets the anchor { at, position, playing }

position(now) = anchor.position + (anchor.playing ? now - anchor.at : 0)
```

## 4. The five messages

Each message is one JSON object: `type`, `agent`, `data`, and `at` when it has been stamped by a player.

The example at the top of this document shows them in use.

| Type | `data` | Meaning |
|---|---|---|
| `voice.start` | `utterance`, `audio?`, `text?`, `sha256?` | The utterance is heard from `at`, at position 0. `audio` says where the sound is (PERFORMANCE.md §4); leave it out when the player already has the sound, as in a call. `sha256` is the sound's hash. `text` is what is said. |
| `voice.cues` | `utterance`, `cues` | Timed mouth shapes and words (§5). Any number of these, before or while the sound plays. |
| `voice.clock` | `utterance`, `position`, `playing` | Where the sound is. Sent when it stalls, resumes, jumps or drifts. Not needed while it runs normally. |
| `voice.end` | `utterance`, `reason`, `heard?` | The utterance is over (§8). `reason` is `completed`, `interrupted` or `error`. A voice source writes only these. A player treats any other string as `error`. `heard` is the position when it stopped. |
| `voice.input` | `speaking` | The person started (`true`) or stopped (`false`) talking to this agent. |

Rules for all five:

- `agent` is REQUIRED. `agent` and `utterance` are opaque strings of 1 to 200 characters (Unicode code points), compared exactly.
- An utterance id MUST NOT be used twice in one session or file, by any agent.
- `voice.start` comes before every other message about its utterance.
- A member whose value is missing is left out. It is never `null`.
- A player reads a type the same with or without `org.avatarspec.` in front, live as well as in a file.
- The messages never carry sound. Only a performance file may (PERFORMANCE.md §4).

**Cues known before the sound starts:** send `voice.start`, then at the same `at` a `voice.clock` with `position` 0 and `playing` false. Send the cues. When the sound starts, send `voice.clock` with `position` 0 and `playing` true.

Schemas: [`schema/voice/0.1/`](schema/voice/0.1/), one per message.

## 5. Cues

A cue is an object with a time and a mouth shape, a word, or both.

| Member | Required | Meaning |
|---|---|---|
| `t` | REQUIRED | When it starts, in the utterance's audio (§3) |
| `d` | OPTIONAL | How long it lasts. Without it, the cue lasts until the next cue of its kind |
| `viseme` | OPTIONAL | One of the 15 mouth shapes (§6) |
| `weight` | OPTIONAL | How far the mouth opens, 0 to 1. Default 1. It usually follows loudness |
| `word` | OPTIONAL | A word for captions (§10), with its punctuation. A writer leaves out empty words and spaces around a word; a reader uses what it gets. Its `d` is only information: §10 does not use it |

Shapes and words are two separate lists. A cue with both joins both. A cue with neither is ignored, though a mistake in it still breaks its message (§9).

- Cues MAY arrive in any order and in several messages. At any moment, the list is the cues received so far, sorted by `t`. Cues with the same `t` stay in the order they were received.
- **The shape showing at a position** is the last cue in the sorted list whose `t` is not after the position. If that cue has a `d` and the position is `t + d` or later, or if there is no such cue, the shape is `sil`. An earlier cue never comes back when a later one ends, and a cue with `d` 0 is never seen but still ends the one before it.
- **While an utterance is not playing (§3), its shape is `sil`,** whatever the position. A stalled sound must not leave a mouth hanging open. The face closes as in §8. Pausing the player is different: it stops the player's own clock, so the picture stays as it was, open or shut.
- A cue has no effect before the `at` of the message that brought it. One that arrives after its time has passed is not played late: it simply takes its place in the list.
- A player clamps `weight` to 0 to 1, whatever number it is. The weight of `sil` is always 0, and a cue whose weight is 0 shows as `sil`.
- A voice source that learns the words only as they are spoken sends each as a word cue whose `t` is the position when it arrived.

A voice source SHOULD send `sil` cues, or give every cue a `d`, so that the mouth shuts in pauses.

### 5.1 Where shapes come from

Most voices give no times ([VOICE-ADAPTERS.md](VOICE-ADAPTERS.md)), so working the mouth out from the sound is the usual case, not a fallback. A player tries these in order:

1. Shape cues from the voice source, when it sent any, `sil` included. A live player MAY use the next way until the first one comes.
2. Shapes worked out from the sound as it plays. A player SHOULD do this. The answer comes late, so it SHOULD delay the sound by the same amount. What it works out are ordinary cues, added to the utterance's list.
3. Loudness, with `open-close`.
4. The `speaking` state, shown as a host with no voice layer shows it.

A player MUST NOT show a still, shut mouth through an utterance that can be heard only because no cues came. The vectors check cue shapes only.

## 6. Mouth shapes

The shared set is the 15 visemes that OpenXR names (Appendix A). Every voice source converts to these, and every face reduces from these.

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

Names are case-sensitive. A voice source MUST write the 15 names above. A player MUST also accept `I`, `O` and `U` for `ih`, `oh` and `ou`, and any of these 18 names with `viseme_` in front (`viseme_PP`, `viseme_O`), because common tools write them that way. Any other name is shown as `sil`, so a set that grows later closes a mouth rather than breaking a player.

### 6.1 Reductions

Few faces can draw 15 shapes. A face says which set it draws, and the player reduces. A face that names `shapes-6`, `shapes-7` or `open-close` MUST get exactly this grouping, because its pictures are drawn for it. The `vrm-5` weights are RECOMMENDED starting values. Three things about them are fixed: `sil` and `PP` give all zeros; each vowel gives its own expression at 1 (`E` gives `ee`); every value is multiplied by the cue's `weight`.

| Set | Shapes |
|---|---|
| `openxr-15` | the viseme itself |
| `shapes-6` | `closed`: sil, PP · `teeth`: FF, TH, CH, SS, DD · `open`: kk, nn, E, ih · `wide`: aa · `round`: oh, RR · `pucker`: ou |
| `shapes-7` | `closed`: sil, PP · `bite`: FF · `teeth`: TH, CH, SS, DD · `open`: kk, nn, E, ih · `wide`: aa · `round`: oh, RR · `pucker`: ou |
| `open-close` | `closed`: sil, PP · `open`: all others |
| `vrm-5` | the table below |

What to draw for `shapes-6` and `shapes-7`:

| Shape | Picture |
|---|---|
| `closed` | lips together |
| `teeth` | lips apart, teeth together |
| `bite` | only in `shapes-7`: the top teeth on the lower lip, for f and v |
| `open` | a little open |
| `wide` | the jaw dropped, the biggest mouth. Not lips spread sideways |
| `round` | lips rounded with an opening |
| `pucker` | lips pushed forward, a small opening |

Choose `shapes-7` only when people can see both the teeth and the lip in `bite` at the size the face is usually shown. As a guide, at that size the teeth and the lower lip should each be at least 1.5 pixels tall at their thickest point. On a smaller or blockier face, `shapes-6` reads better.

`vrm-5` gives weights for the VRM 1.0 expressions. Expressions not listed are 0.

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

A player MUST NOT refuse a drawn face because it does not know the name of the face's set. It MUST use `shapes-6` if the face has all six of its pictures, and otherwise `open-close` if it has both of its. If neither fits, the mouth MUST stay at rest, and the player shows the `speaking` state as in §5.1, step 4. So that this works, a face with a set of its own SHOULD use the shape names above only for the pictures described there. This rule is for faces made of pictures, not for 3D models.

## 7. Drawing

These rules are for faces and players together. A machine cannot check them from messages alone.

- A face shows the shape and weight for the position being heard now. While its agent has no open utterance its mouth is shut, once the 150 ms of §8 have passed.
- **Drawn (2D) faces** switch between pictures. Each picture SHOULD stay for at least 80 ms, or it flickers. When cues are shorter than that, a player SHOULD lengthen a `PP`, taking the time from what follows, and drop other short shapes. It MAY lengthen an `FF` too, since f and v are easy to see. The time of a dropped open shape SHOULD go to an open neighbour, not to shut lips, or the mouth stays shut through quick words. Which shapes it drops is its own choice, but a picture SHOULD NOT start more than about 100 ms before its sound. A face MAY use the weight to draw a shape smaller, or to show a smaller one, such as `open` for a quiet `wide`; it never opens a closed mouth or closes an open one (weight 0 is already `sil`, §5).
- **3D faces** blend. RECOMMENDED: about 60 ms into a shape and 80 ms out of it, faster for `PP`.
- A still face with no mouth to move shows the `speaking` state, and captions (§10).
- Under reduced motion a player SHOULD keep the mouth and stop body movement. It MUST keep captions. SPEC.md §8.2 still applies to everything else.

## 8. Ending and interruption

- An utterance is **open** from its `voice.start` until its `voice.end`. Four things close it: a `voice.end`, a new `voice.start` for the same agent, a lost voice source (both below), and the end of a file (PERFORMANCE.md §2).
- **`completed` means the last sample has been heard,** not that the service has finished sending. Most services say they are done while sound is still waiting to play. A voice source that sends `voice.end` then cuts its agent off.
- When an utterance closes, the player gives the shape `sil` from that moment, that moment included. The face may ease into it, and MUST have its lips shut within 150 ms. The sound MUST stop within the same 150 ms.
- **`voice.input` never closes a mouth.** People say "mm-hm" while they listen, and some voices keep talking through it. Whoever decides that the agent should stop sends `voice.end`.
- `heard` is how much of the utterance the person heard. When it is missing, a player uses the position at `at`. Once closed, the utterance's position stays at `heard`.
- For `interrupted`, a player that stops the sound itself SHOULD report `heard`, so that the agent knows what was and was not said.
- **An agent has one voice.** A `voice.start` for an agent whose utterance is still open closes that one first, as if by a `voice.end` with the same `at`, `reason` `interrupted` and no `heard`.
- Different agents MAY talk at once.
- A live player that loses its voice source closes every open utterance, as if by a `voice.end` with `reason` `error`.
- While an agent has an open utterance, its producer keeps it in `speaking` and renews that claim (SPEC.md §3). Otherwise `speaking` lapses after 120 seconds and the face goes idle with its mouth still moving. `voice.input` does not change the agent's state.

The person speaking and the agent speaking are separate facts and can both be true. A face MAY show attention during `voice.input`.

## 9. Late, unknown and broken messages

A message can be fine, pointless or broken.

A player looks for broken first: a message that is both is broken.

**Pointless** messages are ignored, and everything else carries on:

- a message about an utterance that has not started, or has closed;
- a message whose `agent` is not the agent that started the utterance;
- a message with a `type` the player does not know, and any member it does not know.

**Broken** messages are:

- one that is not a JSON object, or has no `type`, or no valid `at` once the player has stamped it;
- one of the five types, or `state.changed`, without a valid `agent` and an object as `data`;
- a REQUIRED member that is missing, or a member with the wrong kind of value: a negative or non-numeric time, a `cues` that is not a list, a `reason` that is not a string, a `state` that is not a string, `null`. This is about the members this document lists for that message, not others that happen to be there;
- a message that goes past a limit (§11);
- a second `voice.start` with an utterance id that was already used;
- an `at` smaller than the one before it, counting messages that were ignored as pointless but not broken ones.

A live player MUST ignore a broken message and carry on. A broken message changes nothing, and one bad cue makes its whole message broken. A player reading a file refuses the whole file (PERFORMANCE.md §5).

An unknown viseme, an unknown `reason` or a `weight` outside 0 to 1 is not broken (§4, §5, §6).

## 10. Captions

A host that plays an agent's speech MUST offer captions, and SHOULD show them until the person turns them off.

The caption for an agent at a time is about its latest utterance to have started, open or closed. A host MAY take it away once there has been time to read it:

- **The words** are the word cues known so far, in order, including those not said yet, with one space between them. While there are none, the whole `text` counts as one word at `t` 0. If `text` is missing or empty too, the caption is empty.
- **The word being said** is, while the utterance is open, the last word whose `t` is not after the position. There is none before the first word and none after the utterance closes.
- **When it is cut off** (`interrupted` or `error`), only words whose `t` is less than `heard` stay, and the caption SHOULD show that it was cut off. Text without word times cannot be shortened, so it stays whole when `heard` is more than 0, and goes when it is 0. When there are word cues, `text` is never used, even if none of the words were heard.

Captions MUST name the speaker when more than one agent can talk, MUST NOT cover a face, and MUST work with the avatar hidden. The word being said MUST NOT be marked by colour alone. A screen reader SHOULD get each utterance once, when it closes, and not word by word.

`text`, `word`, names and titles are untrusted text under SPEC.md §8.2: shown as text, never as markup. This document sets no longest length, so a host wraps or cuts them to fit.

## 11. Security and privacy

- **Sound never starts by itself.** A player in a page waits for the person to press something. Opening or loading a file makes no sound.
- **Limits.** A live player MUST limit the cues in one utterance, and ignores a message that goes past the limit. It accepts at least 10,000; 100,000 is RECOMMENDED. It SHOULD forget the cues of old utterances rather than stop after a number of messages. It MAY forget the ids of utterances that closed more than an hour ago, and then no longer notices if one is used again. The limits on sounds in PERFORMANCE.md §5 hold for a live `voice.start` too.
- **A voice layer carries what was said.** Words do so plainly, and mouth shapes partly give it away. Voice messages and performance files are private by default: a producer MUST NOT put them on a public profile stream (STREAM.md §8), and a host MUST NOT record or send a conversation elsewhere without the consent its people would expect.
- **`voice.input` is about a person.** It says only that they are speaking, never what they said, and SHOULD stay on their device. A person can also be in the cast of a file, with utterances of their own. That needs their agreement (PERFORMANCE.md §6).
- Agents are keyed by connection and `agent`, as in STREAM.md §8, so one source cannot move another's mouth.
- A mouth that moves with a voice does not prove who is speaking (SPEC.md §12).

## 12. Conformance

A **voice player** conforms when it passes the vectors in [`conformance/voice/`](conformance/voice/) and meets every MUST in this document that they cannot check. `conformance/voice/cases.json` lists those for a person to check. A player that only takes live messages skips the file vectors, and says so. A host with a conforming voice player may call itself a **voice** host.

A **voice source** conforms when everything it writes is valid under the schemas and breaks no rule in §9.

## 13. Open questions

- Whether captions should mark where one speaker talks over another.
- Captions with word times in languages written without spaces, such as Chinese and Japanese.
- Blendshape frames, for services that send 52 or 55 face values instead of visemes.
- A way for a package to declare its mouth set, and where its mouth pictures live (SPEC.md §7).
- Whether `voice.start` should name the language.
- Mood and emphasis inside an utterance.
- `voice.input` with more than one person, or addressed to no one agent. Today, one person stopping sets `speaking` to false while another may still be talking.
- The minimum time for a drawn shape: 80 ms suits the faces tried so far, in English.

---

## Appendix A. Where the 15 shapes come from (informative)

The names and their order are those of `XrFaceTrackingVisemeMETA` in the OpenXR extension [`XR_META_face_tracking_visemes`](https://registry.khronos.org/OpenXR/specs/1.1/man/html/XR_META_face_tracking_visemes.html) (a vendor extension, not ratified by Khronos), written in the shorter form tools use: `kk` for `XR_FACE_TRACKING_VISEME_KK_META`. The OpenXR reference pages are © The Khronos Group Inc., [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

The set is older. It is the one used by Oculus Lipsync, whose [viseme reference](https://developers.meta.com/horizon/documentation/unity/audio-ovrlipsync-viseme-reference/) points in turn to the MPEG-4 visemes for how it was chosen. That page spells the last three `I`, `O` and `U`, which is why §6 accepts both. The sounds in §6 follow these two sources; the example words are ours.

The five VRM expressions are from [VRM 1.0](https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_vrm-1.0/expressions.md). The reductions in §6.1 are this project's own. OpenXR, Khronos, Oculus, Meta and the services named in VOICE-ADAPTERS.md do not endorse this document.

## Appendix B. Sending messages between machines (a sketch, not part of 0.1)

**Nobody has built or tested this.** It is here to show where the design could go. Nothing in it binds anyone, and it will change.

Usually the player makes the voice messages itself, from a speech service's own events, and nothing crosses a network. It would be needed only when the sound plays on one machine and the face is drawn on another. Then:

- Each message would be a STREAM.md §2 frame with the full type (`org.avatarspec.voice.start`), and `seq`, `time` and `id` as defined there. It would have no `at`: the receiving player adds one when the message takes effect.
- They would go on a stream of their own, with its own `seq`, never on the state stream. The 250 ms coalescing of STREAM.md §5 would not apply.
- There would be no `snapshot`. After a gap in `seq` or a lost connection, the receiver would close every open utterance (§8) and wait for the next `voice.start`.
- Whoever plays the sound would send `voice.clock` at the start, at every stall and jump, and about once a second. The face would be late by the network delay.
