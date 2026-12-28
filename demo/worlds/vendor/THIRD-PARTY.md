# Third-party code in this folder

Only this notice is committed. `node tools/worlds/copy-vendor.mjs` writes the files from `node_modules`, and checks every one against the hashes in [`tools/worlds/vendor.json`](../../../tools/worlds/vendor.json).

| Library | Version | Licence | Source |
|---|---|---|---|
| three (WebGPU build, TSL, and six add-ons: ambient occlusion, bloom, rounded boxes, geometry merging, glTF loading, skeleton copying) | 0.188.0 | MIT (`LICENSE-three.txt`) | [npm](https://www.npmjs.com/package/three/v/0.188.0) |
| @pixiv/three-vrm (and its node materials) | 3.7.0 | MIT (`LICENSE-three-vrm.txt`) | [npm](https://www.npmjs.com/package/@pixiv/three-vrm/v/3.7.0) |

The only change is to import specifiers, rewritten to relative paths because the site's policy allows no import map.
