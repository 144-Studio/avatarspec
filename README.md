# Avatar Spec (draft)

**An open specification for agent avatars that show what the agent is doing.** Any agent, any host, any fidelity, with no code written for the pair.

Version 0.1.0 (2026-12-24). Status: **draft series (0.x), published for review**. Steward: 144 Studio, LLC. Home: [avatarspec.org](https://avatarspec.org). Versions before 1.0 may change between drafts; [VERSIONING.md](VERSIONING.md) says how.

## What do you want to do?

| I want to | Start here |
|---|---|
| Make an avatar | [Make an avatar](site/content/authors.md): the eight pictures, `avatar.json`, and [one tool](cli/README.md) that starts, builds, shows and checks them. Or copy [the smallest sample](https://github.com/144-Studio/avatarspec-packages/tree/main/minimal-l0) |
| Show an avatar in a web page | [Get started](site/content/getting-started.md), then the [`<as-avatar>` reference](component/README.md) |
| Show avatars in my own app | [The host contract](SPEC.md#8-the-host-contract) |
| Make an avatar follow my agent | [Connect your agent](site/content/producers.md) |
| Change the specification or this repository | [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) |

## What is here

| File | What |
|---|---|
| [SPEC.md](SPEC.md) | The core: layers, the eight-state vocabulary with precedence and TTLs, moods and events, the expression record, the extension rule, fidelity levels L0–L3, the avatar package and `avatar.json`, the host contract (resolve, render, sandbox, budgets, accessibility, privacy), conformance, versioning |
| [VOICE.md](VOICE.md), [PERFORMANCE.md](PERFORMANCE.md) | Draft companions with their own version: how an agent's speech drives any face, and the file that records a conversation. [VOICE-ADAPTERS.md](VOICE-ADAPTERS.md) has notes on voice services, from their documents and not tried |
| [STREAM.md](STREAM.md) | The state protocol: the six-field frame, event types, ordering and resume, liveness and coalescing, the Server-Sent Events binding (required), WebSocket, polling and webhooks (optional), the CloudEvents binding |
| [SCENE.md](SCENE.md) | Companion: the body state struct, pose and path events, facing and gaze, locomotion, the five-step avatar-to-avatar handshake |
| [ADAPTERS.md](ADAPTERS.md) | Informative: how DorkOS, Claude Code, A2A, Linear, MCP, AG-UI, the model streaming APIs, LangChain, OpenAI Agents, CrewAI, Slack, Copilot, Devin, OpenHands and Codex pets map onto the vocabulary |
| [`schema/0.1/`](schema/0.1/) | JSON Schema 2020-12: `avatar.json` (manifest), `avatar-experimental.json` (its experimental members), `expression.json`, `state-changed.json`, `snapshot.json`, `bridge.json` (renderer bridge messages). [`schema/voice/0.1/`](schema/voice/0.1/) holds the draft voice schemas |
| [`resolver/`](resolver/) | The reference resolver (`resolver.mjs`, zero dependencies), its normative test vectors (`vectors.json`) and the runner (`test.mjs`) |
| [`registry/`](registry/) | Namespaces, extension values with stages, generator types, the standard motion set, the default expression map and emoji fallback, the well-known document |
| [`examples/`](examples/) | Example manifests: a DiceBear style with states (Lorelei, large-size only), a module renderer demo with a real integrity hash (`module-demo/`), a minimal L0 instance manifest, and a Server-Sent Events transcript |
| [`cli/`](cli/) | The avatar tool: one file with no installs that starts, builds, shows and checks one avatar |
| [`skills/`](skills/) | A skill that teaches a coding agent to make an avatar with the avatar tool |
| [`conformance/`](conformance/) | The conformance suite: 1,000 test seeds, machine-readable cases per class, and `run.mjs`, the runner |
| [`packages/`](packages/) | The sample packages: the CC0 DiceBear face styles with states, a minimal L0 instance, an L2 sprite, an L3 body, three Block Buddies and nineteen characters drawn for Avatar Spec. A submodule: clone with `--recurse-submodules`, or run `git submodule update --init` |
| [`voice/`](voice/) | `<as-talk>`, the reference player for talking avatars (draft, zero dependencies) |
| [`component/`](component/) | `as-avatar.js`, the reference web component (zero dependencies), its tests and its reference |
| [`adapters/`](adapters/) | Stream adapters (zero dependencies) that turn the Claude Agent SDK, Claude Code hooks, Anthropic Messages, OpenAI Chat, Responses and Agents, and Vercel AI SDK streams into states, and `producer.mjs`, a minimal producer; demos in `examples/stream-adapters/` |
| [`demo/`](demo/) | The gallery: every sample package in the eight core states and three moods, drawn by the component |
| [`site/`](site/) | The static site at avatarspec.org, generated from this repository by `npm run build:site` |
| [`tools/`](tools/) | `validate.mjs` (schema validation with ajv), the component and voice builds, and the tools behind the 3D, scene and voice demos. The converter that builds the packages is in [`packages/`](packages/) |
| [CHARTER.md](CHARTER.md), [GOVERNANCE.md](GOVERNANCE.md), [MAINTAINERS.md](MAINTAINERS.md), [VERSIONING.md](VERSIONING.md) | How the project is run and how versions change |
| [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), [CHANGELOG.md](CHANGELOG.md) | How to contribute, how to report a vulnerability, what changed |
| [LICENSE](LICENSE), [`LICENSES/CC0-1.0.txt`](LICENSES/CC0-1.0.txt), [TRADEMARKS.md](TRADEMARKS.md) | Apache-2.0 for the text, schemas, code and tests; CC0 1.0 for sample art and fixtures, except the four people in [`demo/worlds/people/`](demo/worlds/people/), which are Microsoft's under MIT; the marks are not licensed |

## Names and prefixes

| Thing | Choice |
|---|---|
| Specification name | **Avatar Spec** |
| Home | `avatarspec.org` |
| Manifest version member | `"avatarSpec": "0.1"`; `$schema` at `https://avatarspec.org/schema/0.1/avatar.json` |
| Event type prefix | `org.avatarspec.` (reverse-DNS, e.g. `org.avatarspec.state.changed`) |
| Avatar ids | `urn:avatarspec:<generator>:<seed>` or any stable URI |
| Extension values | `<namespace>:<name>`; reserved namespaces `avatarspec`, `as`, `core` |
| Short prefix | `as-`: the web component is `<as-avatar>`, CSS variables are `--as-*` |
| Renderer bridge | `avatarspec-renderer/0.1` |
| Discovery | `/.well-known/avatarspec.json` |

## Run the checks

```sh
npm ci
npm run check
npm run build:site
npm ci --ignore-scripts --prefix site/next
npm run build --prefix site/next
npm run join:site
```

`check` runs the resolver vectors (`node resolver/test.mjs`), the component, voice, site and demo tests, the conformance runners (`node conformance/run.mjs` and those for streams and voice) and the schema validator (`node tools/validate.mjs`). The vectors are normative for resolver behaviour. A host may use its own resolver if it passes them. `build:site` writes `site/dist/` and fails on a broken link, an inline script or style, or an unpublishable string; [site/README.md](site/README.md) has the details. The last three commands build the document pages with Next.js and join them in. Deploy only `site/dist`, and only after the join: the response headers are set by the `vercel.json` the build writes there.

## Status

Version 0.1.0 is the first release published for review. It carries two security design reviews of the host contract and the stream, applied in full ([CHANGELOG.md](CHANGELOG.md)), the reference resolver with its normative vectors, the conformance suite, four sample packages, the `<as-avatar>` reference component and the site.

Open before 1.0:

- The budget numbers in SPEC.md §8.4 are first estimates from shipped systems and will move with measurement.
- Attested state (STREAM.md §8) is planned for 0.2. Until then a stream is advisory: a host must not present it as verification of who an agent is (SPEC.md §11).
- The sample packages cover the CC0 DiceBear face styles, one minimal instance, one L2 sprite, one L3 body, three Block Buddies and nineteen characters drawn for Avatar Spec. More packages, and a second independent host implementation, are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## Reference implementations

- **Component:** [`component/as-avatar.js`](component/as-avatar.js) renders any L0 or L1 package, resolves claims with the reference resolver, follows a stream, honours reduced motion and draws the badge and label itself (SPEC.md §8, informative). [`demo/`](demo/) shows it.
- **Packages:** [`packages/`](packages/) is the [sample packages repository](https://github.com/144-Studio/avatarspec-packages), mounted here as a submodule: the CC0 DiceBear face styles with states, a minimal L0 instance, an L2 sprite, an L3 body, three Block Buddies and nineteen characters drawn for Avatar Spec. The tools that build them are there too, except for those nineteen, which come as finished pictures. Each is checked by the conformance suite, and the built ones are rebuilt byte for byte.
- **Manifests:** [`examples/`](examples/) shows the other shapes a package can take, including a module renderer with a real integrity hash and the manifest of a production generator, Block Buddies, whose renderer is on npm: `npm install --save-exact blockbuddies@1.11.0`.
