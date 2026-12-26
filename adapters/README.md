# Avatar Spec stream adapters

The streams that model APIs and agent frameworks emit are content streams for one request. Avatar Spec's [STREAM.md](../STREAM.md) is a presence stream. Each adapter here is a small pure reducer that turns one of those content streams into Avatar Spec claims, and `producer.mjs` turns claims into numbered Avatar Spec frames over SSE. The mapping tables are in [ADAPTERS.md](../ADAPTERS.md), and [`examples/stream-adapters/`](../examples/stream-adapters/) has a runnable demo for each.

| Import | Source stream |
|---|---|
| `@avatarspec/adapters/claude-agent-sdk` | Claude Agent SDK `SDKMessage`s (also `claude -p --output-format stream-json`) |
| `@avatarspec/adapters/claude-code-hooks` | Claude Code hook events, one JSON object per hook command run |
| `@avatarspec/adapters/anthropic-messages` | Anthropic Messages API stream events |
| `@avatarspec/adapters/openai-chat` | `chat.completion.chunk` (OpenAI and OpenAI-compatible gateways) |
| `@avatarspec/adapters/openai-responses` | OpenAI Responses API stream events |
| `@avatarspec/adapters/openai-agents` | OpenAI Agents SDK run stream |
| `@avatarspec/adapters/vercel-ui-stream` | Vercel AI SDK UI message stream |
| `@avatarspec/adapters` | All seven factories, and `ADAPTERS`, a map from those names to them |
| `@avatarspec/adapters/producer` | `AvatarProducer`, the SSE binding and snapshot (STREAM.md §4–§6), Node only |

## From npm

Not published yet: this command works once the package is on npm.

```sh
npm install --save-exact @avatarspec/adapters
```

No dependencies, and no SDK is bundled: you bring the SDK, the adapter reads its events. The adapters have no imports outside this package and run in Node, browsers and workers. The producer uses `node:crypto` and Node's `http` request and response objects, so it is Node only, and the package index does not load it.

## Usage

```js
import http from 'node:http';
import { createAnthropicMessagesAdapter } from '@avatarspec/adapters/anthropic-messages';
import { AvatarProducer } from '@avatarspec/adapters/producer';

const producer = new AvatarProducer({ producer: 'urn:example:my-host' });
producer.addAgent('archivist', { name: 'Archivist' });

const adapter = createAnthropicMessagesAdapter((claim) => {
  if (claim.event) producer.fire('archivist', claim.event, claim.target);
  else if (claim.mood) producer.setMood('archivist', claim);
  else producer.claim('archivist', claim);
});

http.createServer((req, res) => {
  if (!['127.0.0.1:8471', 'localhost:8471'].includes(req.headers.host)) return res.writeHead(403).end();
  if (req.url === '/stream') return producer.sse(req, res); // <as-avatar stream="/stream">
  res.writeHead(404).end();
}).listen(8471, '127.0.0.1');

// For each event of a streamed Messages API call (stream: true):
// for await (const event of stream) adapter.feed(event);
```

An adapter's `emit` receives `{ state, attention?, cause?, detail?, ttl? }`, `{ mood, reason, ttl? }` or `{ event, target? }`. Facts the stream cannot carry, such as a permission prompt your application shows, go in through the adapter's host methods (`onPermissionRequest`, `onQuestion` and others; each adapter's header comment lists its own). The producer is prototype quality: in memory, one process, no authentication. Serve it on loopback, or behind your own authentication.

## Versions

The package has its own semantic version. While the specification is 0.x, a minor release may change what an adapter emits for a given stream; a patch release fixes a mapping bug or follows a new SDK event without changing the emitted states for events it already handled. Pin an exact version.

## Licence

Apache-2.0, like the rest of this repository.
