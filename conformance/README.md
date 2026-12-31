# Conformance suite

The machine-readable conformance cases for Avatar Spec 0.1, the 1,000 test seeds, and a runner for everything a machine can check without a browser, a renderer or a person (SPEC.md §9).

## What is here

| Path | What |
|---|---|
| `seeds.json` | The 1,000 test seeds of SPEC.md §7.3 rule (a) and §9.1. Seed *i* (*i* = 0 to 999, in order) is the first 16 hex characters of sha256(`"avatarspec-conformance-0.1:"` + *i*), *i* in decimal. The first 16 are the **sample seeds** used by the cases judged by eye. |
| `tools/make-seeds.mjs` | Regenerates `seeds.json` byte-identically: `node conformance/tools/make-seeds.mjs`. |
| `initials.json` | Names, and the initial a host draws for each when a package has `renderer.initial` (SPEC.md §7.10, experimental). For a host's own tests: the runner does not use it. |
| `cases/*.json` | The cases, one file per area (below). |
| `run.mjs` | The runner. |
| `rules.mjs` | The rules for one package, which the runner and the [avatar checker](../cli/README.md) both use. |

| Case file | Class | Covers |
|---|---|---|
| `cases/package-manifest.json` | package | schema validity, safe relative paths, the REQUIRED assets of each level, lower levels present, integrity hashes, labels, `display.minPx` (SPEC.md §6, §7.1–§7.4) |
| `cases/package-assets.json` | package | L0 PNG sizes, the SVG content rule, L1 loops (frame 0, length, seams, flashes), the §8.4 budgets for L0 to L3, animated SVG as an extra only, no orphan files, every indexed file matching its sha256 |
| `cases/generator-declarative.json` | generator | `dicebear-definition/3`: options and expressions valid against the descriptor, and rules (a) to (f) of SPEC.md §7.3 |
| `cases/host-resolve.json` | host | the resolver vectors, claim hygiene, session aggregation, mood only while idle, lapse to idle (SPEC.md §3, §8.1) |
| `cases/host-render.json` | host | the badge over unreviewed packages, host-drawn labels, reduced motion, forced colours, no colour-only cues, `display.minPx`, the standard host moves, outsider text, `{name}` (SPEC.md §8.2) |
| `cases/host-sandbox.json` | host | renderer modules: the isolation forms, no nonce, the hash-pinned bootstrap, code over the port, the blob made in the frame, the public profile, the kill rules, output as an image, `pointer-events`, the exact CSP (SPEC.md §8.3) |
| `cases/producer-stream.json` | producer | snapshot first, contiguous `seq`, resume, coalescing, heartbeats, the public profile, recorded opt-in, and the consumer's (connection, agent) keying (STREAM.md §4–§8) |

## Run it

From the repository root:

```sh
node conformance/run.mjs
```

(`npm run conformance` runs the same, and CI runs it on every pull request.) It needs Node 22 and nothing else, reads the repository and writes nothing. It prints one line per check (`ok`, `FAIL`, `skip` with the reason, `note` for something worth knowing that is not a failure), then a summary, and exits with code 1 on any failure. It checks:

