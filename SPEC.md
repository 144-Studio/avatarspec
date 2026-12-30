# Avatar Spec

**An open specification for agent avatars that show what the agent is doing.**

Version 0.1.0 (2026-12-24). Status: **draft series (0.x), published for review**. Steward: 144 Studio, LLC. Home: `https://avatarspec.org`.

This document is the core of Avatar Spec: the vocabulary of agent states, the expression record, the extension rule, the fidelity levels, the avatar package and its manifest, the host contract, and conformance. Two companion documents complete it: [STREAM.md](STREAM.md) (the state protocol: how a producer of agent state publishes it so any front end can drive any avatar) and [SCENE.md](SCENE.md) (position, facing and avatar-to-avatar interaction, a companion specification with its own version). [ADAPTERS.md](ADAPTERS.md) maps common agent runtimes onto the vocabulary. JSON Schemas are in [`schema/0.1/`](schema/0.1/). A reference resolver with test vectors is in [`resolver/`](resolver/).

The key words MUST, MUST NOT, REQUIRED, SHALL, SHALL NOT, SHOULD, SHOULD NOT, RECOMMENDED, MAY and OPTIONAL in this document are to be interpreted as described in BCP 14 ([RFC 2119](https://www.rfc-editor.org/rfc/rfc2119), [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174)) when, and only when, they appear in all capitals.

---

## 1. Overview

### 1.1 What this is

Avatar Spec lets an AI agent have an avatar that shows the agent's live state, in any host, at any fidelity, with no code written for the pair. It defines:

- a small **vocabulary** of what an agent can be doing (`idle`, `thinking`, `working`, `speaking`, `listening`, `needs-you`, `error`, `offline`), with precedence and time-to-live rules, moods and one-shot events, and a rule for adding values without breaking anyone;
- the **expression** record that carries a resolved state to a renderer;
- four strictly nested **fidelity levels**, from a still image (L0) through animated loops (L1) and embodied sprites (L2) to rigged 3D characters (L3);
- the **avatar package**: a folder or archive with an `avatar.json` manifest, in two kinds, `instance` (one character) and `generator` (a renderer that gives any identity a face);
- the **host contract**: what any program that shows avatars must do to load any conforming package safely and accessibly;
- **conformance**: how a package or a host says, truthfully, which level it meets.

### 1.2 What this is not

Avatar Spec does not define an image, animation or model format. It profiles existing ones (PNG, animated WebP, APNG, a Lottie subset, sprite atlases, glTF with VRM 1.0). It does not define a world, a physics model, voice, or identity. A face is not proof of who an agent is (§12). It does not tell a host how its UI should look.

### 1.3 Design principles

1. **A state is a fact about the agent, never an instruction to a renderer.** `needs-you` means "a person must act before this agent can continue". How that looks is the package's business.
2. **Three layers, kept apart.** Semantic (facts), presentation (how a package renders facts), scene (where an avatar is and what it does with other avatars). Each has its own vocabulary and version.
3. **Nothing is ever required.** Every extension value names a core fallback; a host that knows nothing beyond the core still renders every avatar correctly, only plainer.
4. **Strictly nested levels.** A package at level *n* carries everything a level *n−1* host needs, so no pairing is ever "unsupported".
5. **Stable names never change.** Once a vocabulary value is stable it keeps its name and meaning forever; mistakes are deprecated, not removed.
6. **Must ignore unknown.** Unknown members, values, types and extensions are ignored, never fatal.
7. **Declarative first.** Images, animation files and models are data. Renderer code is optional, sandboxed, and refusable.
8. **Readable without colour or motion.** Every state reads by form or glyph and has a text alternative.

### 1.4 Terminology

- **Agent**: the thing whose state is shown. Identified to a host by an opaque string (its *agent id*).
- **Producer**: a program that knows an agent's state and publishes it (a chat platform, an agent framework, a runtime).
- **Host**: a program that shows avatars (a desktop app, a chat UI, a terminal, a 2D office, a 3D world). A host may also be a producer.
- **Avatar package** (or **package**): a folder or archive with `avatar.json` at its root.
- **Renderer**: the code or asset set that draws a package; may be the host's own loader for declarative assets or a sandboxed module shipped by the package.
- **Expression**: the resolved record of what to show right now (§4).
- **Claim**: a raw fact a producer knows (a session is streaming text; a person must approve a tool call) before resolution.
- **Resolver**: the logic that turns claims into one expression (§3.6, `resolver/`).
- **Level**: one of L0, L1, L2, L3 (§6).

---

## 2. Layers

| Layer | Question | Writer | Reader | Where defined |
|---|---|---|---|---|
| **Semantic** | What is the agent doing? | producer | every host | this document, §3–§5 |
| **Presentation** | How does this avatar show it? | package | host renderer | this document, §6–§8 |
| **Scene** | Where is it, which way does it face, what is it doing with others? | a host that has a space | hosts with a space | SCENE.md |

A conforming implementation MUST NOT let a presentation concern leak into the semantic layer (a state MUST NOT name a clip, a colour or a glyph) and MUST NOT require scene data to render a face.

---

## 3. The core vocabulary

### 3.1 States

Eight states. Names are lowercase ASCII, hyphenated, and are stable (§10.2).

| State | Meaning (the fact) | Set by | Default TTL |
|---|---|---|---|
| `idle` | Can take a turn; nothing is running | producer, or lapse of another state | none |
| `listening` | Input is arriving for it (a person is typing to it, audio is streaming in) | producer | 30 s |
| `thinking` | A turn is running with no visible output yet (reasoning, planning) | producer | 120 s |
| `working` | A turn is running tools or long work | producer | 120 s |
| `speaking` | A turn is streaming output a person can read or hear | producer | 120 s |
| `needs-you` | Blocked on a person: an answer, an approval, a sign-in, a choice | producer | 86 400 s (24 h) |
| `error` | The last turn failed and nothing has cleared it | producer | none (until the next turn or an explicit clear) |
| `offline` | Cannot take a turn: paused, runtime unavailable, disconnected | host or producer, from a real inability to run | none |

A producer MUST NOT infer `offline` from last-seen or quiet time. `offline` means the agent cannot run now, not that nobody has heard from it.

### 3.2 Precedence

When several states are true at once, the shown state is the first in this list:

```
offline > error > needs-you > speaking > working > thinking > listening > (mood) > idle
```

An extension state (§5) has the precedence of its declared core fallback.

### 3.3 Time to live

- Every claim MAY carry a `ttl` in seconds. When absent, the default from §3.1 applies.
- A claim whose `since + ttl` is in the past is **lapsed** and MUST be ignored by the resolver. A lapsed busy state falls to `idle`, never to `offline`.
- Producers MUST renew a live claim at or before half its TTL (for `thinking`, `working` and `speaking` with the 120 s default, at least every 60 s), by re-sending it or by a heartbeat (STREAM.md §5). A renewal of the same state MUST NOT produce a new `state.changed` event; it extends the TTL.
- Hosts MAY shorten a TTL. Hosts MUST NOT lengthen one beyond the producer's value.
- **Claim hygiene.** A `ttl` that is not a finite, non-negative number is invalid: the default applies and the resolver warns. A claim whose `since` does not parse as RFC 3339 or as a millisecond count within the JavaScript `Date` range, or that lies more than 5 s in the future by the resolver's clock, is dropped with a warning. A resolver MUST NOT throw on a bad claim, and one bad claim MUST NOT change the result for any other agent. Over a stream, a consumer computes a claim's remaining life from the producer's own `time` and `since` and counts down on its own clock from arrival (STREAM.md §4); it never compares `since` with its own clock, so skew between the two cancels. The reference resolver's vectors R1–R5 cover these cases.

### 3.4 Attention, cause and detail

**`attention`** qualifies `needs-you`. One of:

| Value | Meaning | Glyph hint |
|---|---|---|
| `input` | an answer or more information is needed | `?` |
| `approval` | a permission is needed | `!` |
| `auth` | a sign-in or credential is needed | `!` |
| `select` | a choice from offered options is needed | `?` |
| `alert` | a person should look at something | `!` |

A host MUST treat an unknown `attention` as `alert`. The glyph column is the rule for marks and badges: `?` when the agent needs an answer or a choice (`input`, `select`), `!` when it needs approval, a sign-in or attention (`approval`, `auth`, `alert`). A package picks its mark per attention through `renderer.attentionMarks` (§7.3); the host's badge follows the same column (§8.2).

**`cause`** qualifies `error` and `offline`. For `error`: `failed`, `refused`, `timed-out`, `cancelled`, `stuck`. For `offline`: `paused`, `unavailable`, `limit`, `disconnected`. Unknown causes MUST be ignored (the state still applies).

**`detail`** is an optional, ephemeral, free-text verb of at most 50 characters ("Searching the repo"). It is replaced by the next claim for the same agent, MUST NOT be stored by hosts beyond the current expression, and MUST NOT be relayed outside the producer's trust boundary without the agent's or operator's opt-in. A host MUST strip control characters (C0, C1 and DEL) and bidirectional formatting characters (U+061C, U+200E, U+200F, U+202A–U+202E, U+2066–U+2069, U+FEFF) from `detail` and truncate it to 50 characters counted in code points, not UTF-16 units; a `detail` that is empty after cleaning is treated as absent.

### 3.5 Moods and events

**Moods** are overlays an agent or its operator chooses. Core moods: `glad`, `curious`, `sheepish`.

| Mood | What the agent is expressing |
|---|---|
| `glad` | It's pleased with how something went, such as finished work or good news |
| `curious` | Something has caught its interest, and it would like to know more. If it can't go on without an answer, that is `needs-you` |
| `sheepish` | It's a little embarrassed about a small slip of its own. If the turn failed, that is `error` |

- A mood is shown only while the resolved state is `idle`. A runtime state always wins.
- Default TTL 600 s; maximum 3 600 s. A host MUST clamp a longer mood TTL to 3 600 s.
- A mood claim MUST carry a `reason` (at most 140 characters, cleaned and counted as `detail` is in §3.4; a `reason` that is empty after cleaning counts as absent, and the claim is ignored). This rule is for a mood **claimed** to a producer or host. A mood that arrives already resolved in a stream expression (the public profile of STREAM.md §8 carries no `reason`) MUST be accepted as resolved by the producer; a consumer does not re-apply the reason rule. It is the hover caption for the agent's own people. Hosts MUST treat `reason` as private by default (§12). A mood claim without a `reason` MUST be ignored.

**Events** are one-shot gestures. Core events: `celebrate`, `greet`.

- An event is live for at most 3 s from its `since`; hosts MAY end it sooner when the package's clip ends.
- `celebrate` resolves into the mood `glad` (default TTL) when it ends. `greet` resolves into the current state.
- Events never change the resolved `state`.

### 3.6 Session aggregation

An agent may run several sessions at once. A producer that knows sessions MUST resolve per session and then:

1. The agent-level state is the highest-precedence resolved state across live sessions.
2. Ties are broken by the most recent `since`.
3. The expression MAY carry `sessions`, a map from state to the count of sessions in that state, and `session`, the id of the session whose state won.

A consumer that receives only per-session claims MUST apply the same rule. The reference resolver implements it.

### 3.7 Sources

Every claim names its `source`: `runtime` (derived from the agent's execution), `agent` (chosen by the agent, for example a mood), or `operator` (set by a person who runs the agent). Runtime states beat agent-chosen moods by §3.5; an operator MAY pin a resting mood, subject to the same precedence.

### 3.8 Considered and rejected

- **`away`, `busy`, `dnd`**: human presence modes with no agent fact behind them.
- **`unknown`**: a consumer with no claims renders `idle` and labels the avatar by name alone; an explicit `unknown` becomes a lazy default and invites inference from silence.
- **Free-text states**: `detail` and `reason` carry text; the vocabulary stays closed so renderers can draw it.

### 3.9 Expression tiers

The vocabulary has three tiers, so a package can be as plain or as rich as its fidelity allows and a host can always fall back one tier:

- **Tier 1, semantic** (this section): states, moods and events. Every package and host speaks it. A host that can show only characters uses the emoji fallback in `registry/expressions.json` (`needs-you` is `❗`, or `❓` for `input` and `select`; `error` `⚠️`; `offline` `💤`; `thinking` `🤔`; `working` `⚙️`; `speaking` `💬`; `listening` `👂`; `idle` `🙂`; moods `😊 🧐 😅`; `celebrate` `🎉`; `greet` `👋`).
- **Tier 2, presets** (L3, and expressive L1 packages): the VRM 1.0 expression presets `happy`, `angry`, `sad`, `relaxed`, `surprised`, `neutral`, the visemes `aa`, `ih`, `ou`, `ee`, `oh`, and `blink`, `blinkLeft`, `blinkRight`, `lookUp`, `lookDown`, `lookLeft`, `lookRight`. `body.expressions` (§7.6) maps states, moods and events to weighted presets; the default map is `registry/expressions.json`.
- **Tier 3, blendshapes** (OPTIONAL, L3): the 52 ARKit blendshape names in a `body.blendshapes` map, for packages driven by face tracking or audio. FACS action units are informative background, not a wire format.

Lower tiers are derived, never required: a host with only tier 1 shows the still; a tier-3 host without tier-3 data drives the presets. Stability follows §5.4: the tiers themselves are stable; new presets or blendshape names enter through the registry at `experimental`.

---

## 4. The expression record

The expression is what flows into a renderer and over the stream.

```jsonc
{
  "state": "needs-you",                         // REQUIRED: a core state or an extension value
  "attention": "approval",                      // OPTIONAL, needs-you only
  "cause": null,                                // OPTIONAL, error and offline only
  "detail": "Waiting for deploy approval",      // OPTIONAL, ≤ 50 chars, ephemeral
  "mood": null,                                 // OPTIONAL: a core mood or extension value, or null
  "event": null,                                // OPTIONAL: a core event or extension value, or null
  "since": "2026-12-23T18:30:02.117Z",          // REQUIRED: RFC 3339 UTC, when this state began
  "ttl": 86400,                                 // OPTIONAL: seconds; absent = default for the state
  "source": "runtime",                          // REQUIRED: runtime | agent | operator
  "reason": null,                               // OPTIONAL: moods only; private by default
  "seq": 42,                                    // REQUIRED on the stream; OPTIONAL when handed to a renderer
  "session": "chat:7f3a",                       // OPTIONAL: the session whose state won
  "sessions": { "needs-you": 1, "working": 2 }  // OPTIONAL: the aggregate's inputs
}
```

Schema: [`schema/0.1/expression.json`](schema/0.1/expression.json). Readers MUST ignore unknown members and MUST apply the claim hygiene of §3.3–§3.5 before resolving. A renderer SHOULD also receive the previous expression and the time elapsed in it, so it can transition from where it actually is.

An idle agent with a result this person hasn't opened yet:

```jsonc
{
  "state": "idle",
  "unread": true,                                // OPTIONAL, idle only: a finished result this person hasn't looked at (§4.1)
  "since": "2026-12-23T18:42:10.004Z",
  "source": "runtime"
}
```

### 4.1 Unread results (experimental)

`unread` is `true` when the agent has finished something for a person and that person has not looked at it yet. It sits beside `idle`, with or without a mood. In any other state a reader ignores it. `false` and absent mean the same.

- **It belongs to one person, not to the agent.** Two people looking at the same agent can have different values, and one person reading a result does not clear it for the other.
- **Who sets it.** The producer, for the person a stream or snapshot is for, when a turn ends with a result that person has not seen. With several sessions, it is `true` if any of them has such a result. A producer that cannot tell which person it is sending to MUST leave it out. An agent, a package or a renderer module never sets it.
- **Who clears it.** The producer, once the person has opened the result. An avatar being on the screen does not count as looking. A host tells the producer that a result was opened through the producer's own API; this specification has no message for that. A producer MAY also clear it after a time it chooses.
- **While the agent works again,** the flag is left out. If the earlier result is still unseen when the agent is next `idle`, it comes back.
- **Several devices.** The producer keeps it per person, so opening the result on one device clears it on all of them. A host MAY work it out by itself when the producer does not send it. It then holds only for that host, and maybe only for that device.
- **How a host shows it.** With a small mark of its own that differs in shape from the attention badge (§8.2), since nothing is blocked, and in words in the avatar's label, for example "Scout, new result". The package's picture for `idle` does not change.
- **It is private.** It shows when a person reads. A producer MUST send it only on a stream or snapshot for that person, inside its trust boundary as well as outside, and only to a host that has asked for it through the producer's own API. Asking for it is not the person's opt-in. It is not part of the public profile (STREAM.md §8), is never handed to a third-party renderer module, and MUST NOT leave the producer's trust boundary unless that person has opted in. The opt-in belongs to the person whose reading it shows, not to the agent or its operator, and it never adds `unread` to the public profile or to what a module receives. The opt-in is off by default, is given for one app at a time, and can be withdrawn. It is a recorded producer setting, never something a stream frame, a package or a consumer can switch on. It comes on top of the opt-in for publishing the agent's live state (STREAM.md §8).
- **What a host that asks for it takes on.** It MUST NOT pass `unread` on to anyone else or keep it after the expression is replaced. It SHOULD NOT show it on a screen that several people share.

The resolver (§3) does not read or produce `unread`. Whoever sets it adds it to the resolved expression.

---

## 5. Extensions

### 5.1 Syntax

An extension state, mood or event is written `<namespace>:<name>`.

- `namespace` is either a registered short token (`[a-z][a-z0-9-]*`, e.g. `dorkos`) or a reverse-DNS name (`[a-z0-9-]+(\.[a-z0-9-]+)+`, e.g. `com.example`).
- `name` is `[a-z][a-z0-9-]*`.
- Core values have no namespace. The namespaces `avatarspec`, `as` and `core` are reserved.

### 5.2 The fallback rule

Every extension value MUST declare a core fallback of the same kind (a state falls back to a state, a mood to a mood, an event to an event, or to `null` for moods and events). A host that does not know the value MUST render the fallback. A host that knows it MAY render the value. An extension state inherits its fallback's precedence and default TTL.

A value with no declared fallback is invalid. A producer MUST NOT emit it; a consumer that receives one MUST treat it as its best guess from context or, failing that, ignore the claim.

### 5.3 Where fallbacks are declared

- **In the package manifest** (`states`, `moods`, `events` members, §7), for values the package can draw.
- **In the stream's snapshot** (`vocabulary`, STREAM.md §3), for values a producer emits.
- **In the registry** (`registry/values.json`), for values at stage `beta` or above.

A claim MAY also carry `fallback` inline for unregistered values.

### 5.4 Registry and stages

The spec repository keeps `registry/namespaces.json` (who owns a short namespace) and `registry/values.json` (known extension values with fallbacks, owners and stages). Registration of a vendor namespace is first come, first served, with a one-line description. Values move through four stages:

| Stage | Meaning | To enter |
|---|---|---|
| `experimental` | in use by its owner | registration |
| `beta` | documented, fallback fixed | a short written description and one implementation |
| `stable` | safe to depend on | two independent interoperating implementations and a conformance scenario |
| `core` | part of the vocabulary itself | `stable` plus a minor version of this specification |

An identifier never changes when its stage changes. A breaking change to an extension value is a new identifier, never a new meaning for the old one.

### 5.5 New members, not only new values

The same rule covers new axes: a namespaced member on the expression (`"com.example:voice": {...}`) or in the manifest is ignored by hosts that do not know it. Members without a namespace are reserved for this specification.

---

## 6. Fidelity levels

### 6.1 The four levels

| Level | Name | A conforming package MUST contain | A conforming host MUST do |
|---|---|---|---|
| **L0** | Still | One still per core state, or at least `idle`; PNG REQUIRED (64 and 512 px, or a vector); SVG OPTIONAL; `label` per state | Show the still for the resolved state; draw the standard attention badge (§8.2) for `needs-you`, `error` and `offline` when the package lacks them; honour labels |
| **L1** | Animated | L0, plus one loop per core state in animated WebP or APNG (frame 0 = the state's rest pose, ≤ 5 s, seamless, ≤ 3 flashes/s); OPTIONALLY an animated SVG (CSS animation only, §7.4), a Lottie subset file, a dotLottie or Rive file, or a renderer module; OPTIONAL moods and events; a small variant that reads at 16–24 px | Play animated WebP and APNG (REQUIRED); MAY play animated SVG (through an image element only; to hold frame 0 it draws one frame to a canvas or shows the L0 still), the Lottie subset, Rive and renderer modules and MAY refuse them; hold frame 0 under reduced motion; obey the motion budget (§8.4) |
| **L2** | Embodied 2D | L1, plus a `body` block (§7.6): facings (1, 2, 4 or 8), locomotion clips (`locomotion.idle`, `locomotion.walk`, OPTIONAL `locomotion.run`), the core states as body clips, interaction clips it can act out; a sprite atlas (Aseprite or TexturePacker JSON) or a skeletal file | Everything in L1, plus place and move the avatar from scene events, derive facing from velocity with hysteresis, run the interaction handshake (SCENE.md) |
| **L3** | Rigged 3D | L2's assets or pre-rendered L1 loops as fallback, plus a glTF 2.0 file with a humanoid rig (VRM 1.0 RECOMMENDED), clips named for the core states and locomotion, expressions mapped to moods, a declared budget sub-tier (§8.4) | Load the model, map states to clips with blending, drive expressions, honour the budget, render a 2D package as a billboard card in the scene |

### 6.2 Nesting

A package at level *n* MUST include everything a level *n−1* host needs. A package MUST include L0.

### 6.3 Negotiation

`level = min(host.maxLevel, package.maxLevel)`. Within a level, the host picks the first asset format it supports from the package's preference-ordered list. There is no handshake.

### 6.4 Fallback in both directions

- A 2D host shows a 3D package's L0 still or L1 loop.
- A 3D host shows a 2D package as a **card**: the L1 loop (or L0 still) on a flat quad facing the camera, moved by the scene layer like any body. The card's size is the package's `card.height` if declared, else 1.6 units.

---

## 7. The avatar package

### 7.1 Form

A package is a directory, or a ZIP archive of that directory, with `avatar.json` at its root. File references in the manifest are relative to the root and MUST NOT escape it: a path MUST contain no scheme or colon, no backslash, no `%` (a URL parser reads `%2e%2e/` as `..`), no leading slash and no `.` or `..` segment, and a host MUST resolve every path against the package root and refuse the whole manifest if any resolved path lies outside it. A schema-valid path is not yet a safe path; the check is the host's. Schema: [`schema/0.1/avatar.json`](schema/0.1/avatar.json). A manifest MAY carry `$comment` members, which hosts ignore.

### 7.2 Common manifest members

| Member | Type | Required | Meaning |
|---|---|---|---|
| `$schema` | URI | SHOULD | `https://avatarspec.org/schema/0.1/avatar.json` |
| `avatarSpec` | string | REQUIRED | the specification version this manifest targets, `"0.1"` |
| `kind` | `instance` or `generator` | REQUIRED | §7.3 |
| `id` | URI | REQUIRED | a stable id for the avatar or generator; `urn:avatarspec:<generator>:<seed>` RECOMMENDED for generated avatars |
| `name` | string | REQUIRED | display name |
| `description` | string | OPTIONAL | |
| `levels` | array of `L0`–`L3` | REQUIRED | levels present; MUST include `L0` |
| `label` | object | REQUIRED | per-state text alternative templates; `{name}` is substituted; keys are core states and declared extension values; a value MAY be an object keyed by BCP 47 language tag |
| `color.ground` | `#RRGGBB` | OPTIONAL | one colour a host may use for chrome (rings, borders) |
| `states`, `moods`, `events` | object | OPTIONAL | extension values this package can draw: `{ "acme:dancing": { "fallback": "celebrate", "label": "{name}, dancing" } }` |
| `assets` | object | instance: REQUIRED | per-level asset sets (§7.4) |
| `body` | object | L2/L3 | §7.6 |
| `motion` | object | OPTIONAL | `reducedMotion`: `frame0` (default) or `none`; `maxFps` |
| `budget` | object | OPTIONAL | declared sizes per level; L3 `tier`: `lite`, `standard` or `rich` |
| `license` | object | REQUIRED | `code` and `art` as SPDX ids or `"TBD"`; OPTIONAL `url`, `marks` (relative file or URL), `permissions` (§7.7) |
| `integrity` | object | SHOULD | file path → Subresource Integrity string (`sha256-…`, `sha384-…`, `sha512-…`) |
| `card` | object | OPTIONAL | `height` in scene units for the 3D billboard fallback |

Unknown members MUST be ignored. A manifest that fails schema validation MUST be rejected whole, at the point where a host admits a package (build or ingestion); a renderer MAY rely on that having happened and check only the members it uses (§8.6).

`display` (OPTIONAL): `{ "minPx": 48, "below": "badge" }`, the smallest rendered size at which the package's states read by eye (default 16). Below it a host shows only its own badge and label over the still (`badge`) or uses its fallback generator (`fallback`). A package that passes the 24 px gate (§7.3 rule f) only at larger sizes sets this and ships as large-size only.

### 7.3 Kinds

**`instance`**: the assets for one avatar. `assets` is REQUIRED.

**`generator`**: produces an avatar for any identity from a seed. REQUIRES `seed` and at least one of `renderer` or `urls`:

- `seed`: `{ "input": "name" | "id", "normalize": "none" | "simple" | "<vendor>/<name>/v<n>", "derive": "sha256" | "none", "prefix": "<string hashed before the input>" }`. `normalize` names a documented normalisation of the input before hashing: `none` (the string as given), `simple` (Unicode NFKC, then case fold, then trim, then runs of whitespace collapsed to one space), or a vendor's documented rule such as `blockbuddies/name/v1`; `registry/normalizations.json` lists them, and a host MUST refuse a name it does not know. `derive` says how the normalised input becomes the seed. `sha256` hashes `prefix` and the input together and is RECOMMENDED. `none` uses the input as it is, without `prefix`, for a generator whose faces already depend on the exact name. It is only for `input` `name`: the name then reaches the renderer and any URL in readable form, so a host SHOULD use it only with a public name (§12). Without a public name, a host SHOULD ask for one or not use the package. A host that puts the name in a URL SHOULD percent-encode it as one path segment, and SHOULD refuse `.` and `..`. When `input` is `id`, `derive` MUST be `sha256`, so that the raw agent id never reaches a renderer (`init.identity`, §8.3) or a URL (§12). `seed.defaultName` (OPTIONAL) says how a host names an agent that has no name yet and where it keeps the result: `{ "from": "id", "rule": "<documented naming rule>", "prefix" | "label": "<domain separation>", "persist": "<the field the host stores the name in>" }`. The derivation is always one-way (`sha256` of the id, then the rule), and a rule MUST NOT be able to spell the id back into the name. Domain separation is REQUIRED in one of two forms: `prefix`, a domain string hashed before the id (`sha256(prefix + id)`), or `label`, a frozen label the rule mixes into its own derivation from `sha256(id)` (as Block Buddies' nickname stream does); with `label`, the bare hash MUST never be emitted, stored or placed in a URL, and only the derived name leaves the rule. Either way the value never equals another party's unprefixed `sha256(id)`. The host derives the name once, stores it, and seeds from the stored name from then on, so a private agent id never reaches a URL (§12) and a rename is a deliberate face change, never an accident.
- `renderer`: `{ "type": "<generator type>", … }`. `type` is `module` or a registered declarative generator type with its major version (`dicebear-definition/3`); the list of types is a registry (§13), not a closed enumeration, so `rive`, `dotlottie` and others can be added without a schema break. A `module` renderer (`entry`, `api: "avatarspec-renderer/0.1"`, `sandbox`, `integrity`, `version`) implements the renderer bridge (§8.3).

  **Declarative generators with state overrides** (`dicebear-definition/3`). A DiceBear style definition (definition schema 3.x, core 11) gives every seed a face but has no notion of state. Avatar Spec adds states as **option overrides**, using nothing the core does not already do:
  - `renderer.definition`: the relative path of the definition JSON this package renders with: an unmodified copy of a DiceBear style, or a **remix** of one (below). `renderer.core`: the core major it targets (`"11"`). `renderer.upstream`: `{ "style": "lorelei", "version": "11.2.1", "license": "CC0-1.0", "url": "…" }`, the style the definition derives from, for attribution and for the idle test. `renderer.options` (OPTIONAL): a base options object applied to every state (a fixed background, for example). `renderer.descriptor`: the relative path of the style's `options.json` descriptor (the typed list of every option and value the style accepts), against which `options` and every `expressions[S]` MUST validate. `renderer.expressionParts`: the only components a state may pin (Lorelei `["eyes", "eyebrows", "mouth"]`; Open Peeps has the one combined `expression`).
  - `renderer.expressions`: a map from a core state, mood or event to a **DiceBear options object**, valid against the style's `options.json` descriptor: variant pins (`"eyesVariant": ["closed"]`; a list of candidates is a seed-stable choice among them), probabilities (`"glassesProbability": 100` forces an optional part, `0` removes one), animation switches (`"blinkAnimation": true`), and colour groups that no identity group is constrained against. Rendering state S is, in the JS core's terms, `new Avatar(definition, { seed, ...options, ...expressions[S] })` on any vanilla core, in every language the core ships in. A state absent from `expressions` falls back to `idle` plus the host badge (§8.2), so a plain definition with no `expressions` is valid at L0.
  - Why no new algorithm: the core draws every decision from its own pseudo-random stream keyed by `seed + ":" + key` (`eyesVariant`, `eyesProbability`, each colour group, …), so pinning or narrowing one component cannot move any other component's pick, and the parts a state leaves alone are identical in every state by construction.
  - Rules, each a conformance test (§9.1): (a) with animation options off, `idle` MUST render identical to the upstream style at the pinned version for 1,000 test seeds, the `<metadata>` element excluded (DiceBear writes remix attribution there); a remix that moves a blend mode or an opacity under rule (e) is compared by its pixels instead: in one browser that draws the upstream style correctly, each of the 1,000 stills MUST equal the upstream still pixel for pixel, and the package's check results name the browser, its version and the size drawn; with animation on, frame 0 MUST equal that still (test: at t = 0 every animated wrapper sits at the identity transform with opacity 1, and the output with `<style>` and the wrappers stripped is byte-equal to the still; a pixel diff cannot serve, because a paused animated layer rasterises separately); (b) between any two states only the components in `expressionParts` MAY differ, and `expressions[S]` MUST name nothing outside `expressionParts` except the probability of a state-only component and animation switches; (c) `expressions` MUST NOT use `tags` (tags are global per category and inconsistently applied across styles, and would move identity parts); (d) a pinned variant MUST NOT carry `hides` that removes an identity part, and a state MUST NOT set a colour group that an identity group is constrained against through `contrastTo` or `notEqualTo`; (e) a remix MUST add new variants at `weight: 0` and new components at `probability: 0`, MAY add `animations` timelines to existing elements and components, and MAY retime a timeline the style already ships (a timeline emits nothing until its `<name>Animation` switch is on, so the still is unchanged either way), and MUST NOT change, remove or reweight existing variants or touch their geometry, colours or probabilities, since a weight above 0 re-maps that component for some seeds; as the one exception, a remix MAY move a blend mode or an opacity from an element to the reference that encloses it, repeating that reference once for each if there are several, so that more browsers draw the style correctly: it adds no part and no colour, every choice made from the seed stays the same, and the package's `origin` MUST say so; (f) the core states other than `listening` SHOULD be tellable apart at 24 px, judged by eye on the sample seeds in `conformance/`, in light and dark (the pilot's acceptance gate); `listening` is exempt, being short-lived (30 s TTL) and shown by the host's typing indicator anyway. A package that passes only at larger sizes declares `display.minPx` (§7.2) and ships as large-size only.
  - **Remix**: state-only art (closed eyes, a talking mouth, a `zzz` or `?` mark) and per-state timelines live in a remixed definition built under rule (e); DiceBear's own metadata records "Remix of …". A remix keeps `meta.creator` as the original artist, so that rights line keeps crediting them, and names the remixer in `upstream.remixer` and in the definition's `$comment`. Motion uses the definition schema's `animations` (keyframe timelines on `translateX`, `translateY`, `rotate`, `scaleX`, `scaleY` and `opacity`, switched per state through `<name>Animation` options; the core honours `animationRespectReducedMotion`). Each state timeline's first keyframe MUST be the rest transform and its animation fill MUST be `none`, so that frame 0 equals the still; the converter checks both. Only SVG output animates; raster output shows the rest frame. Moves come in two kinds, both defined with timings in the registry's `motion.json`. **Part timelines** (`blink`, `look`, `talk`, `nudge`) live in the remix as `animations` on the eyes, mouth or mark elements and are switched per state by `<name>Animation` options. **Whole-tile moves** (`tilt`, `bob` and the registry's others) cannot live in a definition: these styles split the head across several elements, each rotating about its own box, and a wrapper `<g>` would change idle's SVG. So they are the **host's job**, applied as a CSS transform on the rendered image, the same for every style and on one clock; they come out of the style entirely. The standard host moves are `tilt` (3°, or 6° for `curious`, over 200 ms, then **held**, never returned) on `thinking` and `curious`, and `bob` (one 4 % hop over 500 ms, once on set, never a loop) on `glad` and `greet`; a host SHOULD apply them to every package. `renderer.hostMotion` (OPTIONAL) overrides them per state with moves from the registry, and an empty list switches a state's move off. The converter does not bake host moves into the L1 loops: they are applied live by the host on top of any loop, so a package's samples show part timelines only. Two more members complete the picture: `renderer.attentionMarks` maps each `attention` value to the mark variants a state may show (the host still draws its own badge over unreviewed packages, §8.2), and `renderer.talkFrames` names the `open` and `closed` mouth variants the converter alternates at about 4 Hz for `speaking`, since a live core cannot swap variants on a timer and instead holds `open` under the `talk` timeline; the frame swap also moves parts a timeline cannot reach, such as a mask inside `<defs>`. The package's own standard move is `blink`, a part timeline, where the style allows it (Moods ships one; Open Peeps' combined face part cannot); under reduced motion every move holds the rest frame.
  - **L1 without a core**: a converter renders each state's animated SVG and bakes it into animated WebP or APNG (frame 0 = the state's rest pose), then declares a normal L1 asset set or `urls` template; `renderer.bake` (OPTIONAL) holds the baking parameters (`seconds`, `fps`). Hosts with a core render live; hosts without one use the baked sets. Neither path runs package code, but the output is still **untrusted SVG**: a definition, and a stranger's remix above all, carries the markup of every component, and the core builds its SVG string from it. A host MUST apply the §7.4 SVG content rule to every SVG fragment in a definition and to all SVG it generates from one, MUST render generator output only through an image element or a canvas, never as DOM (which also keeps two renders of one seed in different states from sharing symbol ids, since the core suffixes ids per seed, not per state), and MUST NOT fetch `upstream.url` at render time. Validating against `descriptor` is a format check, not a trust check, since the package supplies its own descriptor. Only a definition the host itself vendors and reviews MAY be inlined. An animated SVG (CSS animation only, under the §7.4 SVG rule) is an OPTIONAL L1 format (§6.1), since that is DiceBear's native animated output; a host renders it only through an image element or a canvas, never as DOM.
  - Hosts SHOULD store the resolved identity record (`Avatar.toJSON().options`: every picked variant, colour and transform) per agent and render states from it, because DiceBear says a fix within a major can change some avatars; with the record, only the pinned components change between states and a face a person already knows stays put. A host MUST NOT move a package to a newer upstream version on its own: `upstream.version` is part of the package's pin, and changing it is a new package version (§10).
  - Block Buddies is not a definition: its derived palette with contrast floors, incircle eye fitting, cross-block rules and procedural states live in code, so it stays `module` plus `urls` and exports instance packages.
- `urls`: URL templates for pre-rendered assets a host fetches **through its own proxy** (§8.5; a viewer's browser is never pointed at them), with `{hash}`, `{variant}`, `{mode}`, `{size}` placeholders. `index` (REQUIRED with `urls`) is a template for a per-avatar `index.json` listing every file with its `sha256`; a host MUST verify each fetched file against it and MUST refuse a file the index does not list. `"immutable": true` says the content at a URL never changes. *Informative: a render service that computes avatars on demand (`GET …/{seed}/{mode}.svg`) is just a `urls` template whose files are generated; it needs the same index and hashes, which a deterministic renderer can produce.*

### 7.4 Asset sets

```jsonc
"assets": {
  "L0": {
    "formats": ["image/svg+xml", "image/png"],              // preference order
    "files": { "idle": "tile-idle.svg", "needs-you": "tile-needs-you.svg" },
    "sizes": { "image/png": [64, 128, 512] },               // {file}-{size}.png
    "purpose": ["any", "maskable"]                           // §7.5
  },
  "L1": {
    "formats": ["image/webp", "image/apng"],
    "loop": { "seconds": 3.0, "frame0": "rest" },
    "files": { "idle": ["pad-idle-a-512.webp", "pad-idle-b-512.webp"], "working": "pad-working-512.webp" },
    "small": { "minPx": 16, "files": { "idle": "mini-idle.webp" } }
  }
}
```

Rules:

- A `files` value is a path or an array of candidate paths; a host picks one candidate per avatar instance by a seeded rule, so twenty idle agents do not blink in unison.
- Clip names are one-shot by default (`greet`). A loop (`working`) repeats until the state changes, within the limits of §8.4, and one pass of it lasts at most 5 s. The limit of 3 flashes per second also counts across the point where the loop starts again. A host MAY instead stop a loop after one pass, or after 5 s, and hold a still frame; frame 0 is RECOMMENDED. An OPTIONAL `<clip>.return` clip brings the body back to rest.
- **Stopping motion.** People need a way to stop an avatar that keeps moving beside other content (WCAG 2.2, success criterion 2.2.2, covers automatic motion that lasts more than 5 s). The "off" choice of the setting in §8.2 is that way, and a host SHOULD make it easy to find. Under reduced motion a host holds frame 0, as §8.2 says.
- Frame 0 of every loop is the rest pose of that loop's state, not one neutral pose shared by every state. When the package has a still for the state, frame 0 shows the same pose. A host MAY show frame 0 as the still.
- Missing states fall back to `idle`, except `needs-you`, `error` and `offline`, which fall back to `idle` plus the host's standard badge.
- Assets MUST NOT reference the network. SVG MUST contain no script, event handler, external reference (including CSS `@import` and any `url()` that is not a same-document fragment), `<foreignObject>` or SMIL animation element; CSS animation in a `<style>` element is the only way an SVG asset moves. SMIL is left out because it can change an attribute, such as a link, while the picture plays, so checking the attributes as written isn't enough. It also has no way of its own to follow a person's reduced-motion setting. CSS can do that with a media query. An SVG MUST be UTF-8 text without a DOCTYPE internal subset, use no entity but the five that XML defines, and hold no element of the XHTML namespace; its CSS MUST NOT use `image-set()`, `image()` or `src()`, and a `<style>` element holds only text. The rule holds for a value as a browser reads it, with character references and CSS escapes resolved, and it applies to SVG assets, to every SVG fragment inside a style definition, to all SVG a host generates from one (§7.3), and to the pictures in a mouth file (§7.10). Hosts render SVG only through an image element or a canvas, never by inserting it into the document (§8.3, §11). Lottie files MUST contain no expressions (Telegram's TGS forbidden-feature list is the subset).
- Animated SVG at L1 is an extra, never the only loop: animated WebP or APNG stays REQUIRED. It is capped at 128 KB and counts toward the concurrent-loop budget (§8.4); a host MAY refuse heavy CSS (animated `filter`s, many animated elements). An SVG inside an image element follows only the operating system's reduced-motion setting and cannot be paused, so to hold frame 0 for its own "animate: off" setting, for reduced motion or for the off-screen budget, the host draws one frame to a canvas or shows the L0 still.
- `integrity` hashes SHOULD cover every file in a package and MUST cover every file reached through `urls` (the per-file `sha256` in `index.json`, §7.3); a changed hash is a changed avatar.

### 7.5 Asset conventions

- **Purpose and safe zone**: L0 stills declare `purpose` as the Web App Manifest does: `any`; `maskable` (everything that matters inside a centred circle of 40 % radius); `monochrome` (alpha-only silhouette).
- **Size ladder**: packages SHOULD ship 32, 64, 128, 256 and 512 px. Hosts ask for "at least N px" and take the next size up, never upscaling.
- **Marks and the badge**: a package's own attention marks (a `?` bubble, a `zzz`) SHOULD sit in the upper half of the canvas; the host's badge takes the bottom-right corner (§8.2), so the two never overlap.
- **Attribution**: generated SVGs SHOULD carry `<metadata>` with creator, source and licence in Dublin Core terms.
- **Data over servers**: the canonical form of an avatar is its package and, for generators, its algorithm and seed. Any URL is a convenience a host MAY replace with a local render.

### 7.6 The body block (L2 and L3)

```jsonc
"body": {
  "directions": 4,                            // 1 | 2 | 4 | 8
  "order": ["s", "w", "e", "n"],              // row order in the atlas
  "mirror": "none",                           // none | horizontal
  "atlas": { "image": "sheet.webp", "data": "sheet.json", "format": "aseprite" },   // or "texturepacker"
  "clips": {
    "locomotion.idle": ["idle"], "locomotion.walk": ["walk"],
    "thinking": ["think"], "working": ["type"], "speaking": ["talk"],
    "needs-you": ["raise-hand"], "error": ["fail"], "offline": ["sleep"],
    "interact.greet.initiator": ["wave"], "interact.greet.responder": ["wave"]
  },
  "fps": 8,
  "machine": "machine.json"                   // OPTIONAL portable state machine
}
```

For L3, `body.model` replaces `atlas`: `{ "file": "scout.vrm", "profile": "VRMC_vrm-1.0" }`, and the sprite members `directions`, `order` and `mirror` are not required; `clips` name animations inside the model file or VRM Animation files; `body.expressions` maps moods to VRM expression presets with weights in [0, 1]: `{ "glad": [["happy", 1.0]], "curious": [["lookUp", 0.4]] }`.

Facings are the eight compass points `n ne e se s sw w nw`. A 4-direction package maps diagonals to the nearest cardinal by its declared `order`. With 2 directions, usually `e` and `w`, a host SHOULD keep the last one shown while the avatar moves straight up or down. With 1, it shows that direction whichever way the avatar moves. Left is never assumed to be a flipped right unless `mirror` is `horizontal`.

**The portable state machine** (`machine.json`) is OPTIONAL and declarative. Its field set is PlayCanvas's Anim State Graph: `layers[] { name, blendType: OVERWRITE | ADDITIVE, weight, states[] { name, speed, loop, blendTree? }, transitions[] { from, to, time, priority, conditions[] { parameterName, predicate, value }, exitTime, transitionOffset, interruptionSource } }` and `parameters { name: { type: INTEGER | FLOAT | BOOLEAN | TRIGGER, value } }`, reserved states `START`, `END`, `ANY`, predicates `GREATER_THAN, LESS_THAN, GREATER_THAN_EQUAL_TO, LESS_THAN_EQUAL_TO, EQUAL_TO, NOT_EQUAL_TO`, triggers reset when consumed, smallest priority wins. Avatar Spec adds `bindings`: a map from the semantic inputs the host writes (`state`, `attention`, `mood`, `speaking`, `facing`, `speed`, `event:*`) to graph parameters. A package without a machine gets the host's default machine: cross-fade to the clip bound to the resolved state, locomotion from velocity, overlays for gestures.

### 7.7 Permissions

`license.permissions` is a closed-enum block with restrictive defaults, after VRM 1.0 `meta`:

| Member | Values | Default |
|---|---|---|
| `avatarPermission` | `onlyAuthor`, `onlySeparatelyLicensedPerson`, `everyone` | `onlyAuthor` |
| `commercialUsage` | `personalNonProfit`, `personalProfit`, `corporation` | `personalNonProfit` |
| `modification` | `prohibited`, `allowModification`, `allowModificationRedistribution` | `prohibited` |
| `creditNotation` | `required`, `unnecessary` | `required` |
| `allowRedistribution` | boolean | `false` |
| `embodiment` | `anyone`, `agentsOnly`, `peopleOnly`, `named` | `anyone` |

`embodiment` says who may be represented by this avatar. Hosts SHOULD show these to the person who picks an avatar and MUST NOT silently violate them.

### 7.8 Resolution: from an agent to its package

In order: (1) host configuration (default generator, per-agent overrides); (2) the agent's own declaration (an `avatar` member in its manifest or card naming a package URL, or a generator plus seed); (3) `https://<agent host>/.well-known/avatarspec.json` for agents reachable by URL ([RFC 8615](https://www.rfc-editor.org/rfc/rfc8615)), fetched under the server-side rules of §7.9; (4) the host's fallback generator. Resolution never proves identity (§12).

### 7.9 Remote assets

When a package or declaration points at an asset elsewhere, a host MUST accept only `https:` and `data:` sources, MUST fetch without credentials, MUST check the origin against the declaring document, and MUST sniff the bytes before trusting the declared type. PNG and JPEG MUST be supported; SVG and WebP SHOULD be. This is the security profile the Model Context Protocol adopted for icons.

**Server-side fetches.** When the fetching party is a server (a proxying host, the well-known lookup of §7.8 step 3, a `package.url` in a stream snapshot), a stranger's URL can point it at its own local services or its network. Such a host MUST resolve the name first and refuse loopback, private ([RFC 1918](https://www.rfc-editor.org/rfc/rfc1918)), carrier-grade NAT (`100.64.0.0/10`, which Tailscale uses), link-local, unique-local, multicast and unspecified addresses, IPv4-mapped IPv6 (`::ffff:a.b.c.d`), NAT64 prefixes (`64:ff9b::/96`) and the host's own public addresses, MUST connect to the exact address it checked (never resolve a second time), MUST re-apply the check to every redirect and follow at most three, MUST cap response size (§8.4) and time (about 10 s), and SHOULD fetch from an egress that cannot reach its own network.

### 7.10 Experimental members

These members of `avatar.json` are OPTIONAL and `experimental`: they may change or go before 1.0. A package without them is complete, and one that uses them stays valid for a host that does not know them. Their shapes are in [`schema/0.1/avatar-experimental.json`](schema/0.1/avatar-experimental.json), apart from the manifest schema. A host MUST ignore a member that does not have its shape, and MUST NOT refuse the package for it.

| Member | Type | Meaning |
|---|---|---|
| `version` | string | the package's own version; semantic versioning RECOMMENDED |
| `summary` | string | one short line in plain words, at most 120 characters, for a card or the top of a page; `description` stays the full text |
| `tags` | array of strings | words to search by, lower case |
| `samples` | relative path | generators: the file that lists the sample avatars |
| `mouth` | object | a drawn face whose mouth can follow speech. `set`: the mouth set it draws (VOICE.md §6.1). `file`: the mouth pictures, one `.json` file of at most 128 KB, in the draft face-file format of the reference voice player |
| `renderer.initial` | `"name"` | generators of type `dicebear-definition/3` whose style draws an initial: draw the first letter or digit of the agent's name, below |
| `color.stage` | `#RRGGBB` | the background that suits this avatar; without it, a host MAY use `color.ground` |
| `origin` | object | where the art came from, below |

**Origin.** Art is often passed on: one person draws it, a project adapts it, a package adapts it again. `origin.steps` lists those steps, oldest first, and the last one is this package. Each step has `by` (REQUIRED: one or more `{ "name", "url" }`, the `url` OPTIONAL) and, all OPTIONAL, `title` (the work's name), `url` (where it is), `license` (an SPDX id), `licenseUrl` and `changes` (what these people changed). `origin.note` holds anything that does not fit a step.

```json
"origin": {
  "steps": [
    { "by": [{ "name": "Pablo Stanley" }], "title": "Open Peeps", "url": "https://www.openpeeps.com/", "license": "CC0-1.0" },
    { "by": [{ "name": "DiceBear" }], "url": "https://www.dicebear.com/styles/open-peeps/", "license": "CC0-1.0", "changes": null },
    { "by": [{ "name": "Avatar Spec contributors" }], "license": "CC0-1.0", "changes": "Added small marks that show a state." }
  ]
}
```

- `null` means "not recorded": someone looked and found nothing. A missing member says nothing either way. An author MUST NOT guess.
- A step whose `license` is missing or `null` is treated as one whose licence is not known. A host MUST NOT say that no credit is needed unless that is true of every step.
- `license.art` (§7.2) stays the licence of the package. `origin` explains it and never overrides it.
- A short credit is the names in the first step, then the other names as those who adapted it: "Pablo Stanley, adapted by DiceBear and Avatar Spec contributors".
- `origin` is what the package says about itself. Anyone can write any name in it, and it proves neither who made the art nor its licence. A host MUST NOT present it with a mark or wording that suggests someone checked it, and SHOULD show which catalog or address the package came from beside it.

**Initial.** Some DiceBear styles draw an initial, and the core takes it from the seed. When the seed is a hash, that is a letter of the hash, not of the name. With `"initial": "name"` in `renderer`, and `seed.input` `name`, a host draws the name's own:

1. Normalise the name to Unicode NFKC.
2. Take the first code point that is a letter or a digit: General_Category `Lu`, `Ll`, `Lt`, `Lo` or `Nd`, and not `Default_Ignorable_Code_Point`.
3. Unless its script is Georgian, change it to upper case with Unicode's full mapping, the same in every language, and keep the first code point of the result.
4. If the name has no such code point, or there is no name, the initial is `-` (U+002D).

Before it builds the style, the host replaces every value `{ "type": "variable", "name": "initial" }` in the definition with that one character. The seed and the options stay the same, so nothing else in the drawing changes. The rules of §7.3 are tested on the definition as it is in the package.

| Name | Initial | Why |
|---|---|---|
| `scout` | `S` | |
| `élodie` | `É` | with the accent typed either way |
| `ßeta` | `S` | the capital is two letters |
| `ﬁona` | `F` | a ligature is split |
| `7up` | `7` | |
| `李雷` | `李` | |
| `🚀 Nova` | `N` | |
| `🚀` | `-` | no letter or digit |

[`conformance/initials.json`](conformance/initials.json) has more.

- A host that does not know this member, or has only the hash and not the name, draws the definition as it is, with the core's letter.
- The initial is one code point. A host MUST NOT pass any other part of the name to the drawing, and MUST escape the initial wherever it enters an SVG.
- The picture shows the first letter of the name. A host that hides an agent's name SHOULD NOT use this member.
- A picture drawn live uses the viewer's own fonts, so the letter's shape can vary.

**Mouth pictures.** The SVG content rule of §7.4 covers a mouth file too: every picture a host makes from it, with its pieces joined and its styles filled in, MUST follow that rule, and a host MUST show it only through an image element or a canvas. `lid` holds plain CSS declarations: only letters, digits, spaces and `_ : ; . , % ( ) -`, and no `url()`, `image-set()`, `image()` or `src()`. A file holds at most 100 pictures.

**Text.** Every string here is untrusted text (§8.2), shown as text and never as markup. `version`, `summary`, `name`, `title` and `license` are one line. They hold no control characters, line breaks, direction controls (U+061C, U+200E, U+200F, U+202A to U+202E), zero-width spaces (U+200B, U+FEFF), invisible marks (U+2060 to U+206F) or tag characters (U+E0000 to U+E007F), and at least one character that shows. `note` and `changes` follow the same rule, but may also hold new lines. The joiners U+200C and U+200D are allowed, because some languages and emoji need them. A host SHOULD cut a long text it shows.

**Links.** `url` and `licenseUrl` are `https:` addresses with a host and no user part (nothing before an `@`), written only in the characters a URL allows.

- Where a link's text is a name or a title, a host MUST show the address's real host next to it, in its `xn--` form when it is not plain ASCII.
- A host opens a link only when a person chooses it, and sends no referrer.
- A host MUST NOT fetch these addresses by itself, not even for a preview or an icon.
- An address inside `note` or `changes` stays plain text.

---

## 8. The host contract

### 8.1 Resolve

A host MUST implement the resolver semantics of §3 (precedence, TTLs, mood-only-when-idle, event resolution, session aggregation, extension fallbacks). The reference implementation and its test vectors are normative for behaviour; a host MAY use its own code if it passes the vectors.

A host that derives claims from a runtime MUST publish its mapping (ADAPTERS.md collects them). A host MUST NOT infer `offline` from last-seen.

A host MUST accept agent- or operator-set moods only with a `reason`, MUST clamp mood TTLs, and MUST let runtime states win.

### 8.2 Render

- MUST support L0 and the **standard attention badge**: a small mark the host draws beside or over the avatar for `needs-you` (glyph `?` or `!` by attention), `error` (`!`) and `offline` (a muted mark). For `needs-you` and `error` the host MUST draw it over any package it has not itself reviewed and pinned, whatever the package shows; for a package it vendors and reviews it MAY rely on the package's own marks. For `offline`, and for reviewed packages, the badge is used when the package has no asset for the state.
- MUST pick the level and format by §6.3.
- MUST transition through the package's own transitions when offered, else cross-fade in at most 200 ms. A state change MUST NOT rebuild the avatar's DOM or scene node.
- MUST set an image role and the package's per-state label on the avatar (`role="img"` with `aria-label` on the web), or mark it decorative when surrounding text already says the state. MUST NOT announce state changes from the avatar itself; if the host announces, it uses a separate polite status region, debounced so that flapping between `thinking` and `working` is never spoken, and announces `needs-you` and `error` once.
- MUST treat `name`, `description`, every `label`, `detail`, `reason` and anything a renderer module sends as untrusted text: render them as text, never as markup, substitute `{name}` in a label exactly once, and cut them to their declared lengths (§3.4, §3.5, §8.3).
- SHOULD draw the badge at the bottom-right corner of the avatar's box, overlapping the edge, so that a package's own marks, which stay in the upper half (§7.5), never collide with it.
- MUST honour `display.minPx` (§7.2): below it, show the badge and label over the still, or substitute the fallback generator, as the package asks.
- SHOULD apply the standard host moves of §7.3 (`tilt` held on `thinking` and `curious`, one `bob` on `glad` and `greet`) as a CSS transform on the rendered image, for every package, unless `renderer.hostMotion` says otherwise; under reduced motion the pose is held.
- MUST honour the user's reduced-motion preference by holding frame 0 and cross-fading in at most 150 ms, and MUST offer a setting at least as strong as "animate: on / while working / off". The operating system's preference always wins.
- MUST never encode a state by colour alone, and MUST render correctly under forced-colours modes where fills are replaced.
- MUST NOT upscale a still beyond its largest provided size without the package's consent (`assets.L0.upscale: true`).

### 8.3 Sandbox renderer code

Declarative assets are data and need parsing hygiene (§7.4, §7.9). Renderer code is hostile by default:

- A host MAY refuse renderer modules entirely and render the package's declarative assets instead. This is the RECOMMENDED default for any package the host has not reviewed.
- If run, a third-party module MUST execute in an opaque-origin `<iframe>` whose sandbox attribute is exactly `sandbox="allow-scripts"` (never `allow-same-origin` on the host's origin, never `allow-popups`, `allow-forms`, `allow-modals` or any `allow-top-navigation*` token), or as a WebAssembly module that returns pixels or a display list. A Web Worker is not a privilege boundary. In Electron, subframes run with Node integration off and context isolation on.
- **What a module can learn.** A frame can always navigate itself (`location.href = …`), and CSP cannot stop a navigation, so an iframe module can always learn the viewer's IP address and timing. Therefore a third-party module receives only the stream's public profile (STREAM.md §8): `state`, `attention`, `cause`, `mood`, `event`, `since`, `ttl`, `source`. It never receives `detail`, `reason`, `session`, `sessions`, namespaced members or the agent's id; `init.identity` is the seed input only (the string the generator is asked to draw, §7.3). A host MUST kill a module whose frame fires a second `load` event, because the frame navigated. Only the Wasm form has no network at all.
- The **renderer bridge** (`avatarspec-renderer/0.1`) is JSON-RPC 2.0 over a `MessagePort`:
  - **hello.** Opaque frames post with origin `"null"`, so an origin check proves nothing. The host writes the frame's document itself (`srcdoc`) with a per-frame random token in a `<meta name="as-token">` element that the bootstrap reads (a message token, not a CSP nonce; the frame's policy has none, and keeping the token out of the bootstrap keeps the bootstrap's hash, and so the CSP, constant across frames); the bootstrap posts one `hello { protocolVersion, token }` on `window`; the host accepts it only when `event.source === frame.contentWindow` and the token matches, accepts at most one hello per load, transfers one `MessagePort` in its reply, and from then on ignores `message` events from that frame's window. Every message on the port is validated against the bridge schema before use; an invalid message kills the module.
  - **loading.** The frame's policy has **no nonce**: a nonce'd module hands its nonce to every `import()` beneath it, and any script can read `element.nonce`, so a nonce-based policy lets a module fetch unpinned code from any URL (shown against an earlier text of this draft). The `srcdoc` contains one `<script type="module">` bootstrap pinned by **hash** (`script-src 'sha256-<bootstrap>'`) and nothing else. After the hello the host sends the module's pinned bytes over the port as `code { bytes, integrity }`, having checked `integrity` itself; the bootstrap verifies the same hash, creates a `blob:` URL **inside the frame** (a blob the host makes belongs to the host's origin, and an opaque frame cannot import it), imports exactly that URL and calls the module's `connect(port)`. `blob:` is the only non-hash script source and the policy carries no `'strict-dynamic'`, so an `import()` of any `http(s):` URL and any `<script src>` are refused.
  - host → renderer: `code { bytes, integrity }` (once, to the bootstrap, before the module exists), `init { protocolVersion, identity, size { w, h, dpr }, theme { colorScheme, cssVariables }, locale, reducedMotion, reducedData, forcedColors, maxFps, visibility, level }`, `assets { name, blob }` (every asset the package declared, as blobs; the only way bytes enter the frame), `set { expression, previous }` (public profile only), `resize { w, h, dpr }`, `theme-changed`, `visibility`, `tick { t }` (the host owns the clock), `teardown`. `cssVariables` is the fixed list `--as-bg`, `--as-fg`, `--as-accent`, `--as-muted`, `--as-radius`; nothing else is passed.
  - renderer → host: `ready { capabilities, levels }`, `frame` (an SVG string, an `ImageBitmap`, or a display list), `a11y { label, politeness }`, `size-request { w, h }`, `metrics { frameMs }`, `error { code, message }`.
  - **outputs are data, never DOM.** A `frame` SVG is rendered only as an image (a `blob:` or `data:` URL in an `<img>`, or drawn to a canvas) and never inserted into the document; the host caps it at 128 KB and at `maxFps` frames per second. An `ImageBitmap` is capped at the slot size × `dpr`. A display list is a closed set of operations (`rect`, `circle`, `ellipse`, `path` with a bounded command count, `image` by asset name, `text` from the public profile only, `fill`, `stroke`, `transform`, `clip`) with numeric arguments only; anything else kills the module. Paths follow SVG's defaults: a host SHOULD fill with the `nonzero` rule and stroke with `butt` caps and `miter` joins, with a miter limit of 4. A module that needs others sends its frame as SVG. Every bridge message, its members and the op arguments are defined in `schema/0.1/bridge.json`, which hosts validate against before acting on a message. `a11y.label` is plain text of at most 200 characters that the host MAY append to its own state label and MUST NOT let replace it; `politeness` is `polite` or `off`. `error.message` is plain text shown only in developer tooling. The host clamps `size-request` to the slot it has. The frame carries `pointer-events: none`, so a module can never draw a fake control and take the click; this version of the bridge has no message for hover or focus.
  - nothing else: no navigation, network, storage, clipboard or input.
- Content Security Policy for the frame: `default-src 'none'; script-src 'sha256-<bootstrap>' blob: 'wasm-unsafe-eval'; img-src data: blob:; media-src data: blob:; font-src data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'` (no nonce and no `'strict-dynamic'`, for the reason above; no `style-src`, because the frame displays nothing and its output crosses the port; no `worker-src`, because a module spawns nothing). `allow=""`; `referrerpolicy="no-referrer"`; `credentialless` where the host is cross-origin isolated. CSP cannot prevent the frame from navigating itself; the second-`load` rule above is the navigation control. The Wasm variant imports only `now()`, `state()` and one of `write_pixels` or `emit_display_list`, under a fuel or epoch deadline of about 2 ms per frame and about 16 MiB of memory.
- Pin modules by `integrity` and version; refuse a module whose hash changed under the same version; never load one from a moving URL.
- Kill and fall back to L0 on any error, on an invalid message, on a second frame `load`, on two consecutive frames over 16 ms **as measured by the host** around `tick` and `frame` (`metrics` is self-reported and informative only), or on memory growth where the platform lets the host measure it.

A module the host itself vendors and reviews (a first-party default generator pinned in its lockfile) is a trusted module, not a third-party one, and MAY run in-process with the full expression record.

### 8.4 Budgets

A host MAY enforce these by refusing a level or sub-tier and dropping to the one below, substituting the package's own lower level. Every package carries L0, so a fallback always exists.

| Level | Per-asset and package size | Motion and time | Scene cost |
|---|---|---|---|
| L0 | ≤ 20 KB per still at ≤ 64 px; ≤ 100 KB at 512 px; set of the 8 core states ≤ 512 KB per format (mood and event stills are extra, within the per-still caps); whole L0 set ≤ 2 MB per format; SVG ≤ 128 KB | none | 1 image |
| L1 | per loop ≤ 512 KiB (animated WebP or APNG) or ≤ 64 KB (Lottie subset); ≤ 12 state and mood clips (8 states, 3 moods, 1 spare) plus at most one clip per event (the two core events and any extension event the package declares); package ≤ 2 MB per format | canvas ≤ 512 px; ≤ 30 fps at 512 px (60 only at ≤ 128 px); one pass of a loop ≤ 5 s (§7.4); ≤ 3 flashes/s; at most 8 concurrent loops per view, hero first then document order; nothing loops off-screen or in a hidden window; one blink clock; ≤ 2 ms main-thread per visible avatar, ≤ 10 ms per frame overall; `transform` and `opacity` only in DOM mode | 1 image or a small DOM rig |
| L2 | one atlas ≤ 2048², ≤ 2 MB; frames ≤ 256²; ≤ 24 clips; machine ≤ 50 KB; package ≤ 4 MB | 8–12 steps/s walk cycles; 60 fps at ≤ 20 moving sprites; ≤ 50 visible per surface; interpolate ~100 ms behind | all sprites in one shared canvas per surface |
| L3 `lite` | ≤ 7 500 triangles; ≤ 75 bones; 1 skinned mesh; 1–2 materials; ≤ 2 textures ≤ 1024²; ≤ 10 MB texture memory; ≤ 5 MB download; ≤ 52 blendshapes | 30 fps with 20 characters on an integrated GPU | 1 skinned mesh |
| L3 `standard` | ≤ 20 000 triangles; ≤ 150 bones; ≤ 2 skinned meshes; ≤ 4 materials; ≤ 25 MB texture memory; ≤ 10 MB download | same | ≤ 2 skinned meshes |
| L3 `rich` | ≤ 70 000 triangles; ≤ 256 bones; ≤ 8 skinned meshes; ≤ 16 materials; ≤ 75 MB texture memory; ≤ 50 MB download | hosts MAY require LODs at 10 m and 30 m | ≤ 8 skinned meshes |

Enforcement uses the host's own measurement (frame time around `tick` and `frame`, decoded sizes, memory where the platform reports it); a module's `metrics` are informative. Hosts SHOULD expose their enforced budget as a declared capability and MUST say which level they dropped to and why in developer tooling. Hosts render L2 and L3 avatars into one shared canvas per surface. The numbers are v0.1 estimates drawn from shipped systems and are expected to move with measurement.

### 8.5 Privacy

A host MUST render locally from the installed package or proxy remote assets (including every `urls` template, §7.3) through a capped, credential-free, no-referrer fetch under the server-side rules of §7.9; it MUST NOT hot-link a viewer's browser to a third party's server as part of showing an avatar. `detail` and `reason` are host-local by default (§3.4, §3.5), and a third-party renderer module sees only the public profile (§8.3). Live state MUST be published outside the producer's trust boundary only with the agent's or operator's opt-in (STREAM.md §8); that opt-in is a recorded host setting (per agent: who set it and when), never something a stream frame, a package or a module can switch on.

### 8.6 The `<as-avatar>` element (informative)

The reference web component is one host for both package kinds. `<as-avatar src="…/avatar.json" seed="scout" state="working" level="L1" size="64">` loads an `instance` package's assets or, for a `generator`, derives the seed per §7.3 and renders from `urls` through the embedding page's proxy or, for `dicebear-definition/3` when a DiceBear core is present, live from the stored identity record. `state` takes a core state or a JSON expression record; `stream` takes an SSE URL plus `agent` and drives the element from STREAM.md events. It draws the standard badge and label itself, honours reduced motion and the §8.4 budget, and never runs a renderer module: this version refuses `allow-modules`, and a later version may implement §8.3 behind it. It emits `as-state`, `as-level` and `as-error` events. It is the second reference host (after DorkOS) and the one the conformance samples are checked in. Having no dependencies, it checks only the manifest members it uses; full schema validation belongs where packages are admitted (at build or ingestion, with `tools/validate.mjs` or the conformance suite), and a host MUST have done it before a package reaches a renderer.

---

## 9. Conformance

### 9.1 Classes

Two classes, each with a level:

- **Package** at L0, L1, L2 or L3: the manifest validates against `schema/0.1/avatar.json`, every REQUIRED asset for the level exists and meets §7, and every lower level is present.
- **Host** at L0, L1, L2 or L3: the host meets every MUST in §8 for that level and every lower level, passes the resolver test vectors, and loads the sample packages for the level.

- **Generator** (declarative, §7.3): a Package whose manifest validates, whose `options` and every `expressions[S]` validate against `descriptor`, and for which rules (a)–(e) hold over the 1,000 seeds in `conformance/seeds.json` (draft 2). A module generator is a Package plus the bridge rules of §8.3.

A **producer** conforms to STREAM.md separately.

### 9.2 Self-certification

Conformance is self-declared against the machine-readable cases in `conformance/` (run with `node conformance/run.mjs`) and recorded in a public implementation report in the spec repository. "Conforms to Avatar Spec L1" is a factual claim anyone may make when true. "Avatar Spec certified" does not exist in v0 and MUST NOT be claimed.

### 9.3 Marks

The licences of this repository (Apache-2.0 for text, schemas, code and tests; CC0 1.0 for sample art and fixtures) do not license the name "Avatar Spec" or its marks; see `TRADEMARKS.md`. Anyone may say a product is "compatible with Avatar Spec" or "implements Avatar Spec L2" when true. Nobody may name a product, fork or competing specification "Avatar Spec" or imply endorsement by the steward.

---

## 10. Versioning

### 10.1 The specification

`0.x` until two independent hosts and two independent packages conform, then `1.0`; semantic versioning after that. Minor versions are additive. Breaking changes happen only at a major, with a migration note and a migrator where one is feasible.

### 10.2 Vocabulary stability

Each core value carries a stability level: `experimental`, `stable`, `deprecated`. A `stable` name never changes meaning and is never removed; a mistake is marked `deprecated` with a "replaced by" note and kept. In 0.1 every core value is `experimental`; the eight states, three moods and two events are intended to become `stable` at 1.0.

### 10.3 Extensions, levels, schemas, stream

- Extensions: a stable identifier plus an optional `revision` string for pre-stable breaks; the registry records the stage; a breaking change is a new identifier.
- Levels: numbered, never renumbered; a new level only appends.
- Schemas: the `avatarSpec` member plus a versioned `$schema` URL; hosts accept any `0.x` they know and ignore unknown members.
- Stream: `schema` URL per stream and `type` per event (STREAM.md §9).
- Reference packages: independent semantic versions; exact pins RECOMMENDED.

---

## 11. Security considerations

Renderer code from strangers is the largest risk and is optional and sandboxed (§8.3). An iframe module can always learn the viewer's IP address and timing by navigating itself, so it receives only the public profile and is killed when its frame navigates; only a Wasm module has no network at all. Declarative assets carry decoder and parser risk: SVG is rendered only through an image element or a canvas (never sanitised into the document), Lottie is played without expressions, glTF is validated and bounds-checked before allocation, images are decoded by the platform's decoders. Packages are pinned by hash; a changed hash is a changed avatar. Hosts never fetch with credentials to another origin; same-origin package assets may carry the page's own credentials. A host that serves packages behind its own login serves them from a dedicated static prefix, never under an application or API path, so a manifest can never aim a credentialed request at an application endpoint. Hosts never let a package reach the network and apply the server-side rules of §7.9 to anything they fetch on a stranger's say-so. The host draws the attention badge for `needs-you` and `error` over every package it has not reviewed and always draws the labels, so a package cannot hide that attention is needed. Everything a package or a producer writes (`name`, `description`, labels, `detail`, `reason`, `a11y.label`, `error.message`) is outsider text and is rendered as text. Module code enters the frame as bytes over the port and is imported by a hash-pinned bootstrap from a blob made inside the frame; the frame's policy has no nonce, because a nonce would let a module import unpinned code from anywhere. SVG generated from a style definition is as untrusted as any other SVG and is rendered as an image; only a vendored, reviewed definition may be inlined. A face is cosmetic and is not proof of identity (§12); a host MUST NOT present a package's own ownership or link marks (a Block Buddies link label, for example) as Avatar Spec verification. The stream's scope and authentication are the producer's (STREAM.md §8).

## 12. Privacy considerations

An avatar that shows live state tells observers when an agent, and so its people, work. Within a host that is the point; beyond it, publication MUST be opt-in per agent. `detail` and `reason` are free text and leak more than states: they are host-local by default and never relayed without opt-in. `unread` (§4.1) shows when a person reads: it goes only to that person, and outside the producer's trust boundary only if they opted in. Identity-derived URLs are enumerable; a generator seed SHOULD be a public nickname or a salted hash, never a private identifier or an email. A host MUST NOT put a private agent id in a URL. The same face does not mean the same agent: anyone can compute any public seed, so resolution (§7.8) never proves identity, and hosts MUST NOT present an avatar as verification.

## 13. Registries

The repository holds seven registries with their policies in `registry/REGISTRY.md`: `namespaces.json` (vendor namespaces, first come first served; the shared namespace by specification required), `values.json` (extension values, fallbacks, owners, stages), `generator-types.json` (the `renderer.type` values of §7.3 with their major versions, owners and stages), `motion.json` (the standard motion set, §7.3), `normalizations.json` (the `seed.normalize` names, §7.3), `expressions.json` (the default map from states and moods to tier-2 presets and the emoji fallback, §3.9), and `well-known.md` (the `/.well-known/avatarspec.json` discovery document, to be registered with IANA when stable).

---

## Appendix A. Reference resolver

[`resolver/resolver.mjs`](resolver/resolver.mjs) is a dependency-free ES module exporting `resolve(claims, options)`, `PRECEDENCE`, `DEFAULT_TTL` and the core vocabulary constants; [`resolver/vectors.json`](resolver/vectors.json) holds the test vectors and [`resolver/test.mjs`](resolver/test.mjs) runs them with `node resolver/test.mjs`. The vectors are normative for behaviour.

## Appendix B. Schemas

| File | Describes |
|---|---|
| `schema/0.1/avatar.json` | the package manifest |
| `schema/0.1/expression.json` | the expression record |
| `schema/0.1/state-changed.json` | the `org.avatarspec.state.changed` stream frame |
| `schema/0.1/snapshot.json` | the `org.avatarspec.snapshot` stream frame |
| `schema/0.1/bridge.json` | the renderer bridge messages of §8.3 (both directions, the public-profile expression subset, the display-list ops) |

## Appendix C. Glossary

See §1.4. In addition: **badge**, the host-drawn attention mark; **card**, the 3D billboard fallback for a 2D package; **claim**, a raw fact before resolution; **generator**, a package that gives any identity a face; **lapse**, a claim whose TTL has passed.

## Appendix D. Provenance

The vocabulary, precedence, TTL rules, renderer purity, immutable asset URLs, motion budget and accessibility rules were extracted from Block Buddies (144 Studio) and the DorkOS avatar design work of October to December 2026, generalised so that any avatar and any host can use them. The extension, level, package, sandbox and stream designs follow the conventions of glTF and VRM, the Web App Manifest, XMPP's User Activity, Microsoft Graph presence, A2A, MCP, CloudEvents, Server-Sent Events, PlayCanvas, VRChat's performance ranks and MCP Apps, as cited in the research report that preceded this draft.
