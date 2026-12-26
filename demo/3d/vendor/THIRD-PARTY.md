# Third-party notices

The 3D demo uses two MIT-licensed code libraries. They are not committed here. They are exact devDependencies in the root `package.json`, pinned by the lockfile's integrity, and [`tools/3d/copy-vendor.mjs`](../../../tools/3d/copy-vendor.mjs) copies them into this folder at build time (`npm run build:site` does it for the site; run the script yourself to serve the repository locally). No art asset comes from either library.

The script checks each file against the sha256 of the same file in the published npm tarball and stops on any difference. A page under `script-src 'self'` cannot use an import map, because an import map is an inline script, so the script rewrites the bare `three` import specifier to a relative path. That rewrite is the only change, and the rewritten file is checked against its own pinned sha256. The shipped files contain no `eval` and no `new Function`, and the demo registers no Draco, Meshopt, KTX2 or Basis decoder.

## three.js

- Name: `three`
- Version: 0.188.0
- Upstream: https://github.com/mrdoob/three.js
- Tarball: https://registry.npmjs.org/three/-/three-0.188.0.tgz
- Tarball integrity: `sha512-GaivmqgAanchd5Jcw3qV2BY6HwWjkJsYDIuG7MHFNAiVFqrJJjgUtZR+wfCNNIfoWb7pFGcI5nywzfeyvCamYg==`
- Licence: MIT

| Served as | Path in the tarball | sha256 in the tarball | sha256 as served | Change |
|---|---|---|---|---|
| `three.module.js` | `package/build/three.module.js` | `39285d39d35cc2200d6f702a4ecdd72289ee905fdc47efee823b3b254221e25d` | same | none |
| `three.core.js` | `package/build/three.core.js` | `d1b39908842386771ba74ea324af1e0e9778f9c3667a95fb2e4bef07038519a7` | same | none |
| `GLTFLoader.js` | `package/examples/jsm/loaders/GLTFLoader.js` | `717f702725ebd3b22b5af22f89695b6389b4e0d9c8b5c30ac2a1031f1ed4a671` | `714c4ed18bc435e543ac9108a5c7fdfaed59a3a90fb9875cf6b19ffb238d0994` | `'three'` → `'./three.module.js'`; `'../utils/X.js'` → `'./X.js'` |
| `BufferGeometryUtils.js` | `package/examples/jsm/utils/BufferGeometryUtils.js` | `fd5a27dce7880979e264b79395d35f123a86835a9ef5b90dc5b4db697abc40c6` | `76a47368f73f45424cc39cd35ac3adf33c024f4339fc4902426bd71bd1fe5836` | `'three'` → `'./three.module.js'` |
| `SkeletonUtils.js` | `package/examples/jsm/utils/SkeletonUtils.js` | `b1632a703206c3d830de9fcbe515696770d04b71a15ee6b50afa6d2c3298c86f` | `eedd768765d6553f8082953ab3882e2c86dacc2eb7d180a312d1d52e86bb35c5` | `'three'` → `'./three.module.js'` |
| `LICENSE-three.txt` | `package/LICENSE` | `8b378ebe60e2fe500158cb0ac71cb5e8b7d92953c2abcc63a0eb90499653b5bc` | same | none |

```text
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## @pixiv/three-vrm

- Name: `@pixiv/three-vrm` (its module build bundles `three-vrm-core`, `-springbone`, `-materials-mtoon`, `-materials-v0compat`, `-node-constraint` and `-materials-hdr-emissive-multiplier`, all 3.7.0, and imports only `three`)
- Version: 3.7.0
- Upstream: https://github.com/pixiv/three-vrm
- Tarball: https://registry.npmjs.org/@pixiv/three-vrm/-/three-vrm-3.7.0.tgz
- Tarball integrity: `sha512-6kqa1kBMoQ7667ZYs3d1qPRR2z82xCIAIwDAW6D+vR2VhF1Ol82FFjugM5/54CKDtMdORIL9ySJoIAU2c3HODg==`
- Licence: MIT

| Served as | Path in the tarball | sha256 in the tarball | sha256 as served | Change |
|---|---|---|---|---|
| `three-vrm.module.min.js` | `package/lib/three-vrm.module.min.js` | `146522706013c26809f863371b23e670b7d5976cc4a1ac8941f6ce40e5001433` | `86ec7c91e76cb54dd0dcdf8e36717ff418c40256006c21cbd53b2a0e5d2a3fcd` | `from"three"` → `from"./three.module.js"` (55 places) |
| `LICENSE-three-vrm.txt` | `package/LICENSE` | `279ec82987aec7e72ecb9850bb704a87e352d577bc7581454c30f3551a88ea92` | same | none |

```text
Copyright (c) 2019-2026 pixiv Inc.

MIT License

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## Upgrading

Change both versions in `package.json` (exact, no range), run `npm install --ignore-scripts`, then update the versions and hashes in `tools/3d/copy-vendor.mjs` and in this file. A changed hash under the same version is a reason to stop.
