# Reviewer checkpoint 1: phase 2 and the Apple spike (ADR 0002)

**Prepared by:** the planner, 2026-10-02.
**For:** the reviewer (Claude), the first of the three checkpoints in brief §4.
**Product decisions:** they go to the owner, not the reviewer. The owner decides ADR 0002 after this review.

## 1. Range and plans

- **Range:** `f470df5` (tag `phase-1.3` plus the brief) .. `092ae9c` (the `phase-2` tip), on the private remote `FaisalPixels/evenrota` (DECISIONS §29).

| Plan | Merge commit | Report | Builder runs |
|---|---|---|---|
| Owner decisions, builder prompt | `46f511f`, `348742e`, … | DECISIONS §22–§35 | — |
| 201 tokens and axe baseline | `00e729b` | `plans/reports/201.md` | 4 cloud runs (three correct STOPs) |
| 202 Evenrota identity | `1d1e435` (tag `phase-2-complete`) | `plans/reports/202.md` | 1 cloud run |
| 203 Apple spike and ADR 0002 | `225a300` | `plans/reports/203.md`, `docs/adr/0002-apple-app-architecture.md` | 1 local run (Xcode) |

Each report ends with the planner's spot-check: re-run checks, one mutation, a diff read, and the local real-file and privacy runs.

## 2. Every deviation, judgement call and open doubt

### Process

1. **Builders run in the cloud** through one-off routines on a private GitHub repo; Apple and real-data steps run on the Mac (§28, §29). This replaces phase 1's "never push" for `phase-2` and the `plan/2NN` branches only. A privacy `--ref` scan runs before every push.
2. **Routines attach every claude.ai connector by default** (Gmail, Drive and others). The planner stripped them before every run; the routines that ran had `mcp_connections: []`.
3. **WebKit could not be downloaded in the cloud** (403). The planner ran the WebKit e2e on the Mac for 201 and 202: 53 passed, 2 skipped by design (§32). The owner's allowlist change is still pending.

### Plan 201

4. Plan 019's "0 axe violations" was wrong. The committed axe suite found three defects already on `phase-1.3`:
   - the danger button at 4.45:1 (§30: light `hard` is now `#b02f27`);
   - the Home badge failing at 17 of 360 hues (§34);
   - the "On call today" initials failing at **every** hue, worst 3.07:1, never seen by an e2e (§34).

   All three are fixed, and a 360-hue unit sweep guards the identity colours.
5. Four additive token keys (`--color-backdrop`, `--color-print-*`) changed the snapshot. They were accepted as additive-only (§33), and the 0 value changes were proven.
6. `@source not "../scripts"` in `index.css` stops Tailwind picking up a stray `.shadow` utility from the generator.
7. The Apple colour sets carry their "generated" header in `info.author` (JSON has no comments). Swift names `xl2`–`xl4`.

### Plan 202

8. The icon script arrived in step 2, not step 3, so no hex was hand-typed. `build-tokens.mjs` got a one-line exclusion for `AppIcon.appiconset/`.
9. pdfmake silently drops a footer that does not fit the bottom margin. The rendered test caught it, and the margin was changed to 2 pt. `alignment: 'right'` is used because pdfmake has no logical alignment.
10. The privacy binary allowance is exactly two path patterns, checked by full-path checksum. It is tested with synthetic bytes, and passed `--history` locally.
11. "This file is not **an** Evenrota backup." The article changed with the name.

### Plan 203

