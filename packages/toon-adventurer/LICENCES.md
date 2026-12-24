# Licences

Every art asset in this package comes from one CC0 source. The manifest, atlas data and code are Apache-2.0, like the rest of the repository.

## Toon Characters 1 (Kenney)

| | |
|---|---|
| Pack | Toon Characters Pack 1 ("Toon Characters" on kenney.nl) |
| Author | Kenney (www.kenney.nl) |
| Creation date | 26-09-2019, as stated in the pack's `License.txt` |
| Licence | Creative Commons Zero 1.0 (CC0-1.0), https://creativecommons.org/publicdomain/zero/1.0/ |
| Licence text | `License.txt` at the root of the pack's zip |
| Official page | https://kenney.nl/assets/toon-characters-1 (now https://kenney.nl/assets/toon-characters), marked "CC0 License" |
| Source used | OpenGameArt mirror, uploaded by Kenney, licence field "CC0": https://opengameart.org/content/toon-characters-1. File: https://opengameart.org/sites/default/files/kenney_toonCharacters1.zip. The kenney.nl download link refuses scripted downloads. |
| Retrieved | 2026-12-24 |
| Character used | Female adventurer, HD set: 192×256 poses (`Female adventurer/Tilesheet/character_femaleAdventurer_sheetHD.png` + `.xml`) |

sha256 of what we took:

| File | sha256 |
|---|---|
| `kenney_toonCharacters1.zip` | `54e585338e05bb4662da78a1b19283a3dda1f90dbe527353b65a4bb88b5f6297` |
| `License.txt` | `ac040c4af819a4b076443c567d72b94e806bb8e29d611e64ba714bd82828eab1` |
| `character_femaleAdventurer_sheetHD.png` | `ef33ab71269fb9191e1101915afb4f015fba3165e329c25680f01c059a94d990` |
| `character_femaleAdventurer_sheetHD.xml` | `05236d40d45d3832c9c3c471a031d4e3934d96fa6c7abfaf28767ea94667ae41` |

`tools/sprite/build.mjs` pins the two HD files and refuses to build if either hash differs; given `--zip`, it checks the zip too.

The licence text, as it appears in `License.txt`:

```
Toon Characters Pack 1

Created/distributed by Kenney (www.kenney.nl)
Creation date: 26-09-2019

License: (Creative Commons Zero, CC0)
http://creativecommons.org/publicdomain/zero/1.0/

This content is free to use in personal, educational and commercial projects.
Support us by crediting Kenney or www.kenney.nl (this is not mandatory)
```

Credit is not required by CC0. We give it anyway: art by Kenney (www.kenney.nl).
