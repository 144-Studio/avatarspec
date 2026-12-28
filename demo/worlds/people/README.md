# Street people

Four fictional adults and their movements, for the street corner in [`demo/worlds/`](../). They come from the [Microsoft Rocketbox avatar library](https://github.com/microsoft/Microsoft-Rocketbox).

**This folder is a package of its own, under the MIT licence.** Copyright (c) 2020 Microsoft. The notice is in [`LICENSE.md`](LICENSE.md) and has to stay with these files wherever they go. Nothing here is CC0, unlike the art in the sample packages.

| Folder | Name in the library |
|---|---|
| `robin/` | `Female_Adult_04` |
| `walter/` | `Male_Adult_03` |
| `sam/` | `Male_Adult_12` |
| `dana/` | `Business_Female_01` |
| `clips-female.glb.gz`, `clips-male.glb.gz` | Five of its animations: `idle_breathe`, `listen`, `talk`, `walk`, `stroll` |

- **Where they came from:** the library at commit `0943055db6ec570bcef9f2c8b41c9e5467c808f9`. The models and movements were taken as glTF files made by [`rocketbox-threejs`](https://github.com/ch-bas/rocketbox-threejs) 0.3.0, at its `mid` level of detail, and the sharper face pictures from the library itself.
- **What was changed:** [`tools/worlds/pack-people.mjs`](../../../tools/worlds/pack-people.mjs) unpacks the mesh compression, leaves out movements the page does not play, and gzips. Clothes, skin and hair get their final look when the page draws them, in [`stages/city/skin.js`](../stages/city/skin.js).
- **The pictures:** `still.webp` and `still-tall.webp` show these people, so they are kept here too.
- **The names** belong to the files, not to anyone real. In the scene they play Nova, Moss, Scout and Juniper.

[`files.json`](files.json) lists every file with its size and SHA-256.
