# Get started

Put a live avatar on your web page. You need a web server, but no build step.

## 1. Copy three folders

Copy these to your site, laid out like this:

```text
your-site/
  component/as-avatar.js
  resolver/resolver.mjs
  packages/moods-states/      the whole folder
```

Get all three from the [source repository](https://github.com/144-Studio/avatarspec) with `git clone --recurse-submodules`. A ZIP can leave `packages/` empty.

Or take an avatar from this site: every one in the [gallery](https://avatarspec.org/gallery/) is served under `/packages/`.

Keep this layout, and serve all three from your own site.

## 2. Load the component

```html
<script type="module" src="/component/as-avatar.js"></script>
```

## 3. Place an avatar

```html
<as-avatar src="/packages/moods-states/avatar.json"
           name="scout" state="working" size="96"></as-avatar>
```

`name` is what screen readers say. Here it also picks the face.

This avatar comes with faces for eight names: `scout`, `nova`, `echo`, `moss`, `pip`, `quill`, `juniper` and `atlas`.

`state` is what the agent is doing: one of eight words.

{{live}}

Showing several agents together? Show each one’s name beside its avatar. Faces can look alike, and some change a lot between states.

## 4. Change its state

Set an attribute. Or send a *claim*: a fact that expires on its own.

```js
const avatar = document.querySelector('as-avatar');
avatar.setAttribute('state', 'needs-you');
avatar.setAttribute('attention', 'approval');

avatar.setClaims([{
  kind: 'state',
  value: 'thinking',
  since: new Date().toISOString(),
  source: 'runtime',
}]);
```

If two claims disagree, the component picks one by [the spec’s rules](../../SPEC.md#3-the-core-vocabulary). It also adds the badge and the screen reader label, and respects reduced motion.

## 5. Or follow a stream

If your agent publishes a stream (Server-Sent Events, as in [the stream spec](../../STREAM.md)), give the avatar its address:

```html
<as-avatar src="/packages/moods-states/avatar.json" name="scout"
           stream="/agents/events" agent="scout"></as-avatar>
```

Avatars that use the same stream share one connection.

## If your site has a strict security policy

The component runs under a strict Content Security Policy with no `'unsafe-inline'`. This site uses the policy below. The component needs `img-src blob:` for its images and `connect-src 'self'` for packages and streams:

```text
default-src 'none'; script-src 'self'; style-src 'self';
img-src 'self' data: blob:; connect-src 'self'
```

## Next

- [Make an avatar](authors.md) of your own.
- See every package in the [gallery](https://avatarspec.org/gallery/).
- Read the [component reference](../../component/README.md): attributes, events, the JavaScript API and its limits.
- Build your own app that shows avatars: [the host contract](../../SPEC.md#8-the-host-contract).
