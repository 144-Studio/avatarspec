# Producers: emit state

You run agents and want every conforming avatar to show what they are doing. That makes you a **producer**: you know your agents' state and you publish it. A consumer, such as the reference `<as-avatar>` element, reads what you publish and draws the avatar. The vocabulary lives in the specification and the wire protocol in [the stream protocol](/stream/); this page is the practical path through both, with working demos at [/streams/](/streams/).

## What you publish

An agent's state is one small record, the expression:

```json
{ "state": "needs-you", "attention": "approval", "since": "2026-12-23T18:30:02.117Z", "ttl": 86400, "source": "runtime" }
```

`state` is one of eight words: `idle`, `listening`, `thinking`, `working`, `speaking`, `needs-you`, `error`, `offline`. `attention` says what kind of help `needs-you` wants: `input`, `approval`, `auth`, `select` or `alert`. `cause` says why `error` or `offline`: `failed`, `refused`, `timed-out`, `cancelled`, `stuck` for errors; `paused`, `unavailable`, `limit`, `disconnected` for offline. `since` is when the state began, `ttl` how long it stays true without renewal, and `source` who said so: `runtime`, `agent` or `operator`. An optional `detail` is a short verb such as "Running the tests"; an optional `mood` (`glad`, `curious`, `sheepish`) shows only while the agent is idle; an optional `event` (`celebrate`, `greet`) is a one-shot gesture.

You never publish tokens. A speaking turn is one change to `speaking`, and nothing more until the state changes again. That is the point: the avatar shows that the agent is talking, not what it says.

## Where state comes from: adapters

Your agents already emit a stream of something: Claude Agent SDK messages, OpenAI Responses events, Anthropic Messages events, Vercel AI SDK UI message parts, an OpenAI Agents SDK run stream, an A2A task status, an AG-UI event stream. None of those is an avatar stream, and none should be. They are content streams for one request; the avatar stream is a presence stream for an agent over time. The bridge is an **adapter**: a small pure function that turns each event into a claim.

A claim is the expression without its bookkeeping: `{ state, attention?, cause?, detail?, ttl? }`, or `{ mood, reason, ttl? }`, or `{ event, target? }`. The adapter sees an event, decides what it means, and emits a claim or nothing. The rules of thumb:

- Everything before visible output is `thinking`: reasoning deltas, a run starting, the model being called again after a tool.
- Tool execution is `working`, with the tool's name as `detail`.
- Visible output streaming to a person is `speaking`.
- The moment a person must act is `needs-you`, and the kind of act is `attention`. This is the state that matters most and the one the bare model APIs cannot tell you. Only the thing that runs the loop knows it is waiting on a person: a permission prompt, a question, a sign-in, a tool approval.
- The end of a turn is `idle`. Failure is `error` with a `cause`. "Cannot run" (paused, out of quota, runtime down) is `offline` with a `cause`, and never inferred from silence.

The same state again is not a change: it renews the claim's time to live and nothing is published. An adapter can therefore emit freely; the producer coalesces.

Ready-made adapters for the streams above ship with the demos at [/streams/](/streams/), each with a mapping table, a fixture, and a test that pins the expected sequence of states. The full mapping tables for these and other runtimes are in [the mappings](/mappings/). Open any demo to see the source events on one side and the claims they became on the other. If your runtime is not among them, write the table first (source fact, claim, attention or cause), then the function; it is usually under a hundred lines. The same adapters are packaged for installation alongside the reference resolver and the [`<as-avatar>` element](/docs/component/).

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

The demos' producer is a complete, dependency-free implementation of these rules in about two hundred lines, including the SSE and snapshot handlers below. It is the seed of the adapters package and is fine to copy.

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

The shortest working path, which is what each demo under [/streams/](/streams/) does:

1. Pick the adapter for your runtime's stream, or write one from its mapping table.
2. Feed every event to the adapter; wire the host-side facts it cannot see (a permission prompt opening and closing, a question being asked) into its host methods.
3. Give the claims to a producer with one agent id per agent.
4. Serve the producer's SSE route and snapshot route, authenticated and scoped like any other API of yours, with the public profile for anyone outside your trust boundary.
5. Point `<as-avatar stream="..." agent="...">` at the route, or any other conforming consumer.

If you only have a page and no server, the adapter can run in the page and hand its claims to the element directly with `setClaims()`; the demos do this in static mode. If you have a process that already knows the state and no model stream at all, skip the adapter and claim directly: a producer does not care where claims come from, only that they follow the vocabulary. The Claude Code hooks demo does exactly that: each hook posts a claim to the producer's `/claims` route.

## Checklist before you call it conforming

- Frames validate against the `state-changed` and `snapshot` schemas.
- Snapshot first on every connection; `seq` contiguous; a gap triggers a snapshot.
- One `state.changed` per agent per 250 ms; a repeated state renews and does not re-emit.
- Busy states renewed at half their TTL; a heartbeat or comment at least every 30 and 15 seconds.
- No tokens, no prompts, no tool arguments or results in any frame.
- Public profile on every route that leaves your trust boundary; live state outside your own UI is opt-in per agent.
- `offline` only from a real inability to run, never from silence.

The reference resolver's vectors and the conformance suite check most of this for you; the demos' tests show the shape of a per-adapter test.
