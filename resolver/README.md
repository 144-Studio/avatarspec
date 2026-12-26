# Avatar Spec reference resolver

The reference resolver for Avatar Spec 0.1 (SPEC.md §8.1). It turns raw claims about an agent (states, moods and one-shot events from the runtime, the agent and the operator) into one expression record (SPEC.md §3–§5): precedence, TTLs, moods only while idle, events, sessions and extension fallbacks.

It is one plain ES module with no dependencies. It runs in Node, browsers, Deno, Bun and workers.

Not published yet: this command works once the package is on npm.

```sh
npm install --save-exact @avatarspec/resolver
```

```js
import { resolve } from '@avatarspec/resolver';

const { expression, warnings } = resolve(
  [
    { kind: 'state', value: 'working', since: '2026-12-23T18:30:00.000Z', source: 'runtime' },
    { kind: 'mood', value: 'glad', reason: 'Shipped the fix', since: '2026-12-23T18:29:00.000Z', source: 'agent' },
  ],
  { now: '2026-12-23T18:30:10.000Z' },
);
// expression: { state: 'working', since: '2026-12-23T18:30:00.000Z', source: 'runtime', ttl: 120,
//               sessions: { working: 1 }, mood: null, event: null }
// The mood is held back while the agent works and returned in `suppressedMood`.
```

In this repository it is `resolver/resolver.mjs`; import it by that path.

## API

`resolve(claims, options)` returns `{ expression, sessions, suppressedMood, warnings }`.

| Argument | Meaning |
|---|---|
| `claims` | An array of `{ kind: 'state' \| 'mood' \| 'event', value, since, ttl?, source?, session?, attention?, cause?, detail?, reason?, fallback? }`. A claim that cannot be read is ignored with a warning, never thrown on. |
| `options.now` | ISO string or epoch milliseconds. Defaults to `Date.now()`. |
| `options.vocabulary` | `{ states, moods, events }`: the core fallbacks a producer declared for its extension values. |
| `options.known` | `{ states, moods, events }`: the extension values the host's package can draw. Others render as their fallback. |

The module also exports the vocabulary and limits it applies: `STATES`, `MOODS`, `EVENTS`, `PRECEDENCE`, `DEFAULT_TTL`, `MOOD_TTL`, `EVENT_TTL`, `DETAIL_MAX`, `REASON_MAX`, `ATTENTION`, `CAUSE`, `SOURCES`, and `glyphFor(attention)`, the badge glyph for a `needs-you` attention kind.

## Test vectors

`vectors.json` is normative for behaviour. A host may use its own resolver if it passes every vector (VERSIONING.md, "Resolver vectors"). The vectors ship in the package and are exported as `@avatarspec/resolver/vectors.json`.

```sh
node resolver/test.mjs
```

Run it from the repository root, or run `node test.mjs` inside the installed package. Each vector gives claims, a `now` and the expected result.

## Versions

The package has its own semantic version. While the specification is 0.x, its major and minor match the specification (`0.1.x` passes every 0.1 vector). Changing or removing a vector is a breaking change. Pin an exact version.

## Licence

Apache-2.0, like the rest of this repository.
