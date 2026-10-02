# Plan 204a: build HiGHS WebAssembly with the duplicate-cut hash fix, prove it, and adopt it

> **Builder instructions:** `plans/EXECUTOR-PROMPT-P23.md` governs. The branch is `plan/204a-highs-wasm-fix`, from `phase-2` after 203x has merged. Try the cloud first. If the Emscripten toolchain cannot be downloaded there, STOP: the planner decides whether to run it locally.
>
> **Drift check:**
> ```
> grep -q '"highs"' packages/engine/package.json && test -f node_modules/highs/build/highs.wasm && grep -q "locateFile" packages/engine/src/solver.ts && echo OK
> ```

## Why

DECISIONS §37. HiGHS 1.15.1, inside npm `highs` 1.15.3, cuts a 64-bit hash down to 32-bit `size_t` in `HighsCutPool::isDuplicate` on wasm32. Duplicate cuts are therefore almost never detected.

Seeded generates, which the web always runs, take 0.5–1.3 GB of wasm heap and 5–8.5 s, against 261 MB and 2.9 s unseeded (reviewer, checkpoint 1, findings 1–2). On an iPhone this risks being killed for memory. The owner chose to fix and report it.

## Current state (verified 2026-10-02)

- `packages/engine` depends on `highs` ^1.15.3 (MIT; repository `lovasoa/highs-js`).
- `solver.ts` loads `highs` lazily and uses `locateFile` for the wasm. The web worker imports `highs/runtime?url`.
- The bundled HiGHS is 1.15.1, git `04024d7` (from plan 203's report).
- The location of the bug is in `CHECKPOINT-203.md` §6, finding 1. The reviewer's one-line scratch fix was `size_t hash` → `uint32_t hash` in the `isDuplicate` signature, together with `-ffp-contract=off`, which matters only for native builds.

## Steps

### Step 1: reproduce the published package bit for bit (toolchain proof)

1. Fetch `lovasoa/highs-js` at the tag or commit that produced npm `highs` 1.15.3, with its HiGHS submodule at `04024d7`. Put it under `vendor-build/` and add that to `.gitignore`.
2. Install Emscripten at the version highs-js used, from its `build.sh` or CI. The licences are MIT and University of Illinois/NCSA; record them.
3. Build it **unpatched**. Then solve every LP in `spikes/apple/.build-out/lp`, or regenerate them with `spikes/apple/shared/reference.mts` (the LP text is in its output), with both the npm wasm and your build.
4. Expected: identical objective and primal vector on every stage, and identical `generate` Calls for the DMC fixture with no seed and with seeds 1–5.

If this baseline does not match, STOP. A patched build is meaningless unless the unpatched one is proven equivalent.

### Step 2: the patch, as small as possible

Apply the smallest correct fix. The hash argument and its stored type must keep all 64 bits on wasm32, so use `uint64_t`, not `uint32_t`. The reviewer's `uint32_t` was only a way to emulate the bug natively; here we fix the bug. Keep the patch as a file, `packages/highs-wasm/patches/0001-cutpool-64bit-hash.patch`, under the HiGHS licence. Then build.

### Step 3: measure before and after, in Node

For the DMC fixture, July, measure each case on both builds, each in a fresh process:
- seed none, and seeds 1–10;
- peak wasm heap (`WebAssembly.Memory` buffer size after each stage);
- wall time;
- status per stage;
- Strict and Soft cost;
- the Calls hash.

**Expected:**
- every stage `optimal` on both builds;
- Strict cost 0 on both;
- Soft costs within the optimiser's gap (equal, or report the gap);
- a clear drop in seeded memory and time.

The Calls may differ for a given seed (accepted in §37). Report counts only.

### Step 4: adopt it

1. Add `packages/highs-wasm`, a private workspace package (MIT), holding the patched `highs.wasm` and the matching JS glue from the same build.
2. `packages/engine` uses it instead of npm `highs`. Point the web worker's `?url` import at it.
3. The wasm is a committed binary. Add a narrow, checksum-recorded privacy allowance for exactly that path, with tests that mirror the icon allowance (and the 203x separation).
4. `README.md` in the package records:
   - the source commit;
   - the patch;
   - the Emscripten version;
   - the build command;
   - the SHA-256;
   - how to rebuild and verify.

### Step 5: everything still holds

- Engine tests: 52/52. Any test that pins Calls for a seed must be updated with a written reason, never loosened.
- Web unit and e2e tests (Chromium in the cloud; WebKit is planner-local).
- `bench/compare-dmc.mts`: report April–June generation time and Strict breaks before and after.
- The build: record the size change of the wasm chunk.

### Step 6: the upstream report (a draft only)

Write `plans/drafts/highs-cutpool-hash-issue.md`, a concise bug report for `ERGO-Code/HiGHS`, containing:
- the version;
- the platform (wasm32 / 32-bit `size_t`);
- the function and lines;
- a minimal reproduction using a **synthetic** LP that you generate, never the DMC fixture's LP text;
- the measured effect;
- the proposed fix.

**Do not post it.** The owner approves the exact text first (§37).

## Done criteria

- The unpatched toolchain reproduces npm `highs` exactly.
- The patched build gives the measured improvement, with every stage optimal and Strict 0.
- Engine and web are adopted, with all tests passing.
- The binary allowance is narrow and tested.
- The draft issue exists and holds no project data.

## Gates

- **a:** not applicable.
- **b:** the Arabic fixture generates.
- **c:** not applicable.
- **d:** the build has no new warnings; record the wasm size.
- **e:** planner-local. The real April–June import, then generate July: 0 empty Slots and 0 Strict breaks, before and after, plus time. Memory, if measurable in the browser.
- **f:** planner-local.

## STOP conditions

- The Emscripten download is blocked in the cloud.
- The unpatched build does not reproduce npm `highs`.
- The patched build is not `optimal` on every stage, or Strict exceeds 0 where it was 0.
- A licence other than MIT, BSD, Apache or NCSA would be needed.