12. **Option C cannot be identical:** native HiGHS 1.15.1 (the same source as `highs` 1.15.3) picks different optimal solutions from wasm, even single-threaded and without FMA.
13. **Memory:** one solve takes about 350–440 MB in any option. Repeated solves in one worker reach 1.06–1.55 GB, because wasm memory does not shrink. No real device was tested, and simulators don't enforce limits. The ADR proposes a fresh worker per solve, plus a real-iPhone check before plan 210.
14. **Option A's solve times vary more than B's** on the SE and iPad (up to 7.6 s, against B's 3.9 s maximum). WebKit may throttle a hidden web view; plan 204 must investigate.
15. B failed to launch once on the SE (no crash report, never repeated in 30+ launches; that batch was re-measured).
16. Airplane mode on the simulator is evidenced by 0 sockets plus the scheme-only policy. The simulator has no airplane switch.
17. Spike simulators ("Spike203 …") are kept, shut down, and `spikes/apple/.build-out/` holds 1.2 GB of ignored output, both for the review. Delete them after it.

### Known and open

18. An iOS 26 runtime (the minimum OS, §24) is not installed. All Apple evidence is iOS 27. Plan 204 decides whether to download it.
19. The tagline stays "Fair on-call, made simple"; a trademark search for "Evenrota" was not done (§22).

## 3. Fresh check outputs (at `092ae9c`)

| Check | Result |
|---|---|
| `npm run typecheck` | 0 |
| `npm test` | engine 52/52; `tokens:check` 25 match; `icons:check` 16 match; web 639/639 |
| `npm run lint:rtl -w @rota/web` | 0 |
| `npm run build -w @rota/web` | 0; main chunk 378.86 kB (gzip 106.33 kB); the known lazy-chunk notice only |
| `npm run check:privacy` | 0 hits (448 files) |
| `npm run check:privacy -- --history` | 0 hits (1,279 blobs, 371 commits, every ref) |
| e2e | `apps/web` and `packages` are byte-identical to the plan 202 merge (`git diff --quiet 1d1e435 HEAD -- apps/web packages`), so the plan 202 results stand: Chromium 55 passed (cloud) and WebKit 53 passed with 2 skipped (Mac). axe: 0 violations, `--repeat-each=10` 20/20 |
| Apple (spike) | `xcodebuild`, 0 warnings for A, B and C. Per-device results are in `plans/reports/203.md` |

## 4. Real-file counts (gate e, the owner's Mac; counts only)

| Run | Generation (July) | PDF | Excel | Page file | Brand |
|---|---|---|---|---|---|
| `phase-2` before 201 | 0 empty, 0 Strict, 15 Soft | 1 page, 0 phone-like | 1 sheet, 75 fills, 0 phone cells | 32 rows, no URL | — |
| plan 201 | same | same | same | same | — |
| plan 202 | same | same, plus 3 grey fills (the footer) | same | same | footer on 1/1 PDF page; Creator, Excel note and page footer present; real Excel round trip "31 days, 155 Calls" |

## 5. What the reviewer should probe

- **The ADR's claim that C cannot be identical.** Is the native build configured like the wasm build (options, presolve, the random seed inside HiGHS, threads)? A configuration difference would change the recommendation's strongest argument.
- **Byte-equality in A and B.** The references reproduce (the planner re-ran them). Check that the apps really solve the committed `fixture-july.json`, and are not echoing a bundled answer.
- **The memory doubt (13)** and whether "a fresh worker per solve" is enough before plan 210.
- **The identity sweep** (`identityContrast.test.ts`): does its OKLCH maths match what browsers draw? It pins one point against axe's own measurement.
- **The privacy allowance for binaries:** can anything other than the two icon paths slip through?

## 6. Reviewer verdict (2026-10-02)

The verdict is recorded verbatim below. Its probes and builds stayed in the planner's scratch directory and were not committed.

## Reviewer checkpoint 1: verdict

**Reviewer:** Claude, independent of the planner and the builders. 2026-10-02.
**Range:** `f470df5..5f852a3` (`phase-2`), plus the plan-203 working copy and its `.build-out/`.
**Overall: ACCEPT WITH FINDINGS.**

- **Plans 201 and 202:** accepted.
- **Plan 203's evidence for A and B:** accepted. I reproduced it and could not break it.
- **ADR 0002:** must be corrected before the owner decides. Two of its central claims are wrong:
  - Option C *can* be made identical (finding 1).
  - The memory risk is worse than the ADR says, and its proposed mitigation does not fix it (finding 2).

**Is the recommendation of option A supported?** Yes, but not for the reason the ADR gives first.

The ADR's strongest argument is that C is impossible because "the solvers themselves diverge". That is false: the divergence comes from a compiler flag and a HiGHS bug that only affects 32-bit builds. A still wins on these grounds:
- **No port:** it reuses the 3,246-line engine and the 3,214 lines of web parsing and migration unchanged.
- **One source of rule logic** instead of two.
- **Byte-identity holds by construction**, rather than through a patched, flag-pinned HiGHS fork plus a byte-exact Swift port of the model and LP writer.
- **B carries the App Store Guideline 4.2 risk.**

A's memory risk (finding 2) is shared by B and by the web app on iPhone Safari today. It must be resolved on a real device before plan 210 whichever option is chosen.

Throwaway probes and outputs are in `scratchpad/review-1/` (listed at the end). No tracked file was changed in either worktree, nothing was committed or pushed, and no simulator is booted.

---

### Findings

#### 1. Option C *can* give bit-identical solves. The ADR's "cannot be identical" is wrong. **Severity: blocker (for the ADR text, not the code)**

**The configuration matches.** I compared the wasm build (`highs` 1.15.3, the engine's legacy `highs.solve()`) with native HiGHS 1.15.1 (`04024d7`), built for macOS arm64 from the spike's own source copy:

- **Options:** a full dump of every option the wasm API exposes, `Highs_writeOptions` against `model.options.export()`, has **0 differing values**. The only lines missing on the wasm side are the thread, parallel and file options that the new JS API hides. The legacy `solve()` sets nothing beyond what it is passed: `highs.mjs` reads the model, then applies the passed options, then runs.
- **Engine options:** the engine passes only `output_flag`, `time_limit=20` and `mip_rel_gap=0.001` (soft stage), which `lp-checksums.txt` also records. `random_seed` is the default on both sides.
- **The model as read:** the `writeModel` output is byte-identical (16,484 lines).
- **The presolved model:** the `writePresolvedModel` output is byte-identical (12,581 lines).

**Native macOS reproduces the iOS results exactly.** My default build gives the same 155 / 221 / 107 differing columns and the same seed-1 objective as the spike's iOS XCTest (6000.2233829399993). The `-ffp-contract=off` build also matches the spike's variant: 157 / 386 / 196 columns and 6000.2230443850003. So macOS arm64 is a faithful stand-in for iOS arm64.

**Where the divergence starts:**
- **LP relaxation, default build** (`solve_relaxation=true`): `none-soft` reaches a different optimal vertex (237 columns differ).
- **LP relaxation with `-ffp-contract=off`:** identical to wasm on all three stages (0 differing columns). The LP-level difference is FMA contraction; wasm has no FMA.
- **The MIP still differs after that.** The two HiGHS logs are identical through the J and R heuristics (same incumbents, same 456 LP iterations). They split at the first cut separation: native keeps 1,033 cuts, wasm 5,004 (`none-strict`).

**The cause is a 32-bit bug in HiGHS's duplicate-cut check.** In `highs/mip/HighsCutPool.cpp:47` (and `.h:103`), `HighsCutPool::isDuplicate(size_t hash, …)` receives the `uint64_t` from `compute_cut_hash`. On wasm32, `size_t` is 32 bits, so the hash is truncated, and `hashToCutMap.equal_range(hash)` almost never finds the 64-bit key. **Every wasm build of HiGHS therefore silently keeps duplicate cuts.** The plan 203 report guessed this ("32-bit `size_t` in hashing"), but the ADR turned the guess into "impossible".

**The proof.** I patched one line in a scratch copy of the source (`size_t hash` → `uint32_t hash`, emulating wasm32) and built with `-ffp-contract=off`. Then I solved the six committed LPs:

```
none-cover  objective exact: True | primal differing: 0 of 6184
none-strict objective exact: True | primal differing: 0 of 6184
none-soft   objective exact: True | primal differing: 0 of 6534
1-cover     objective exact: True | primal differing: 0 of 6184
1-strict    objective exact: True | primal differing: 0 of 6184
1-soft      objective exact: True | primal differing: 0 of 6534
```

Both changes are needed. With the patch alone (FMA left on), `none-soft` still differs in 349 columns and `1-soft` in 140.

**Recommended action:**
- **Planner:** revise ADR 0002's C column, its C risk and its recommendation paragraph. C *could* match the web, but only with a patched and flag-pinned HiGHS build, a byte-exact port of `writeLP` (or of the model handed to HiGHS), and a cross-language parity test kept up forever. Recommend A for cost and single-source reasons. Record the HiGHS defect in DECISIONS.
- **Owner question:** should the HiGHS duplicate-cut bug be reported upstream (ERGO-Code/HiGHS and lovasoa/highs-js)? Fixing it changes the web's Calls for a given seed once (see finding 2), so it is a product decision. Nothing has been sent anywhere.

Evidence: `probe.c`, `probe2.c`, `wprobe.mjs`, `wprobe2.mjs`, `cmp.py`, the `mac/build*` builds, `highs-patched/` and `runs/`.

#### 2. The memory diagnosis is wrong, and "a fresh worker per solve" does not fix it. **Severity: should-fix (before plan 204's `EngineHost` design; must be closed before plan 210)**

The ADR says one solve needs about 350 MB and that a reused worker grows past 1 GB because wasm memory never shrinks. Two things undermine that:
- **The spike measured unseeded solves only.** Its 350–440 MB "one solve" figures come from `-autorun measure`, which solves only `fixture-july.json` with no seed (`AutoRun.swift`, `AutoRunB.swift`).
- **The web always seeds.** `useRotaMonth.ts:210` passes `options: { seed: opts?.seed ?? newSeed() }`.

**Measurements** (Node, the same wasm). Each line is a fresh process with one `generate`, giving the wasm heap after the solve (`seedmem.mts`):

```
seed none: 2.9 s, wasm heap  261 MB      seed 3: 6.6 s,  903 MB
seed 1:    6.4 s, wasm heap 1299 MB      seed 4: 8.5 s, 1146 MB
seed 2:    7.2 s, wasm heap  991 MB      seed 5: 5.3 s,  542 MB   (seed 42: 542, seed 12345: 638)
```

Repeated solves in one instance do **not** grow (`mem.mjs`, `mem2.mjs`): `none, none, none` stays at 261 MB, and `1, 1, 1` stays at 1,299 MB. So the 1.06–1.55 GB the spike saw is the seed-1 solve itself, not reuse. A fresh worker's first seeded solve still reaches about 0.5–1.3 GB.

**The same HiGHS bug is the main cause.** Peak footprint of native `1-soft` (`/usr/bin/time -l`):
- correct 64-bit hash: **402 MB**;
- with the wasm32 truncation emulated: **1,024 MB**.

`none-soft` goes from 120 to 264 MB. This also explains why the spike's native C peaked at 343–353 MB across all six stages, seed 1 included, while the ADR says "native HiGHS needs about the same as the web view". That is true unseeded only.

**Recommended action** (plan items for 204, plus an owner question):
- **(a)** Re-measure memory and time on a real iPhone (the oldest supported model) with several seeds, not the unseeded fixture.
- **(b)** Evaluate a HiGHS wasm build with the `isDuplicate` fix. It should cut the heap roughly 2.5× and speed up the soft stage. It changes the Calls the web produces for a given seed, so the **owner** must accept a one-time change and new `reference-*.json` files.
- **(c)** Keep worker-per-solve and the `webViewWebContentProcessDidTerminate` restart, but as hygiene, not as the memory mitigation.
- **(d)** Note that the web app on iPhone Safari carries the same risk today.

#### 3. Timings are unseeded, and the 20-second wall-clock stage limit threatens identity on slow devices. **Severity: should-fix (plan 204 note)**

**The ADR's numbers understate real Generate times.** Its cold and warm numbers (about 2.4–4.4 s) are unseeded. Seeded solves take 1.3–3× longer in Node (3.9–8.5 s, against 2.9 s unseeded), and A on the SE was already about 1.6× Node.

**A slow device could hit the stage limit.** `generate.ts:28` sets `DEFAULT_STAGE_SECONDS = 20` as HiGHS's wall-clock `time_limit`. A stage that stops at the time limit returns a timing-dependent incumbent, so the "identical Calls" guarantee (A, B or C) silently fails there, and on a throttled device.

**Action (plan 204):**
- Measure the worst seed on the SE or a real device.
- Show `time-limit` outcomes as "not reproducible" in the identity test.
- Consider whether the limit should scale.

#### 4. A and B really solve the fixture; they do not echo an answer. **Severity: note (verified)**

**The code path.** `AutoRun.swift` reads `shared/fixture-july.json`, then calls `CoreEngine.call("generate", …)`, which goes through `window.core.call` to the worker. There, `entry.ts` calls `generate(input, createHighsSolver(...))` and computes `canonicalResult(result)`. Nothing reads `reference-*.json`: `grep -rn reference A-hybrid B-shell common` finds only a TS lib directive. B drives the web build's own `engine.worker-*.js` through its protocol.

**The bundle is built from committed source.** I rebuilt `core.js` from `phase-2`'s `entry.ts` with the build script's esbuild flags. It is `cmp`-identical to the `core.js` inside the built `SpikeA.app`, and `highs.wasm` and the fixtures match too. The bundle does not contain the reference doctorIds.

**A fresh run reproduces the references.** One option-A full run on the "Spike203 iPhone 17 Pro Max" (`xcrun simctl launch … -autorun full -runLabel review-full`): `A-none`, `A-1` and `A-arabic-none` are all `cmp` byte-equal to `shared/reference-*.json`. The run also showed:
- cold solve 3,582 ms;
- the Arabic echo byte-equal;
- cancel rejected, and the next solve gave the same Calls;
- the probe fetch blocked.

**Mutating the input changes the answer.** I edited a scratch copy of the same app binary, changing only the bundled `fixture-july.json`, re-signed it ad hoc and ran it in measure mode:

| Edit | Result |
|---|---|
| `options.seed = 1` | Output **equals `reference-1.json`**, not `reference-none` |
| `options.seed = 7` | Output differs from both references (optimal, Strict 0, 155 Calls) |

**Hygiene point.** The build phases copy `shared/*.json`, the reference answers included, into both app bundles (`gen_xcodeproj.py:207–208`). Nothing reads them, but in plan 204 the references should live only in the test target.

After the run I reinstalled the original app and ran `xcrun simctl shutdown all`; 0 simulators are booted. The run's result files remain in that simulator app's Documents.

#### 5. The identity contrast sweep's maths matches what browsers draw. **Severity: note (verified)**

**The maths is correct.** `identityContrast.test.ts` uses Ottosson's OKLab matrices and the standard sRGB transfer function and WCAG luminance. Both are correct; CSS Color 4's XYZ path differs by about 1e-6.

**Real browsers agree with it** (`oklch-browser.mjs`). I painted all 720 identity colours plus the pin on a canvas in Playwright's Chromium 153 and WebKit 26.6:

| Check | Chromium 153 | WebKit 26.6 | The test |
|---|---|---|---|
| Pin, `oklch(0.55 0.11 184)` | `#008679`, 4.48:1 | `#008679`, 4.48:1 | `#008679`, 4.48:1 |
| Pixels within 1/255 of one of the test's two renderings | 721 of 721 | 721 of 721 | — |
| Worst avatar (`0.53 0.13`) | 4.65 | 4.66 | 4.651 at 194° |
| Worst badge (`0.53 0.11`) | 4.84 | 4.83 | 4.836 at 195° |

Most pixels equal the clipped rendering (Chromium 699 of 721, WebKit 689).

**Wide-gamut screens are also safe.** On P3 screens, out-of-sRGB hues render unclipped. Using the true (unclipped) luminance, the worst cases are 4.93 and 4.98.

**The margin over 4.5 is thin (0.15).** The sweep is the right guard; keep it on every token change. The test file passes (15/15, together with the binary-policy tests).

#### 6. The privacy binary allowance can be satisfied by a vendored-font checksum record. **Severity: note (low; fix cheaply)**

**The gap.** `recordedFontChecksums` (`scan.ts:260–287`) merges two kinds of key into one map: brand-icon records, keyed by full path, and vendored-font records, keyed by "file name". A font record, however, accepts any text after the two spaces, including a path. A line like this in `apps/web/src/features/export/fonts/CHECKSUMS.txt`:

```
<sha256>  design/generated/apple/AppIcon.appiconset/anything.png
```

makes `binaryPolicy` skip any PNG with those bytes in the icon directory. The icon pattern `^design/generated/apple/AppIcon\.appiconset/[^/]+\.png$` accepts any name there.

**Proof** (`priv.mts`, run against a scratch fake root): an icon path vouched for by a font record gives `skip`; the same bytes elsewhere give `flag`, and `skip` in history mode.

**Why it is low risk.**
- `icons:check` regenerates the two icon `CHECKSUMS.txt` files, so editing *those* is caught.
- The font records are not generator-checked, but abusing them needs a deliberate edit to a committed checksum file.
- Otherwise the allowance holds: the real map has exactly 4 path-keyed entries (the 3 app icons and the touch icon), and the synthetic tests cover tampered bytes, other paths, nested paths and a missing record.

**Action (small follow-up):** keep the two record kinds in separate maps, or reject `/` in font-record names, and add one test.

#### 7. Skim of the 201/202 gate areas. **Severity: note (no defects found)**

- **Product name versus the domain noun:**
  - `PRODUCT_NAME` is used for the product only: title, `app.title`, `versionTooNew`, `backup.invalid` ("an Evenrota backup"), the Excel note ("edit the Rota in Evenrota"), and the PDF footer, creator and producer.
  - Nav and page "Rota" stay as the domain noun.
- **Never-change identifiers:** `rota:state`, `app: 'rota'` and `rota-backup-*.json` are kept, with new tests in `backup.test.ts` and `persistence.test.ts`. The spike's display names are "Evenrota Spike A/B", and `rota:state` is only read.
- **Removal/zero:**
  - `OnCallToday` still falls back to `var(--color-hard)` when there is no Call.
  - The Home badge and initials only change colour tokens.
- **Time zones:** no date code changed.
- **Arabic:**
  - No string or bidi logic changed.
  - The PDF footer uses `alignment: 'right'` on an LTR sheet. That is fine today; revisit it if a sheet ever becomes RTL.
- **Build and privacy:** I accept the package's §3 table. I re-ran only the two test files above.

---

### Questions for the owner

1. **ADR 0002 after the correction:** A remains the recommendation. Do you accept it knowing that C is *possible* but costly and fragile, rather than "impossible"?
2. **The HiGHS duplicate-cut bug:** may it be reported upstream? And may plan 204 evaluate a fixed wasm build? Doing so changes the Calls the web gives for a given seed once, and cuts memory and time.
3. **A real-device check:** can a physical iPhone (ideally the oldest you intend to support) be connected before plan 210, for seeded memory and time measurements?

### Scratch artefacts (`scratchpad/review-1/`)

| Artefact | What it is |
|---|---|
| `probe.c`, `probe2.c` | Native HiGHS probe programs |
| `mac/build`, `mac/build-off`, `mac/build-pat`, `mac/build-patfma` | Native builds: default, fp-contract off, patched with fp-contract off, patched with FMA on |
| `highs-patched/` | Source copy with the one-line patch |
| `wprobe*.mjs` | Wasm probes |
| `cmp.py` | Primal comparison |
| `runs/` | Option dumps, written and presolved models, solutions |
| `mem*.mjs`, `seedmem.mts` | Memory probes |
| `A-none-seed1.json`, `A-none-seed7.json`, `mut-*/` | The mutation run's outputs and edited app copies |
| `oklch-browser.mjs`, `tw.mjs` | Colour checks |
| `priv.mts`, `fakeroot/` | Privacy probe |
| `core-rebuilt.js` | The rebuilt option A core bundle |

Nothing outside this folder was written, apart from the simulator app's Documents (finding 4).
