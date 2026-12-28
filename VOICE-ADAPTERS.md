# Avatar Spec: voice service notes (VOICE-ADAPTERS)

Draft (2026-12-26). Informative: nothing here is a rule. A companion to [VOICE.md](VOICE.md).

**Every row on this page is from documents, not tried.** It comes from the services' own documentation, read in December 2026, and none of it has been tried on a live call. Services change, so check before you build.

## What services give

Services give one of three things. The table says how each becomes cues.

| What you get | From | How to convert |
|---|---|---|
| **Times by sound** | Azure Speech, Azure Voice Live, Amazon Polly, Inworld, Cartesia | Map each sound or service viseme to one of the 15 (see the maps below) |
| **Times by letter or word** | ElevenLabs; Google Cloud (marks only); LiveKit and Vapi pass on word times when the voice has them | Good for captions. For the mouth, letters must first become sounds, which needs rules for each language |
| **No times** | OpenAI Realtime, Gemini Live; most voices heard over WebRTC | Work the shapes out from the sound (VOICE.md §5.1), or use loudness with `open-close` |

## When to send what

**When you play the sound yourself,** which is every row but the last, the start and the finish are facts about your own player and not about the service. Send `voice.start` when the first sample leaves it, and `voice.end` `completed` when the last one has been heard. A service's own "done" usually comes earlier, when it has finished sending (VOICE.md §8).

| Service | Send `voice.start` on | Send `completed` on | Send `interrupted` on | Time counts from | To get `t` in ms | Status |
|---|---|---|---|---|---|---|
| ElevenLabs Agents (WebSocket) | your player's first sample | your player's last sample | `interruption` | the audio chunk | add the length of the audio before the chunk | from documents, not tried |
| Azure Speech | your player's first sample | your player's last sample | your own stop | the audio | ticks ÷ 10,000 | from documents, not tried |
| Azure Voice Live | your player's first sample | your player's last sample | OpenAI-style events | the audio | `audio_offset_ms` as it is | from documents, not tried |
| Amazon Polly | your player's first sample | your player's last sample | your own stop | the audio | `time` as it is; `d` is the gap to the next mark | from documents, not tried |
| Inworld | your player's first sample | your player's last sample | OpenAI-style events | each flush | seconds × 1,000, plus the audio before the flush | from documents, not tried |
| Cartesia | your player's first sample | your player's last sample | `clear` or `cancel` | not checked after a flush | seconds × 1,000 | from documents, not tried |
| Gemini Live | your player's first sample | your player's last sample | `output.interrupted` | no times | | from documents, not tried |
| OpenAI Realtime (WebRTC) | `output_audio_buffer.started` | `output_audio_buffer.stopped`, and then the sound still on its way | `output_audio_buffer.cleared` | no times | | from documents, not tried |

Two known doubts: ElevenLabs' documents and code disagree on whether WebRTC calls get letter times, and Cartesia does not say where time starts after a flush.

## Maps to the 15 shapes

Suggestions, for English, also from documents and not tried. They follow each service's published sound tables; nobody has judged the result on a face yet. Azure puts th in "thank" with t and d, and Polly puts n with t, so those come out as `DD`.

| Azure viseme id | Viseme | Azure viseme id | Viseme |
|---|---|---|---|
| 0 | `sil` | 12, 20 | `kk` |
| 1, 2 | `aa` | 5, 13 | `RR` |
| 3, 8 | `oh` | 14 | `nn` |
| 4 | `E` | 15 | `SS` |
| 6 | `ih` | 16 | `CH` |
| 7 | `ou` | 17 | `TH` |
| 9 | `aa` then `ou` | 18 | `FF` |
| 10 | `oh` then `ih` | 19 | `DD` |
| 11 | `aa` then `ih` | 21 | `PP` |

"Then" means two cues, each with half the time.

| Polly viseme (US English) | Viseme | Polly viseme | Viseme |
|---|---|---|---|
| `p` | `PP` | `i` | `ih` |
| `t` | `DD` | `r` | `RR` |
| `S` | `CH` | `s` | `SS` |
| `T` | `TH` | `u` | `ou` |
| `f` | `FF` | `@`, `e`, `E` | `E` |
| `k` | `kk` | `a` | `aa` |
| `l` | `nn` | `o`, `O` | `oh` |

**Another trap:** some speech engines give the time of p and b as the moment the lips open. The lips shut earlier. In one engine (Kokoro, through HeadTTS) every sound made with the lips came late: p, b, m, f and v. Starting them 60 ms earlier and ending them 40 ms earlier came closer to the sound. The same engine named the vowel in "wide" only by how it ends, so the mouth never opened wide. It also counted the pause after a word as part of the last sound, so the mouth hung open. Give a gliding vowel both its shapes, and end an open shape when the voice fades.

The services named here do not endorse this document.
