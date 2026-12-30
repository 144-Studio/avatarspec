# Connect your agent

Your agent knows what it’s doing. This page shows how to share that, so its avatar can show it.

In the spec you’re the *producer*: you publish state. The avatar is a *consumer*: it reads it.

[See it working in the demos.](../../examples/stream-adapters/)

## What you publish

You publish one small record, called an *expression*:

```json
{ "state": "needs-you", "attention": "approval", "since": "2026-12-23T18:30:02.117Z", "ttl": 86400, "source": "runtime" }
```

| Field | Meaning | Values |
|---|---|---|
| `state` | What it’s doing | `idle`, `listening`, `thinking`, `working`, `speaking`, `needs-you`, `error`, `offline` |
| `attention` | What `needs-you` needs | `input`, `approval`, `auth`, `select`, `alert` |
| `cause` | Why it’s in `error` or `offline` | `error`: `failed`, `refused`, `timed-out`, `cancelled`, `stuck`. `offline`: `paused`, `unavailable`, `limit`, `disconnected` |
| `since` | When it began | A time |
| `ttl` | How long it stays true unless you renew it | Seconds |
| `source` | Who said so | `runtime`, `agent`, `operator` |
| `detail` (optional) | A short phrase | Such as “Running the tests” |
| `mood` (optional) | Shown only while idle | `glad`, `curious`, `sheepish` |
| `event` (optional) | One gesture | `celebrate`, `greet` |

Send changes, never the agent’s words. One reply is one change to `speaking`, then nothing until the state changes again.

## Where state comes from: adapters

Your AI SDK already streams text and tool calls for each request. An avatar needs something simpler: what the agent is doing.

An *adapter* is a small function that turns one into the other.

A claim is the expression without its bookkeeping: `{ state, attention?, cause?, detail?, ttl? }`, or `{ mood, reason, ttl? }`, or `{ event, target? }`. The adapter sees an event, decides what it means, and emits a claim or nothing. The rules of thumb:

- Everything before visible output is `thinking`: reasoning deltas, a run starting, the model being called again after a tool.
- Tool execution is `working`, with the tool's name as `detail`.
- Visible output streaming to a person is `speaking`.
- The moment a person must act is `needs-you`, and the kind of act is `attention`. This is the state that matters most and the one the bare model APIs cannot tell you. Only the thing that runs the loop knows it is waiting on a person: a permission prompt, a question, a sign-in, a tool approval.
- The end of a turn is `idle`. Failure is `error` with a `cause`. "Cannot run" (paused, out of quota, runtime down) is `offline` with a `cause`, and never inferred from silence.

The same state again is not a change: it renews the claim's time to live and nothing is published. An adapter can therefore emit freely; the producer coalesces.

[The demos](../../examples/stream-adapters/) include ready-made adapters, each with [a table](../../ADAPTERS.md) and a test.

Yours isn’t there? Write the table first (event, claim, reason), then the function. It’s usually under 100 lines.

## From claims to frames: the producer

The producer owns the agents. It takes claims, keeps one expression per agent, and publishes **frames**:

```json
{ "type": "org.avatarspec.state.changed", "agent": "scout", "seq": 42, "time": "2026-12-23T18:30:02.117Z", "id": "019414e2-7c3a-7d2b-9f3e-2b1c5a6d7e8f", "data": { "state": "needs-you", "attention": "approval", "since": "2026-12-23T18:30:02.117Z", "ttl": 86400, "source": "runtime" } }
```

Four rules make a producer conforming:

1. **Precedence.** When several states are true at once, the highest wins: `offline` over `error` over `needs-you` over `speaking` over `working` over `thinking` over `listening` over a mood over `idle`.
2. **Time to live.** Every busy state lapses to `idle` if nobody renews it: two minutes for `thinking`, `working` and `speaking`, a day for `needs-you`. Renew at or before half the TTL, by re-claiming or by a heartbeat. A lapsed state never becomes `offline`.
3. **Coalescing.** At most one `state.changed` per agent per 250 ms. Bursts of claims become one frame.
4. **Numbering.** `seq` increases by exactly one per frame on a stream. A consumer that sees a gap asks for a snapshot. Every frame has a UUIDv7 `id` and the producer's wall-clock `time`.

