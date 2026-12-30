# Avatar Spec: the state protocol (STREAM)

Version 0.1.0 (2026-12-24). Part of [Avatar Spec](SPEC.md). Status: draft series (0.x), published for review.

This document defines how a **producer** of agent state publishes it so that any front end can drive any conforming avatar. It is the one part of Avatar Spec that is a protocol in the strict sense: parties exchange ordered messages, with resumption and liveness rules. Everything else about agent state (the vocabulary, precedence, TTLs, aggregation, the expression record) is defined in [SPEC.md](SPEC.md) §3–§5 and is used here unchanged.

The key words MUST, MUST NOT, REQUIRED, SHOULD, SHOULD NOT, RECOMMENDED, MAY and OPTIONAL are to be interpreted as described in BCP 14 when, and only when, they appear in all capitals.

---

## 1. Roles and scope

- A **producer** knows agents' state and emits events. A chat platform, an agent framework, an agent runtime.
- A **consumer** receives events and drives avatars. A sidebar, a web component, a 2D office, a 3D world.
- A **stream** is one ordered sequence of events from one producer to one consumer, covering one or more agents.

The specification defines the events, their payloads, ordering, liveness and the Server-Sent Events binding. The producer defines the route, authentication, which agents a consumer may see, rate limits and retention. Those are deliberately out of scope.

## 2. The frame

Every event is one JSON object with six core members:

```jsonc
{
  "type": "org.avatarspec.state.changed",      // REQUIRED: reverse-DNS prefixed, dotted path below
  "agent": "01J9Z3K8QW4V6X2M7N5P0R1T8A",       // REQUIRED for per-agent events; omitted for stream-level events
  "seq": 42,                                    // REQUIRED: unsigned integer, monotonic and contiguous per stream
  "time": "2026-12-23T18:30:02.117Z",           // REQUIRED: producer wall clock, RFC 3339 UTC with milliseconds
  "id": "019414e2-7c3a-7d2b-9f3e-2b1c5a6d7e8f", // REQUIRED: UUIDv7 (RFC 9562); unique across transports
  "data": { ... }                               // REQUIRED: the payload for the type
}
```

OPTIONAL members: `producer` (a URI naming the host or stream), `schema` (the vocabulary version the producer speaks, `https://avatarspec.org/schema/0.1`), `ttl` (seconds, envelope-level, for scene events), `ext` (vendor members keyed by registered namespace or reverse-DNS).

Member names are lowercase, at most 20 characters, with no underscores, so each maps one-to-one onto a CloudEvents attribute (§7). Readers MUST ignore unknown members and unknown `type` values.

## 3. Event types

All types are under the prefix `org.avatarspec.`; the table writes the suffix.

| Type | `agent` | `data` | When |
|---|---|---|---|
| `snapshot` | omitted | `{ seq, schema, agents: [{ agent, name?, expression, package? }], vocabulary? }` | First on every connection and on request: the current resolved expression of every visible agent, its display name (`name`, informative), which package renders it (`{ id, url?, level? }`), and the extension values the producer emits with their fallbacks (`vocabulary: { states: { "dorkos:paused-at-limit": "offline" }, moods: {}, events: {} }`) |
| `state.changed` | REQUIRED | the expression (SPEC.md §4), without `seq` | The resolved expression changed after precedence and TTL |
| `mood.set` | REQUIRED | `{ mood, reason?, ttl, since, source }` | A mood was set (delivered even while suppressed by a runtime state, so a consumer can show it when the agent goes idle) |
| `mood.cleared` | REQUIRED | `{ mood }` | A mood was cleared or lapsed |
| `event` | REQUIRED | `{ event, target?, since }` | A one-shot (`celebrate`, `greet`); `target` is another agent for two-party gestures |
| `agent.added` | REQUIRED | `{ package?, expression? }` | An agent appeared on the producer's roster |
| `agent.removed` | REQUIRED | `{}` | An agent left the roster |
| `heartbeat` | omitted | `{ agents?: [id] }` | Liveness when nothing else has flowed for 15–30 s; renews the TTLs of the listed agents |
| `scene.*`, `interaction.*` | REQUIRED | see SCENE.md | Only from producers that run a space |

Schemas: [`schema/0.1/state-changed.json`](schema/0.1/state-changed.json), [`schema/0.1/snapshot.json`](schema/0.1/snapshot.json).

