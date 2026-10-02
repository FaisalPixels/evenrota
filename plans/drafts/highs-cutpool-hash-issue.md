# POSTED 2026-10-02 as ERGO-Code/HiGHS#3345: HiGHS duplicate-cut hash truncated to 32 bits on wasm32

> Draft for `ERGO-Code/HiGHS` (plan 204a, DECISIONS §37). **Do not post.** The owner approves the exact text first. It holds no project data: the reproduction is a synthetic knapsack generated below.

---

**Title:** `HighsCutPool::isDuplicate` takes the 64-bit cut hash as `size_t`, so duplicate cuts are never found on 32-bit targets (wasm32)

**Version:** HiGHS 1.15.1 (`04024d7`), as bundled by highs-js 1.15.3 (npm `highs`).

**Platform:** any target where `size_t` is 32 bits. Seen in WebAssembly (Emscripten 6.0.3, wasm32), single-threaded, `HIGHSINT64=OFF`.

**Where:**

- `highs/mip/HighsCutPool.h:103`: `bool isDuplicate(size_t hash, double norm, …);`
- `highs/mip/HighsCutPool.cpp:47`: the definition, which calls `hashToCutMap.equal_range(hash)`.
- The callers (`HighsCutPool.cpp:535` and `:540`) pass `uint64_t h = compute_cut_hash(…)`, and `hashToCutMap` is a `std::unordered_multimap<uint64_t, HighsInt>` filled with the full 64-bit `h` (`:599`).

On wasm32 the 64-bit hash is truncated to its low 32 bits on the way in, then widened back for `equal_range`, so it only matches a stored key whose high 32 bits are zero. In practice the duplicate check never fires, and the cut pool keeps duplicate cuts. Native 64-bit builds are not affected.

**Reproduction.** A synthetic multi-dimensional knapsack (60 binary items, 8 capacity rows; weights and values from a fixed LCG), solved through highs-js's `solve()` with default options plus `random_seed`. Generator:

```js
const n = 60, m = 8;
let x = 1;
const rnd = (k) => { x = (x * 1103515245 + 12345) % 2147483648; return 1 + (x % k); };
const w = Array.from({ length: m }, () => Array.from({ length: n }, () => rnd(1000)));
const val = w[0].map((_, j) => w.reduce((s, row) => s + row[j], 0) / m + rnd(500));
const lp = [
  'Maximize', ' obj: ' + val.map((v, j) => `${v} x${j}`).join(' + '),
  'Subject To', ...w.map((row, i) => ` c${i}: ` + row.map((a, j) => `${a} x${j}`).join(' + ') + ` <= ${Math.floor(row.reduce((s, a) => s + a, 0) / 2)}`),
  'Binary', ...val.map((_, j) => ` x${j}`), 'End',
].join('\n');
// highs.solve(lp, { output_flag: false, random_seed: seed })
```

**Measured effect** (Node 22, Linux x86_64; "heap" is the WebAssembly memory size after the solve; both builds from highs-js v1.15.3 with emsdk 6.0.3, the only difference being the fix below; the unfixed build is byte-identical to npm `highs` 1.15.3):

| Problem | `random_seed` | Unfixed: time, heap | Fixed: time, heap | Objective |
|---|---|---|---|---|
| 60 items × 8 rows | 0 | 6.96 s, 42 MB | 5.36 s, 20 MB | 25125.75 both |
| 60 items × 8 rows | 1 | 6.10 s, 42 MB | 5.51 s, 20 MB | 25125.75 both |
| 60 items × 8 rows | 2 | 6.84 s, 61 MB | 5.12 s, 20 MB | 25125.75 both |
| 100 items × 10 rows | 0 | 202.2 s, 105 MB | 91.7 s, 51 MB | 42063.6 both |

On a larger real-world scheduling MIP (about 6,500 columns), the wasm heap after a seeded solve fell from 0.54–1.30 GB to 0.54–0.89 GB over ten seeds (the worst case from 1,299 MB to 892 MB), and an unseeded solve from 261 MB to 105 MB. The time change on that model was mixed: some seeds were 35% faster, others slightly slower.

Native evidence (macOS arm64, on the same scheduling MIP): emulating the truncation (`uint32_t hash`) raised the peak footprint of one solve from 402 MB to 1,024 MB. At the first separation round, the native build kept 1,033 cuts where the wasm build kept 5,004; with the truncation emulated (and `-ffp-contract=off`), native and wasm solves became identical.

**Proposed fix** (two lines):

```diff
--- a/highs/mip/HighsCutPool.h
+++ b/highs/mip/HighsCutPool.h
-  bool isDuplicate(size_t hash, double norm, const HighsInt* Rindex,
+  bool isDuplicate(uint64_t hash, double norm, const HighsInt* Rindex,
--- a/highs/mip/HighsCutPool.cpp
+++ b/highs/mip/HighsCutPool.cpp
-bool HighsCutPool::isDuplicate(size_t hash, double norm, const HighsInt* Rindex,
+bool HighsCutPool::isDuplicate(uint64_t hash, double norm, const HighsInt* Rindex,
```

It changes nothing on 64-bit targets. On 32-bit targets it changes the search path (and so, for a given seed, possibly which optimal solution is returned).

A note for highs-js (`lovasoa/highs-js`) once a fixed HiGHS is released: rebuilding picks it up; no change to the bindings is needed.
