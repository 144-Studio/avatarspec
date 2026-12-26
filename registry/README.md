# Avatar Spec registries

The registries of Avatar Spec (SPEC.md §13) as JSON: `namespaces.json`, `values.json`, `generator-types.json`, `motion.json`, `normalizations.json` and `expressions.json`. [REGISTRY.md](REGISTRY.md) says what each one holds and how to add to it.

## From npm

Not published yet: this command works once the package is on npm.

```sh
npm install --save-exact @avatarspec/registry
```

```js
import values from '@avatarspec/registry/values.json' with { type: 'json' };

values.states['dorkos:paused-at-limit'].fallback; // 'offline'
```

The package is JSON only, with no code and no dependencies. Registry entries land between specification releases, so this package has its own version: `0.1.x` follows the 0.1 specification, and a patch release adds or advances entries. An identifier never changes or disappears, so a patch never breaks a reader. The JSON Schemas are in `@avatarspec/schema`.

## Licence

Apache-2.0, like the rest of this repository.