Two more frame types carry the rest: `snapshot`, the current expression of every visible agent, sent first on every connection; and `heartbeat`, liveness and renewal when nothing else flows, at least every 30 seconds. Moods and events have their own frames (`mood.set`, `mood.cleared`, `event`), and `agent.added` and `agent.removed` keep the roster in step.

The demos include a complete producer: about 200 lines, no dependencies. You can copy it.

**Privacy.** `detail`, a mood's `reason` and session identifiers are private by default. A producer that serves anyone beyond its own trust boundary publishes the public profile: `state`, `attention`, `cause`, `mood`, `event`, `since`, `ttl` and `source`, nothing else. Make that the default for any route a third party can reach, and make publishing an agent's live state outside your own UI an explicit, recorded opt-in per agent.

## Transports

**Server-Sent Events** is the required binding for browser consumers. One `GET` on your route, `text/event-stream`, each frame as one `event:` / `id:` / `data:` block where `event:` is the frame type and `id:` is `seq`; a snapshot first; a comment line at least every 15 seconds when idle; `Last-Event-ID` on reconnect, which the browser's `EventSource` sends by itself. Serve it over HTTP/2 if you can, and expect consumers to open one stream for all agents, not one per avatar.

```text
event: org.avatarspec.state.changed
id: 42
data: {"type":"org.avatarspec.state.changed","agent":"scout","seq":42, ...}
```

**Polling** is always available: `GET <route>/snapshot` returns one snapshot frame as JSON. It is the simplest thing that works and the fallback for everything else.

**WebSocket** (subprotocol `avatarspec.v0`) is optional and only needed when consumers also send, for scenes. **Webhooks** deliver frames as signed `POST` bodies with the Standard Webhooks headers, server to server. And every frame maps one to one onto a **CloudEvents** event, which gives you the HTTP, Kafka, MQTT, NATS and AMQP bindings and SDKs without writing anything.

Whatever the transport, the route is yours: authentication, which agents a given consumer may see, rate limits and retention are the producer's decisions. A consumer keys agents by connection and `agent`, never by a self-declared producer name.

## Putting it together

The shortest working path, which is what each of [the demos](../../examples/stream-adapters/) does:

1. Pick the adapter for your runtime's stream, or write one from its mapping table.
2. Feed every event to the adapter; wire the host-side facts it cannot see (a permission prompt opening and closing, a question being asked) into its host methods.
3. Give the claims to a producer with one agent id per agent.
4. Serve the producer's SSE route and snapshot route, authenticated and scoped like any other API of yours, with the public profile for anyone outside your trust boundary.
5. Point `<as-avatar stream="..." agent="...">` at the route, or any other conforming consumer.

No server? Run the adapter in the page and pass its claims to `setClaims()`.

Already know the state? Skip the adapter and send claims yourself, as the [Claude Code hooks demo](../../examples/stream-adapters/claude-code-hooks/) does.

## Checklist before you call it conforming

- Frames validate against the `state-changed` and `snapshot` schemas.
- Snapshot first on every connection; `seq` contiguous; a gap triggers a snapshot.
- One `state.changed` per agent per 250 ms; a repeated state renews and does not re-emit.
- Busy states renewed at half their TTL; a heartbeat or comment at least every 30 and 15 seconds.
- No tokens, no prompts, no tool arguments or results in any frame.
- Public profile on every route that leaves your trust boundary; live state outside your own UI is opt-in per agent.
- `offline` only from a real inability to run, never from silence.

The reference resolver's vectors and the conformance suite check most of this for you; the demos' tests show the shape of a per-adapter test.
