# Avatar Spec: the performance file (PERFORMANCE)

Version 0.1.0-draft (2026-12-26). A companion to [Avatar Spec](SPEC.md) with its own version. It is a separate draft, not part of Avatar Spec 0.1. Status: draft, not released; anything here may change.

A **performance file** records a conversation so that it plays the same way every time: who spoke, what their mouths did, what was heard and where it was cut off. The voice messages in it are defined in [VOICE.md](VOICE.md). The file is a document of its own because it also holds state, and MAY hold any other event on the same clock.

The key words MUST, MUST NOT, REQUIRED, SHOULD, SHOULD NOT, RECOMMENDED, MAY and OPTIONAL are to be interpreted as described in BCP 14 when, and only when, they appear in all capitals.

---

To see a whole one, open [the file behind the five bodies on the site's Talking page](demo/wall/wall.ndjson).

## 1. Terms

*Player*, *utterance*, *position*, *open*, *broken* and *pointless* mean what they mean in VOICE.md. Times are milliseconds, by the rules of VOICE.md §3.

## 2. The file

A performance file is [NDJSON](https://github.com/ndjson/ndjson-spec): UTF-8, one JSON object per line. Lines with nothing but spaces, tabs and carriage returns are ignored. A writer adds no byte order mark; a player MAY accept one.

```jsonc
{"type":"performance","format":"avatarspec-performance/0.1-draft","durationMs":2400,"made":"scripted","cast":{"nova":{"name":"Nova"}}}
{"at":0,"type":"state.changed","agent":"nova","data":{"state":"speaking"}}
{"at":0,"type":"voice.start","agent":"nova","data":{"utterance":"u1","audio":"u1.flac","text":"Hi Bob."}}
{"at":0,"type":"voice.cues","agent":"nova","data":{"utterance":"u1","cues":[{"t":120,"d":200,"viseme":"aa"}]}}
{"at":2100,"type":"voice.end","agent":"nova","data":{"utterance":"u1","reason":"completed"}}
```

**The first line that is not ignored is the header.**

| Member | Required | Meaning |
|---|---|---|
| `type` | REQUIRED | `performance` |
| `format` | REQUIRED | `avatarspec-performance/0.1-draft`. §7 says which formats a player reads |
| `durationMs` | OPTIONAL | How long the performance is. If it is missing, or less than the last frame's `at`, the last frame's `at` is used |
| `title` | OPTIONAL | A name for people |
| `cast` | OPTIONAL | An object from id to `{ "name"?, "kind"?, "voice"?, "voiceLicense"? }`. `kind` is `agent` (the default) or `person`; a player treats any other string as `agent`. `voice` names the voice or model that made the sound; `voiceLicense` is its licence, as an SPDX id or an address |
| `made` | OPTIONAL | `recorded` (a conversation that happened) or `scripted` (written beforehand; nobody was recorded). A player treats any other string as if it were missing |
| `consent` | OPTIONAL, but see §6 | Text for people: who agreed to the recording, and to what use |

**Every other line is a frame**: a message with an `at`. Frames are in order of `at`; frames with the same `at` take effect in the order they are written.

- Besides the five voice messages, a file MAY hold any STREAM.md or SCENE.md event. A writer leaves off the `org.avatarspec.` prefix. A player MUST read a type the same with or without it.
- `state.changed` carries an expression (SPEC.md §4). In a file only `state` is REQUIRED, and it holds until the agent's next `state.changed`; there is no time to live, and no other event changes it. An agent with none is `idle`. A player passes on a state it does not know, and the host falls back by SPEC.md §5, or to `idle` if it knows no fallback. In a live session, states follow SPEC.md §3 as usual.
- A file SHOULD close every utterance. Any still open at the end of the performance is closed at that moment, as if by a `voice.end` with `reason` `completed` and no `heard`.

## 3. Playing and recording

- **What a file shows is a pure function of the file and a time.** Playing, seeking and replaying MUST agree. No frame has any effect before its own `at`, even though the player has already read it. A player MUST NOT use chance or the time of day to choose a mouth.
- A player that records a live conversation writes what happened, not what was planned: an utterance that was cut off is written with the `voice.end` that cut it. It MAY put the sound inside the file (§4), so the file plays with no network. If the player worked the shapes out itself (VOICE.md §5.1), it writes them as cues, so the file plays the same in a player that has no listener.

## 4. Where sound may come from

`audio` in a `voice.start` is a request to fetch something, written by whoever made the file. These rules also hold for a live `voice.start`. A player MUST check `audio` before fetching. It accepts exactly three forms:

1. **A relative path**, resolved against the address the file came from. It MUST NOT be empty, start with a slash, have a `.` or `..` segment, or contain a colon, a backslash, `%`, `?`, `#`, white space or a control character. URL parsers quietly drop some of those, which can turn a harmless-looking path into `../`. So the player MUST also check that the resolved address is inside the file's own folder.
2. **`data:audio/…;base64,…`** in any letter case, sound inside the file, used as it is written. Parameters such as `;codecs=opus` are allowed. Any other media type is refused. Whether the content is good is for the decoder. This form is for performance files. A live voice source MUST NOT send it: these messages never carry sound.
3. **An address that starts with `https://`, in any letter case, on an origin the host has chosen to allow**, compared by scheme, host and port. It MUST NOT contain a user name, a password, a backslash, white space or a control character. None are allowed by default, and nothing in the file can add one.

The address to fetch is the resolved one, as a URL parser writes it, without any user name or password the file's own address had. Everything else is refused, including `audio` that is written with `http:`, `file:` or `blob:`, `//host/path`, and a relative path when the file has no address.

A player MUST fetch without credentials, MUST NOT follow a redirect to an address this section would refuse (a page in a browser cannot look first, so it refuses all redirects), SHOULD NOT send a referrer when it runs in a web page, and MUST let the audio decoder, not the declared type, decide whether the bytes are sound. A player that fetches on a server also follows the server-side rules of SPEC.md §7.9.

**The hash.** `voice.start` MAY carry `sha256`: the SHA-256 of the sound's bytes, as 64 hexadecimal digits. A writer SHOULD add it. A player that checks it treats a mismatch as missing sound, and text that is not a hash matches nothing.

**Missing sound.** A refused address, or sound that cannot be fetched or decoded, does not break the file. The utterance is silent, its captions still show, and the mouth MAY still move. The player SHOULD say that sound is missing.

The same rules apply to any other address a player follows from a performance file.

## 5. Broken files, and limits

A player reading a file MUST refuse the whole file, before any sound plays, when any line is broken: a file is finished work, and a broken one is a mistake to report. Broken means what VOICE.md §9 lists, and also:

- a line that is not a JSON object;
- a frame with no valid `at`;
- a header that breaks the table in §2, its `cast` included: each id follows the rule for `agent`, and each entry is an object;
- a file with no header, or a format the player does not read (§7).

Pointless messages, unknown types and unknown members are ignored. A player that saves files SHOULD keep unknown types.

A player MUST have limits on the size of a file, its frames and the cues in one utterance, and refuses a file that goes past them. Every player MUST accept at least 8 MB, 10,000 frames and 10,000 cues, so that a file which plays in one plays in all. RECOMMENDED limits: 64 MB, 100,000 frames, and 100,000 cues in one utterance. Every frame counts, but cues in a message that is ignored do not.

A file can also name other files, or hold sound inside itself. A player MUST limit the size of each sound, the number of sounds, and how long it waits for one, and the same for anything else it fetches because a file names it. It SHOULD limit how much sound it unpacks, in all: 12 KB can unpack to 109 MB of silence. A sound counts again each time the file uses it, towards the number and towards what is unpacked. RECOMMENDED limits: 16 MB a sound, 500 sounds, 30 seconds for each, and 512 MB unpacked. Sound past a limit is missing sound (§4) and does not break the file.

A player whose files can bring pictures, such as faces for the cast, MUST also limit how many there are and how large they are in all, counted as it will draw them. It MAY refuse a file that goes past such a limit.

A file within a player's limits MUST NOT freeze it: while such a file loads and plays, the page or app still answers the person, and they can stop it. A picture's size does not show how slow it is to draw, so a player that opens files from strangers SHOULD use its own faces.

## 6. Privacy

- **A file carries what was said.** Words do so plainly, and mouth shapes partly give it away. Performance files are private by default, as voice messages are (VOICE.md §11).
- **A person can also be in the cast** (`kind` `person`), with utterances of their own. That file holds a person's voice and words, or stands in for them. A writer MUST NOT write one without `consent`. A player still plays a file that lacks it, and MAY say so. When nobody was recorded, `consent` says so.
- `title`, `consent`, names and voices are untrusted text under SPEC.md §8.2: shown as text, never as markup.
- `made` and `consent` are the writer's word. Nothing in a file proves them.

## 7. Versions

A released format names a major and a minor version only, such as `avatarspec-performance/0.1`, so a patch release never changes it. A player MUST refuse a major version it does not know, and before 1.0 a minor version too; from 1.0 it reads a newer minor version and ignores what it does not know. A format ending in `-draft` matches only itself.

## 8. Conformance

The vectors and cases are in [`conformance/voice/`](conformance/voice/), with those for VOICE.md. A player that only takes live messages skips the file vectors, and says so. A **file writer** conforms when everything it writes is valid under the schemas in [`schema/voice/0.1/`](schema/voice/0.1/) and breaks no rule in this document or in VOICE.md §9.