`reason` in `mood.set` is private by default (SPEC.md §12). A producer MUST omit it on any stream that leaves its trust boundary unless the agent or operator opted in.

## 4. Ordering and resume

- `seq` is an unsigned integer that increases by exactly one per event on a stream. A consumer MUST discard an event whose `seq` is not greater than the last one it applied, and MUST treat a gap as a reason to request a snapshot. `seq` counts the events of one stream, and a stream has one consumer (§1). A producer that sends an event to only some of its streams, such as a change of `unread` for one person, counts it only on those. One counter shared by all streams would leave gaps on the others, and the gaps would hint at what other people do.
- State per agent is last-write-wins by `seq`. A consumer keeps one expression per agent and replaces it whole; no patching is needed because the record is small.
- A producer MUST emit `snapshot` first on every connection and re-connection. The snapshot carries the stream's current `seq`; deltas continue from `seq + 1`.
- Resume: a consumer presents its last `seq` (SSE `Last-Event-ID`, or `?since=<seq>` on the route). A producer that can replay sends only the gap. A producer that cannot (the cursor is older than its buffer) sends a fresh `snapshot` with a new `seq` base and MUST NOT send a silent partial replay.
- `time` is the producer's clock. Consumers animate from their own monotonic clock from the moment an event arrives and never try to catch an animation up to the producer's timestamp. For time to live, a consumer computes `remaining = ttl − (time − since)` from the producer's two timestamps in the frame, then counts down on its own clock from arrival; it never compares `since` with its own clock, so skew between producer and consumer cancels. A `mood` in a frame is already resolved by the producer and needs no `reason` at the consumer (SPEC.md §3.5).

## 5. Liveness and coalescing

- A producer MUST coalesce to at most one `state.changed` per agent per 250 ms.
- A claim of the same state as the current one MUST NOT produce a `state.changed`; it renews the TTL. Renewal reaches the consumer implicitly through any later event for the agent and explicitly through `heartbeat` with the agent in `agents`.
- A change of `unread` (SPEC.md §4.1) is a change of the expression, not a renewal. The producer sends a `state.changed` with the full current expression and the same `since`. On a stream that does not carry `unread`, a change of it sends nothing. Replay after a reconnect follows the same rule.
- A producer MUST send `heartbeat` (or an SSE comment line, §6) at least every 30 s when idle; it SHOULD list in `agents` every agent whose live state would otherwise lapse within the next half-TTL.
- A consumer applies SPEC.md §3.3: a state whose TTL has passed without renewal lapses to `idle`, never to `offline`.
- Token streams are never forwarded. A speaking turn is one `state.changed` to `speaking` and nothing more until the state changes.

## 6. Bindings

### 6.1 Server-Sent Events (REQUIRED for browser consumers)

One `GET` on the producer's route, response `text/event-stream`, UTF-8.

```
event: org.avatarspec.snapshot
id: 41
data: {"type":"org.avatarspec.snapshot","seq":41,"time":"2026-12-23T18:30:00.000Z","id":"019414e2-…","data":{"seq":41,"schema":"https://avatarspec.org/schema/0.1","agents":[{"agent":"scout","expression":{"state":"working","since":"2026-12-23T18:29:40.000Z","ttl":120,"source":"runtime"},"package":{"id":"urn:avatarspec:generator:blockbuddies","level":"L1"}}]}}

event: org.avatarspec.state.changed
id: 42
data: {"type":"org.avatarspec.state.changed","agent":"scout","seq":42,"time":"2026-12-23T18:30:02.117Z","id":"019414e2-7c3a-7d2b-9f3e-2b1c5a6d7e8f","data":{"state":"needs-you","attention":"approval","since":"2026-12-23T18:30:02.117Z","ttl":86400,"source":"runtime"}}

: keep-alive
```

