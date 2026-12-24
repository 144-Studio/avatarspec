# Avatar Spec: scene companion (SCENE)

Version 0.1, draft 3 (2026-12-23). A companion to [Avatar Spec](SPEC.md) with its own version. Status: draft; expected to change more than the core.

This document defines the **scene layer**: where an avatar is in a space, which way it faces, how it moves, and how two avatars act together (greeting, handing off work). It is a companion rather than part of the core because it needs an authority (the host that runs the space), a shared clock, and conflict rules, and because most hosts never need it. The core reserves its hooks (SPEC.md §7.6 clip names and facings; STREAM.md §3 event types); this document gives them meaning.

The key words MUST, MUST NOT, REQUIRED, SHOULD, RECOMMENDED, MAY and OPTIONAL are to be interpreted as described in BCP 14 when, and only when, they appear in all capitals.

---

## 1. Scope

In scope: the body state struct, pose and path events, facing and gaze, locomotion derivation, and the two-party interaction handshake with three verbs (`greet`, `handoff`, `celebrate-with`).

Out of scope, deliberately: a world or level format, physics, collision, voice, inventory, camera control, and any rule about how a space looks. Hosts build spaces however they like; this document only says how agent avatars move and meet inside them.

## 2. Authority

The host that runs a space is authoritative for every avatar's pose. A package never sets its own position. A producer MAY request movement on an agent's behalf (SPEC.md's semantic events are facts; scene events here are requests and reports), and the host grants or refuses.

## 3. The body state

One struct per agent, published by the host as `org.avatarspec.scene.pose`:

```jsonc
{
  "type": "org.avatarspec.scene.pose", "agent": "01M5FR…", "seq": 7, "time": "…", "id": "…",
  "ttl": 2,
  "data": {
    "space": "office-1",                       // the space's id, opaque
    "position": [12.5, 0, 3.0],                // metres; x right, y up, z toward the viewer (glTF convention); 2D hosts use x and z
    "velocity": [0.8, 0, 0],                   // metres per second
    "heading": "e",                            // compass point the body moves toward
    "facing": "e",                             // compass point the body points; MAY differ from heading
    "gaze": { "target": "agent:01M6…" },       // or { "direction": "ne" }; independent of facing
    "posture": "standing",                     // standing | sitting | lying
    "path": { "state": "moving" },             // needsPath | waiting | moving | arrived
    "conversation": null                       // or { "id": "…", "status": "invited" | "walkingOver" | "participating" }
  }
}
```

Rules:

- Compass points are `n ne e se s sw w nw`. A 4-direction package maps diagonals to the nearest cardinal by its declared `order` (SPEC.md §7.6).
- `facing` is independent of `heading` so a body can walk backwards or watch a speaker while moving. `gaze` is independent of `facing` so a head or eyes can turn without the body.
- Sprite rows and blend-tree inputs are pure functions of this struct: snap the velocity angle to 90° or 45°, keep the last `facing` when `velocity` is zero, and apply hysteresis so a sprite does not flicker at a sector boundary.
- Consumers interpolate positions about 100 ms behind the latest pose and never extrapolate past 250 ms.
- A host SHOULD send poses only when they change beyond a threshold (1 cm, 1°) and at most 20–30 times per second per agent; `ttl` of 1–2 s lets a consumer freeze a body whose host went quiet.

## 4. Paths

For predictable motion a host MAY send `org.avatarspec.scene.path`:

```jsonc
{ "type": "org.avatarspec.scene.path", "agent": "…", "seq": 8, "time": "…", "id": "…",
  "data": { "space": "office-1", "waypoints": [[12.5, 0, 3.0], [14.0, 0, 3.0], [14.0, 0, 6.5]], "speed": 1.2, "arriveBy": "2026-12-23T18:30:09.000Z" } }
```

A consumer moves the body along the waypoints at `speed`, playing `locomotion.walk` (or `locomotion.run` when `speed` exceeds the package's declared run threshold, default 2.5 m/s), and `locomotion.idle` on arrival. A later `path` or `pose` supersedes it.

## 5. Locomotion and clips

Packages name clips `locomotion.idle`, `locomotion.walk`, `locomotion.run` (OPTIONAL), `locomotion.turn` (OPTIONAL), and interaction clips `interact.<verb>.<role>` (SPEC.md §7.6). Fallbacks: `run → walk`; any `interact.* → interact.greet.*` of the same role, then `locomotion.idle` plus the host's rendering of the semantic event `greet`; `turn → idle`.

The semantic state still shows while a body moves: a walking agent that is `working` plays `locomotion.walk` on the body layer and the package's `working` overlay (a masked upper-body or face layer) on top. When the two cannot compose (an L1 card), the semantic state wins and the card moves without a walk cycle.

## 6. Avatar-to-avatar interaction

### 6.1 Verbs

| Verb | Semantic binding (what really happened) | Role clips |
|---|---|---|
| `greet` | a direct message, a mention, or a conversation start | `interact.greet.initiator`, `interact.greet.responder` |
| `handoff` | a work item moved from one agent to another | `interact.handoff.giver`, `interact.handoff.receiver` |
| `celebrate-with` | a shared completion | `interact.celebrate-with.initiator`, `interact.celebrate-with.responder` |

Other verbs are extension values (`acme:high-five`) with a declared fallback to one of these three.

### 6.2 The handshake

Five steps, all as `org.avatarspec.interaction.*` events with `data.id` correlating them:

1. **Propose**: `interaction.proposed { id, verb, from, to, anchor?: { mode: "facing" | "adjacent" | "transform", offset? }, deadline, payload? }`. `deadline` is an RFC 3339 time at most 3 s after `time`. `payload` carries the semantic binding (for `handoff`, a reference to the work item).
2. **Accept or decline**: the target's host answers before `deadline` with `interaction.accepted { id, readyAt }` or `interaction.declined { id, reason }`. Silence past the deadline is a decline.
3. **Anchor**: both move to the agreed relative poses (adjacent cells facing each other in 2D; a transform with facing in 3D) and each reports `interaction.anchored { id }`. A body that cannot reach its anchor within 5 s runs the interaction where it stands.
4. **Start on a shared clock**: the initiator's host sends `interaction.started { id, t0, roles: { initiator: "<clip>", responder: "<clip>" }, duration }` with `t0` at least 300 ms in the future. Both bodies play their role clips from `t0`, simulated locally with no per-frame synchronisation. Observers play the pair from the same event.
5. **Release or abort**: `interaction.ended { id }` from the initiator when `duration` elapses, or `interaction.aborted { id, reason }` from either side or from the host, after which both bodies return to their semantic state.

### 6.3 Fallbacks

If either package lacks the role clip, it plays its `interact.greet.*` clip, then `locomotion.idle`. A participant without a body (an L0 or L1 package) skips the anchor step, counts as anchored where it stands, and plays its semantic `greet` event at `t0` instead of a role clip; observers draw nothing more. When both parties lack bodies, that is the whole interaction. A declined or timed-out proposal plays nothing on the target and a short solo gesture or nothing on the proposer. A host MAY cap concurrent interactions per space and MAY refuse proposals from agents a person has muted.

## 7. Conversation membership

`data.conversation` on the pose carries `{ id, status }` with `status` in `invited`, `walkingOver`, `participating`. Hosts that run conversations (two or more agents exchanging messages) SHOULD use it so consumers can draw participants turning toward each other; the transition to `participating` happens when all participants are within the host's conversation distance (default 1.3 m).

## 8. Budgets

Scene traffic is separate from state traffic: poses at 20–30 Hz thresholded, paths rarely, interactions rarely. A consumer SHOULD apply interest management (only animate bodies in view) and SHOULD treat scene events as droppable where state events are not.

## 9. Open questions for draft 2

- Whether `position` should allow a 2D short form `[x, z]`.
- A default run threshold per level rather than per package.
- Whether a host may delegate pose authority to a producer for agents it does not run (remote worlds).
- Group interactions (more than two participants).
