# Demos for popular AI SDKs

AI SDKs stream an agent’s words and tool calls.
An avatar only needs to know what the agent is doing.

These small adapters turn one into the other.

There’s a demo for each:

{{| Demo |}}

Every demo replays a saved stream, so you need no key, network or install.

Two ways to run one:

{{- **Static.**}}

{{**Live mode**}}

{{**Privacy.**}}

## What has been tested

- **Run against real streams, through OpenRouter, on 2026-12-25:** Chat Completions, Responses, Anthropic Messages, Vercel AI SDK, OpenAI Agents SDK, and Claude Agent SDK (once).
- **Hand-written examples only:** Claude Code hooks, and Claude’s permission prompt.
- **Not run yet:** OpenAI’s and Anthropic’s own endpoints, the Vercel and Cloudflare gateways, and errors, refusals, limits and offline.

Treat live mode for other providers as a starting point.

## Layout

{{```}}

{{A claim is}}

## Tests

{{From the repository root:}}

{{```sh}}

{{Each fixture has}}

## What you have to add yourself

No stream says when a person is typing (`listening`) or the agent can’t run (`offline`).
Your app has to say so.

The plain model APIs never wait for a person, so your app sends `needs-you` too.
The agent frameworks send it themselves.

## License

{{Code: Apache-2.0}}