1. `seeds.json` regenerates byte-identically from `tools/make-seeds.mjs`, and every seed follows the published derivation;
2. every case file has the shape below, ids are unique, and every cited section exists in SPEC.md or STREAM.md;
3. its own rules, against known inputs: the schema's relative-path pattern refuses the unsafe paths of SPEC.md §7.1, the SVG screen accepts a clean animated SVG and refuses each forbidden construct, and the package sweep, run in memory over tampered packages, fails each file it cannot measure and each budget overrun, and passes the boundary cases;
4. the reference resolver against every vector in `resolver/vectors.json`, matched as `resolver/test.mjs` matches them (case `host-resolve/vectors`);
5. every manifest under `examples/` (each `*.avatar.json`, and `avatar.json` at the root of a package folder) and the `avatar.json` of every folder under `packages/`, at any depth, that holds one (`node_modules`, `dist` and `packages/.git/` are skipped and symbolic links are not followed; a package inside another is its own package), with the static checks that need no JSON Schema library: required members per kind and level, including the `if`/`then` rules, read from `schema/0.1/avatar.json`; the relative-path rule (`$defs.relativePath`, read from the schema) with resolution inside the package root; the renderer conditionals (`module` needs `entry`, `api` and `integrity`; `dicebear-definition/*` needs `definition`, `core`, `upstream`, `descriptor` and `expressionParts`); `urls` needs `index`; `display` in range; `renderer.attentionMarks` keys are attention values; `renderer.hostMotion` names are moves in `registry/motion.json` `hostMoves`; integrity values fit the SRI pattern. A package whose files are on disk also gets: every referenced file present, every integrity digest (sha256, sha384, sha512) equal to its file's, and the SVG content rule over its SVG files, the elements and strings of its style definition and the pictures in its mouth file (SPEC.md §7.10), by a linear text scan that resolves character references and CSS escapes, refuses a tag that is not well formed and does not read a package SVG over 128 KB. Every manifest under `packages/` must carry its files; an example whose files are not next to it skips the file checks with a note.
6. a sweep of every file on disk under each package folder found the same way, not only the files a manifest names (a package inside another owns its own files, a folder under `packages/` with no `avatar.json` in it or below it fails, except `LICENSES/`, `tools/`, `.git/` and `.github/` at its root, which a note names, and `.git/` there is not read at all; a file that belongs to no package fails, except in those four folders and for `README.md`, `AGENTS.md`, `PACKAGES.md`, `LICENCES.md`, `LICENSE`, `avatar-catalog.json`, `.gitignore` and `.git` at the root; and a symbolic link anywhere under `packages/` fails, and no file is read through one, `.git/` and the installed `node_modules/` of a tool in `tools/` aside, which are not read): no orphan files (`package-assets/no-orphans`: each file is the manifest, a document at the root from a closed list (README, LICENCES, LICENSE, THIRD-PARTY or VENDOR as `.md` or `.txt`, and `checks.json`), a file the manifest names, an implied sibling of a set's `sizes` or `formats`, or a file a per-avatar index lists); every file a per-avatar `index.json` lists is present and matches its `sha256`, and every per-avatar index matches the top-level index (`package-assets/index-integrity`); and the byte budgets of §8.4 for L0 and L1, per file and per set, with the length, canvas and frame rate of every animated WebP and APNG loop, read from the frame headers (`package-assets/budget-l0`, `budget-l1`, `l1-length`). The budgets are SPEC.md §8.4 as of v0.1.0, and every file on disk is measured, by its size before any byte is read: a file of a set (`small` sets included, each a set of its own) or of a sample index by its role, every other file by its extension, so a file reached only through `integrity`, a renderer, body or licence reference is measured too (an SVG at most 128 KB, a raster as a still). Stills are sized by the pixel dimensions in their PNG, WebP or JPEG header, without decoding. A raster is a loop when its role says so (an L1 set, a sample with the extension of `urls.L1`, an `.apng`). It is animated when its header says so: a PNG whose chunks, walked by length, hold `acTL` before the first `IDAT`, or a WebP whose `VP8X` animation flag is set. An animated file in an L0 set, or a sample with the role of a still, fails. A file the runner cannot measure fails: a raster extension (`.png`, `.apng`, `.webp`, `.jpg`, `.jpeg`) whose header it cannot read or whose bytes are another format, any `.gif` or `.avif` (no L0 or L1 format, and no reader here), a set file of a format with no byte budget here (a Lottie `.json` in an L1 set is held to 64 KB), and a file over 64 MiB, which is never read. dotLottie (`.lottie`) and Rive (`.riv`) files, optional L1 formats (§6.1), must carry their format's signature and count toward 2 MB per format over the whole package; 0.1 sets no per-file cap for them, and the runner prints a note that says so. The content of Lottie, dotLottie and Rive files is not screened: §7.4 bans expressions and network references in them, and a pass here does not show that they have none. A file counts once in a set total however many modes or format siblings reach it. Every still, loop and package cap applies to every file it names. Every file outside the sets belongs to a budget too: images count toward one total of 2 MB for the package; `body.atlas.image` and its data file are together at most 2 MB; `body.machine` is at most 50 KB; and the model files (`body.model.file` and every other `.glb`, `.gltf`, `.vrm` or `.vrma`) are together at most the download cap of `budget.L3.tier`, which a package with a model must declare. Renderer files, sample indexes and documents are reached by their own members, and §8.4 gives them no cap. Any other file, such as one only an `integrity` key names, fails. No raster is over 2048 px on a side, and a still whose name carries one of its set's `sizes`, or the `{size}` of `urls.L0`, has exactly that many pixels on each side. A manifest with `urls.index` fails when no integrity key fits it as a per-avatar index, when such an index lists nothing, or when its folder holds a file it does not list. The L0 set cap counts the eight core states, per format; mood and event stills are extra, and when they push a set past 512 KB the runner prints a note, not a failure; the whole L0 set, extras included, is at most 2 MB per format. At L1 an avatar (a generator's sample folder, or `assets.L1`) has at most 12 state and mood clips and at most one clip per event; a clip is one loop, whatever formats it ships in.

