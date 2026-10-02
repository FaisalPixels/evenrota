# @rota/highs-wasm

The HiGHS solver compiled to WebAssembly, with one fix. `@rota/engine` loads it instead of the npm `highs` package (plan 204a, DECISIONS §37).

It is the npm `highs` 1.15.3 build (highs-js, MIT), rebuilt from the same tagged source with the same toolchain, plus a two-line patch to HiGHS that keeps the duplicate-cut hash 64-bit on wasm32. The JS glue is byte-identical to npm `highs` 1.15.3; only `highs.wasm` differs.

## What is here

| Path | What it is |
|---|---|
| `wasm/highs.mjs` | The ES module loader (Emscripten glue), unchanged from npm `highs` 1.15.3 |
| `wasm/highs.wasm` | The patched HiGHS binary: the only committed binary of this package |
| `wasm/CHECKSUMS.txt` | Its SHA-256. The privacy scan skips exactly `packages/highs-wasm/wasm/highs.wasm`, and only while its bytes match this record |
| `types.d.ts` | The highs-js 1.15.3 type declarations, unchanged |
| `patches/0001-cutpool-64bit-hash.patch` | The fix, under the HiGHS licence (MIT) |
| `scripts/measure.mts` | Compares two builds on the DMC fixture (July): LP-level and `generate`, with memory and time |
| `LICENSE` | highs-js and HiGHS, both MIT |

Use it like npm `highs`:

```ts
import highsLoader from '@rota/highs-wasm';
import wasmUrl from '@rota/highs-wasm/runtime?url'; // Vite: the URL of highs.wasm
```

In Node the loader finds `wasm/highs.wasm` beside itself. Emscripten 6 ignores a `wasmBinary` option; pass `locateFile` to load another file.

## Provenance

| | |
|---|---|
| highs-js | `lovasoa/highs-js` tag `v1.15.3`, commit `96981da1d88bbf657d81f7f3027377ba6a7e81bf` (MIT) |
| HiGHS | submodule `ERGO-Code/HiGHS` at `04024d701f79feb8e2f18bc3df0dffc04ef05088` (tag `v1.15.1`, MIT) |
| Emscripten | emsdk `6.0.3` (emcc 6.0.3, `283e2d1`), from highs-js's `.env` (`EMSDK_VERSION=6.0.3`). Emscripten: MIT and University of Illinois/NCSA; LLVM: Apache-2.0 with LLVM exception. Build tools only; nothing of them is committed apart from the generated glue |
| Build host | Linux x86_64, CMake 3.28.3, Node 22 |
| Build command | highs-js's own `build.sh`, unchanged |
| npm `highs` 1.15.3 `highs.wasm` | `528be4365bea1d4188988646b244263f50320df55782e14d6af5bce7cd45c840` |
| unpatched rebuild `highs.wasm` | `528be4365bea1d4188988646b244263f50320df55782e14d6af5bce7cd45c840` (bit for bit) |
| `highs.mjs` (both) | `f2bdfd071d19c3745756a087026589e9240f329e38315a86f626823ae78a4036` |
| **patched `highs.wasm` (this package)** | **`2cb79c5352537808c65dd5c99239bdb92d7edce237ea29e4eca34c35d3dfdd3c`** |

## The fix

`compute_cut_hash()` returns `uint64_t`, and `HighsCutPool::hashToCutMap` is keyed by `uint64_t`, but `HighsCutPool::isDuplicate(size_t hash, …)` (`highs/mip/HighsCutPool.cpp:47`, `.h:103`) took the hash as `size_t`. On wasm32 `size_t` is 32 bits, so the hash was truncated, `equal_range()` almost never found the stored key, and duplicate cuts were kept: the cut pool swelled, and seeded solves took several times the memory and time. The patch changes the parameter to `uint64_t` in both places. Nothing else changes.

The version string HiGHS reports is unchanged (`1.15.1`, githash `04024d7`); tell the builds apart by the SHA-256 above.

## Rebuild and verify

From the repository root, on Linux or macOS with git, CMake, make, Python 3 and Node. Everything lands in the git-ignored `vendor-build/`.

```sh
mkdir -p vendor-build && cd vendor-build
git clone https://github.com/lovasoa/highs-js.git && git -C highs-js checkout v1.15.3
git -C highs-js submodule update --init           # HiGHS at 04024d7
# CI checks HiGHS out shallowly, so `git describe --always` gives the 7-character
# githash that is embedded in the binary. A full clone gives 10; pin it:
git -C highs-js/HiGHS config core.abbrev 7
git clone --branch 6.0.3 --depth 1 https://github.com/emscripten-core/emsdk.git
emsdk/emsdk install 6.0.3 && emsdk/emsdk activate 6.0.3 && . emsdk/emsdk_env.sh
cd highs-js && npm ci --ignore-scripts

# 1. Unpatched: must equal npm highs 1.15.3 bit for bit (528be436…)
./build.sh && sha256sum build/highs.wasm build/highs.mjs

# 2. Patched: must equal wasm/highs.wasm (2cb79c53…)
git -C HiGHS apply ../../packages/highs-wasm/patches/0001-cutpool-64bit-hash.patch
./build.sh && sha256sum build/highs.wasm
cmp build/highs.wasm ../../packages/highs-wasm/wasm/highs.wasm
cmp build/highs.mjs  ../../packages/highs-wasm/wasm/highs.mjs
```

To adopt a new build: copy `build/highs.wasm` and `build/highs.mjs` into `wasm/`, update `wasm/CHECKSUMS.txt` and the table above, and run the engine and web tests and `npm run check:privacy`.

Behaviour, from the repository root (the npm `highs` 1.15.3 package stays installed as this package's dev dependency, for this comparison only):

```sh
# LP text: spikes/apple/.build-out/lp, from plan 203's spikes/apple/shared/reference.mts
# (which also rewrites the spike's committed reference-*.json; restore them with git checkout)
npx tsx packages/highs-wasm/scripts/measure.mts lp node_modules/highs/build/highs.wasm
npx tsx packages/highs-wasm/scripts/measure.mts lp packages/highs-wasm/wasm/highs.wasm
npx tsx packages/highs-wasm/scripts/measure.mts compare node_modules/highs/build/highs.wasm packages/highs-wasm/wasm/highs.wasm none 1 2 3
```

The measurements are in `plans/reports/204a.md`.