Rules: `event:` carries the type; `id:` carries `seq`; `data:` carries the full frame as one JSON line; on reconnect the consumer resends `Last-Event-ID` (the browser's `EventSource` does this itself; a producer that takes its credential only in an `Authorization` header needs a fetch-based SSE reader, which MUST send `Last-Event-ID` itself); `retry:` MAY set the reconnection delay; a comment line (`: keep-alive`) MUST be sent at least every 15 s when nothing else flows. Producers SHOULD serve SSE over HTTP/2 or later because HTTP/1.1 clients are limited to six connections per origin, and consumers MUST open one stream for all agents, not one per avatar.

### 6.2 WebSocket (OPTIONAL)

For consumers that also send (SCENE.md). Subprotocol name `avatarspec.v0`. Each text message is one frame as in §2. Ping and pong per RFC 6455 for liveness; `seq` and resume as in §4 by a `resume { since }` message after connect.

### 6.3 Polling (always available)

`GET <route>/snapshot` returns one `snapshot` frame as `application/json`. This is the L0 of transports.

### 6.4 Webhooks (OPTIONAL, server to server)

Frames are delivered as `POST` bodies with the Standard Webhooks headers (`webhook-id` = the frame `id`, `webhook-timestamp`, `webhook-signature` with HMAC-SHA256 or Ed25519). `webhook-id` is the idempotency key.

## 7. CloudEvents binding

Every frame maps losslessly onto a CloudEvents 1.0 event, which gives it the HTTP, Kafka, MQTT, NATS and AMQP bindings and SDKs for free:

| Frame | CloudEvents attribute |
|---|---|
| `type` | `type` |
| `producer` | `source` (REQUIRED there; the producer MUST fill it in this binding) |
| `agent` | `subject` |
| `id` | `id` |
| `time` | `time` |
| `seq` | `sequence` extension, zero-padded to 20 digits so it sorts as a string |
| `ttl` | `expirytime` extension (`time + ttl`) |
| `schema` | `dataschema` |
| `data` | `data` |
| (constant) | `specversion: "1.0"`, `datacontenttype: "application/json"` |

Consumers of the CloudEvents form MUST still apply §4 and §5; CloudEvents itself has no ordering or liveness semantics.

## 8. Security and privacy

- The producer decides who may read which agents. A stream MUST be authenticated and scoped like any other API of the producer; a consumer sees only agents it is allowed to see.
- `reason` and `detail` MUST be omitted on any stream that crosses the producer's trust boundary unless the agent or operator opted in (SPEC.md §12). A producer SHOULD offer a **public profile** that carries only `state`, `attention`, `cause`, `mood`, `event`, `since`, `ttl` and `source`; it is also all a host hands a third-party renderer module (SPEC.md §8.3). `unread` is never in it.
- Publishing an agent's live state outside the producer's own UI MUST be opt-in per agent. The opt-in is a recorded producer setting (per agent: who set it and when), never a frame member or anything a consumer, package or module can switch on.
- Consumers MUST key agents by (connection, `agent`), never by the self-declared `producer` member, so one producer can never drive another producer's avatars or name another's agents as gesture targets. `producer` is informative.
- A `package.url` carried in `snapshot` or `agent.added` is fetched under SPEC.md §7.9, including its server-side rules; a consumer never fetches it with credentials or from inside its own network without those checks.
- Consumers MUST NOT treat the stream as proof of identity. **Attested state** (signed per agent with a key an anchor vouches for) is planned as the first extension of this document (`org.avatarspec.attested`, v0.2) and is not part of 0.1.
- Rate limits are the producer's; a producer answers excess with HTTP 429 and `Retry-After`.

## 9. Versioning

The `schema` member names the vocabulary version a producer speaks. New event types are additive; consumers ignore unknown types. A breaking change to a payload is a new `type` (for example `state.changed.v2`), never a changed meaning for the old one. The SSE and WebSocket bindings are stable once this document reaches 1.0.

## 10. Reference producer

A DorkOS host (the first reference producer) derives `state.changed` from its session status projector (lifecycle plus phase), coalesces per §5, and serves the SSE binding on a dedicated avatar-state route, separate from its general event bus so that no filter mistake on the bus can widen what a stream reveals. The mapping from DorkOS facts to the vocabulary is in [ADAPTERS.md](ADAPTERS.md) §1. As designed with DorkOS Security (December 2026; not yet built; details may change before it ships), outside consumers read it with an owner-made token sent only as `Authorization: Bearer`, scoped to exact CORS origins and a list of agents (none by default) and expiring by default after 90 days; the host's own agents read it as themselves. It emits the public profile only: fixed enumerated moods, events and extension values with no free text, no session identifiers, `error` as a state with a `cause` and never a message, and snapshots that carry only the agent id, display name, package and current expression. Until it ships, the reference producer serves only its own UI.
