# Avatar Spec JSON Schemas

The JSON Schemas (draft 2020-12) for Avatar Spec 0.1. Each one's `$id` is its URL on avatarspec.org, and the files here are the same bytes.

| File | Describes |
|---|---|
| `0.1/avatar.json` | The package manifest, `avatar.json` (SPEC.md §7) |
| `0.1/avatar-experimental.json` | The optional, experimental manifest members, such as `origin` (SPEC.md §7.10). A host ignores a member that fails it |
| `0.1/expression.json` | The expression record (SPEC.md §4) |
| `0.1/snapshot.json` | The stream frame `org.avatarspec.snapshot` (STREAM.md) |
| `0.1/state-changed.json` | The stream frame `org.avatarspec.state.changed` (STREAM.md) |
| `0.1/bridge.json` | The renderer bridge messages, `avatarspec-renderer/0.1` (SPEC.md §8.3) |

The draft voice schemas are in `voice/0.1/`, with the voice companion's own version. They are not part of the npm package.

## From npm

Not published yet: this command works once the package is on npm.

```sh
npm install --save-exact @avatarspec/schema
```

The package is JSON only: no code and no dependencies. Load every schema into your validator before compiling one, because `snapshot.json` and `state-changed.json` refer to `expression.json` by its `$id`. Nothing is fetched over the network.

```js
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import avatar from '@avatarspec/schema/0.1/avatar.json' with { type: 'json' };
import expression from '@avatarspec/schema/0.1/expression.json' with { type: 'json' };
import snapshot from '@avatarspec/schema/0.1/snapshot.json' with { type: 'json' };

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
ajv.addSchema([expression, snapshot]);
const validateManifest = ajv.compile(avatar);
```

`strict: false` and `ajv-formats` match this repository's own `tools/validate.mjs`: the schemas use conditional keywords that Ajv's strict mode warns about, and formats such as `uri` and `date-time`. The registries (extension values, namespaces, generator types, motion, normalisations, expression presets) are a separate package, `@avatarspec/registry`, because registry entries land between specification releases.

## Versions

The package's major and minor follow the specification: `0.1.x` holds the 0.1 schemas. A patch release fixes a schema without changing what a conforming document is. Pin an exact version.

## Licence

Apache-2.0, like the rest of this repository.