What it does not check, and the implementer runs and records instead: full JSON Schema validation (types, formats, enums and ranges beyond the members above), which is `node tools/validate.mjs` with `ajv`; anything that needs a renderer, a DiceBear core, a browser, a screen reader, an image decoder or a person (frame 0, loop seams, flashes, the L2 and L3 budgets beyond byte sizes and pixel widths, generator rules (a) to (f), every host case except the vectors); and live producers. The SVG screen is conservative: it may refuse an unusual but harmless file, and it does not replace parsing the SVG as XML (`package-assets/svg-content`).

The sample packages live in `packages/`. To make one of your own, read [Make an avatar](../site/content/authors.md). To check it where it is, use the [avatar checker](../cli/README.md): `node cli/avatar.mjs check <folder>`. The runner checks it too, if you put it in `packages/<name>/` with `avatar.json` at its root.

## Case shape

Each file holds an optional `$comment` and a `cases` array. Each case has exactly these members, all non-empty strings:

```json
{
  "id": "package-manifest/paths-safe",
  "title": "Every file reference is relative and stays inside the package root",
  "level": "L0",
  "class": "package",
  "requirement": "SPEC.md §7.1",
  "procedure": "What a person or harness running the case does.",
  "pass": "The observable result that counts as a pass."
}
```

- `id`: `<file name without .json>/<kebab-case slug>`, unique across the suite. Results refer to ids, so an id is never renamed or reused; a case whose meaning changes gets a new id.
- `level`: the lowest level the case applies at. A claim at level *n* covers every case of its class at levels up to *n* (SPEC.md §9.1). The stream does not depend on levels, so producer cases carry `L0`.
- `class`: `package`, `host`, `generator` (a declarative generator, SPEC.md §7.3; a generator is also a package and passes the package cases) or `producer` (STREAM.md). The consumer rule in `producer-stream.json` is a host's and has class `host`. The cases in `host-sandbox.json` apply only to a host that runs third-party renderer modules.
- `requirement`: the sections the case tests, written `SPEC.md §7.3, §9.1`, with `; ` between documents (`SPEC.md §8.5; STREAM.md §8`).
- A title that ends in `(SHOULD)` tests a recommendation: failing it does not break conformance, but the report says so. Every other case tests a MUST.
- "The first 16 seeds" means `seeds[0]` to `seeds[15]` of `seeds.json`.

## Self-certification

Conformance is self-declared against these cases and recorded in a public implementation report in the spec repository (SPEC.md §9.2). To claim a class at a level:

1. Choose the class (package, generator, host or producer) and the level.
2. Run `node conformance/run.mjs`. A host with its own resolver also runs `resolver/vectors.json` against that resolver, as `host-resolve/vectors` says.
3. Work through every case of that class at that level and every level below it: for a generator, the package cases too. Record, per case id, pass, fail, or not applicable with the reason (a host that refuses renderer modules marks `host-sandbox` not applicable).
4. Publish the report in the spec repository: the implementation and its version, the class and level claimed, the date, the version and draft of the specification the cases came from, and the result of each case. The report's exact format is not fixed yet.

"Conforms to Avatar Spec L1" is then a factual claim anyone may make while it is true. "Avatar Spec certified" does not exist in v0 and must not be claimed (SPEC.md §9.2, TRADEMARKS.md).

## Adding a case

1. Add it to the area's file in `cases/`, or start a new area as `cases/<area>.json` holding `{ "$comment": "…", "cases": [] }`.
2. Give it the seven members above. Test one requirement, cite the sections it comes from, and write `procedure` and `pass` so that two people running the case would reach the same verdict.
3. Run `node conformance/run.mjs`: it checks the shape, the id and the citations.
4. If the check can be automated without a dependency, add it to `run.mjs` too, and make sure the runner still passes on the repository.
