# Get started

Show a live agent avatar in a web page. You need a static file server and nothing else: no build step and no dependencies.

## 1. Copy three folders

Put the reference component, the reference resolver and one package on your own site, in this layout:

```text
your-site/
  component/as-avatar.js
  resolver/resolver.mjs
  packages/moods-states/      the whole folder
```

All three come from the [source repository](https://github.com/144-Studio/avatarspec): `component/`, `resolver/` and `packages/`. Clone it with `git clone --recurse-submodules` rather than downloading a ZIP, which can leave `packages/` empty. Or fetch a package from this site, which serves every sample package under [`/packages/`](../../packages/). Keep the layout. The component imports `../resolver/resolver.mjs`, and it loads packages only from its own origin, so your site serves all three.

## 2. Load the component

```html
<script type="module" src="/component/as-avatar.js"></script>
```

## 3. Place an avatar

```html
<as-avatar src="/packages/moods-states/avatar.json"
           name="scout" state="working" size="96"></as-avatar>
```

`name` goes into the label people hear and, for a generator package like this one, seeds the face. This sample package ships pre-rendered faces for `scout`, `nova`, `echo` and `moss`. `state` is one of the eight core states.

{{live}}

## 4. Change its state

Set an attribute, or pass claims, which lapse by their time to live:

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

The component resolves claims with the reference resolver, so precedence, time to live and moods behave as the [specification](/spec/#3-the-core-vocabulary) says. It draws the attention badge and the accessible label itself, and it honours the reduced-motion setting.

## 5. Or follow a stream

If your agent publishes its state as Server-Sent Events, as [STREAM.md](/stream/) describes, point the avatar at the stream and it follows on its own:

```html
<as-avatar src="/packages/moods-states/avatar.json" name="scout"
           stream="/agents/events" agent="scout"></as-avatar>
```

Every avatar on the page that names the same stream shares one connection.

## Under a strict policy

The component runs under a strict Content Security Policy with no `'unsafe-inline'`. This site uses the policy below. The component needs `img-src blob:` for its images and `connect-src 'self'` for packages and streams:

```text
default-src 'none'; script-src 'self'; style-src 'self';
img-src 'self' data: blob:; connect-src 'self'
```

## Next

- See every package, size and mood in the [gallery](/gallery/).
- Read the [component reference](/docs/component/): attributes, events, the JavaScript API and its limits.
- Make your own package: [the avatar package](/spec/#7-the-avatar-package), checked against [`avatar.json`](/schema/0.1/avatar.json).
- Write a host of your own: [the host contract](/spec/#8-the-host-contract).
