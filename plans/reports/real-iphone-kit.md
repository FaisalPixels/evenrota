# Real-iPhone measurement kit

Status: kit implemented; permitted host/build gates passed. **No simulator execution and no physical-iPhone acceptance. DECISIONS §§38/47 remain open for the owner session.**

Branch: `plan/real-iphone-kit`, created from planner-approved phase-2 `9a0b9f0051654eb2100bdc3825253f55146afef8`. The initial T3 checkout was actually phase-1 `714ad4d`; work stopped until the planner explicitly approved the corrected base. No push, merge, main or phase-1 mutation.

## Round 2: current solver-memory implementation

Planner requested closing the host-only measurement gap before the session. **Implemented:** the opt-in core now measures **“wasm linear memory (solver heap)” inside the actual HiGHS worker**, separate from **“host app footprint”**. Physical-device acceptance is still pending; the builder ran no simulator or Playwright session.

- The pinned HiGHS JS glue already exposes `memoryBytes`. Its getter is `heapU8().buffer.byteLength`; `heapU8` returns the current `HEAPU8` view, rebuilt from `wasmMemory.buffer` when memory grows. Added only `createHighsSolver().wasmMemoryBytes()` to read that getter without initializing another runtime; it returns null if no runtime is loaded. The existing solve algorithm, limits/options and pinned loader/WASM bytes are unchanged.
- `apple/core/solverMemory.ts` wraps the existing solver **only for measurement**. It samples fresh byte lengths before and after cover/strict/soft, records `beforeBytes`, `afterBytes`, per-stage `peakBytes` and overall `maxSeenBytes`. WASM linear memory cannot shrink within this instance, so the after-stage capacity retains growth during a synchronous solve, even after HiGHS frees individual allocations. Capacity is not live allocation, resident bytes or a total WebContent footprint.
- The worker's `performance.memory.usedJSHeapSize` is read only if available and accessible. Before/after and max-observed JS heap readings are returned when possible, explicitly labelled stage-boundary samples rather than a true JS peak. Missing/denied access stays null and says unavailable; no zero or fabricated JS heap is inferred.
- Only the opt-in XCTest request adds `measureSolverMemory: true`. The core reuses the same warmed worker/HiGHS runtime and returns `solverMemory` alongside the normal result through **the existing generate → EngineHost JSON reply**. No protocol kind, Swift bridge model, global WebAssembly monkey-patch or second solver runtime was introduced. The normal generate branch does not sample memory or gain diagnostic result fields.
- Schema **2** attachments distinguish each seed's `solverMemory` from `hostAppFootprint`, retain the maximum WASM capacity across seeds and label both metrics in the readable summary. XCTest requires valid positive before/after readings for every stage and a consistent maximum, in addition to optimal statuses and the host peak. The physical export validator rejects missing/inconsistent solver samples too; it cannot pass a round-1 host-only result.
- The serial Node runner now uses the **same measurement wrapper and getter**. Each seed still has its own fresh warmed process. Existing `peakRssBytes` is retained separately. All ten canonical hashes equal the round-1 and report-204 references. The same full-size fixture and seeds remain in use, including historical worst seed 9.
- [REAL-IPHONE.md](../../apple/REAL-IPHONE.md) step 16 adds an **optional** Instruments Activity Monitor capture targeting the **physical iPhone / All Processes**, with app and owned WebContent PID filtering, metric/units to record, a simultaneous process-footprint sum (not sum of separate peaks), trace saving and a host-only Debug navigator gauge cross-check. The template's presence is locally verified by `xcrun xctrace list templates`; exact physical-device UI labels and free-account counter access remain explicitly unverified. Do not add WASM capacity again to process footprint.

### Round-2 Node WASM comparison (16 October 2026)

Run serially on this 16 GB M4 / Node 22.23.2, from `b162764` plus the round-2 measurement patch. Other workloads were active. These timings are not a controlled speed comparison with round 1. No failed/non-optimal seed was retried.

```sh
npx tsx packages/engine/bench/real-iphone.ts --output apple/.build-out/real-iphone-kit-r2/node-baseline.json
```

| Seed | Cover MiB before → after | Strict MiB before → after | Soft MiB before → after | Max WASM MiB | Generate ms | Node peak RSS MiB |
|---|---:|---:|---:|---:|---:|---:|
| 1 | 20.25 → 20.25 | 20.25 → 60.69 | 60.69 → 542.12 | 542.12 | 7216.7 | 482.1 |
| 2 | 20.25 → 20.25 | 20.25 → 60.69 | 60.69 → 761.94 | 761.94 | 9493.9 | 650.5 |
| 3 | 20.25 → 20.25 | 20.25 → 60.69 | 60.69 → 542.12 | 542.12 | 6055.6 | 494.4 |
| 4 | 20.25 → 20.25 | 20.25 → 60.69 | 60.69 → 878.12 | 878.12 | 12962.5 | 544.4 |
| 5 | 20.25 → 20.25 | 20.25 → 60.69 | 60.69 → 542.12 | 542.12 | 8528.1 | 483.0 |
| 6 | 20.25 → 20.25 | 20.25 → 60.69 | 60.69 → 892.06 | 892.06 | 14153.3 | 443.8 |
| 7 | 20.25 → 20.25 | 20.25 → 60.69 | 60.69 → 737.19 | 737.19 | 8525.0 | 593.4 |
| 8 | 20.25 → 20.25 | 20.25 → 60.69 | 60.69 → 857.00 | 857.00 | 6291.2 | 544.1 |
| 9 | 20.25 → 20.25 | 20.25 → 60.69 | 60.69 → 869.81 | 869.81 | 10894.7 | 578.6 |
| 10 | 20.25 → 20.25 | 20.25 → 60.69 | 60.69 → 650.56 | 650.56 | 6503.6 | 630.9 |

**All 30 stages optimal**; every row Strict 0 / Soft 6000 / 155 Calls, canonical hashes unchanged. **Largest solver heap capacity: seed 6, 892.06 MiB (935,395,328 bytes)**. JS heap API: **unavailable in all ten Node processes**. This run's slowest seed was also 6: **14,153.3 ms** overall / **12,861.3 ms** soft stage, below the unchanged 20 s stage limit. Seed 9 remains included because it was the historical worst, not because any single noisy run can prove a stable timing ranking. Compare the iPhone's `solverMemory.maxSeenBytes` against this WASM column; RSS and host footprint are separate measures.

### Round-2 verification and handoff

All evidence under `apple/.build-out/real-iphone-kit-r2/`:

- `solver-memory-tests.log`: targeted `npx vitest run apple/core/solverMemory.test.ts --maxWorkers=1`, **5 passed**. Covers growing stage-boundary readings, optional/denied JS API, failed/missing memory and a real solve with the pinned WASM whose canonical result equals normal generate. The ordinary result has no `solverMemory` field and an unloaded memory read does not allocate a runtime.
- `host-tests.log`: **9 host cases passed**, expanded mutations now refuse absent/inconsistent solver memory in exported results.
- `engine-typecheck.log`, `core-typecheck.log`: engine and core typechecks passed.
- `preflight-final.log`: all six reference/golden `--check` scripts, asset checks, deterministic core, schema/class-list and scan-host checks passed. **No tracked golden/reference/fixture changed or regenerated.** Same WASM checksum as round 1. Final measured core SHA-256: `e9d912de1eae2c0c4483b4fd1bcdb7aee0ae1904f3c7bdc73332b267b8956e03`.
- Final-source build-only gates: `build-simulator-final.xcresult` / `.log` **PASS** for arm64 + x86_64; `build-device-final.xcresult` / `.log` **PASS**, generic iPhone with `CODE_SIGNING_ALLOWED=NO`, measurement-only scheme. Both result bundles report **0 warnings** (`simulator-warnings.txt`, `device-warnings.txt`). No simulator/device execution.
- The original **`apple/.build-out/real-iphone-kit-r1/queue.sh`** remains the planner's SE smoke entry point. Its expected HEAD is updated after the round-2 commit. It still runs only the opted-in measurement under the shared simulator lock. **Not started by the builder.**

Remaining scope: the actual free-provisioning phone session and §38/§47 result review. WASM capacity now covers the solver-side gap, but whole app-plus-WebContent physical footprint remains the optional Instruments measurement, not a claim made by the capacity number.

## Round-1 implementation record (historical)

- Read DECISIONS §§38/47; report 204 (worst seeds, probe, free provisioning), Apple README/test runner, EngineHost, ReferenceTests, EngineHostTests, ThrottlingProbeTests, make-reference, and the tracked anonymised DMC fixture. No private name mapping, exported `rota-backup-*.json`, or Downloads file was opened. No privacy scanner was run, because it reads the private mapping.
- The fixture remains full-size: **43 doctors, 5 slots/day, 455 April–June history Calls, July 2026 (155 generated Calls)**. `Fixture.july(seed:)` loads it from the unit-test bundle, never the app's shipped resources. `make-reference` imports today's engine; `build-core.sh` bundles today's engine into the actual WKWebView worker. The engine still solves **cover → strict → soft**, with **20 s/stage** by default.
- Existing ReferenceTests and `WorstSeedTests.testSeeds1To10` treat time-limit as a skip, appropriate to their historical reproducibility purpose but insufficient for §47. The placement probe runs the seeded current fixture in three WebView placements and measures only total elapsed time; it does not assert stage optimality or measure memory. Default placement remains `.keyWindow(alpha: 0)`. EngineHost's separate solve worker and cancellation/recovery behavior are unchanged.
- Added **`WorstSeedTests.testRealIphoneMeasurement`**, reusing Fixture, SharedEngine and canonical hashing. It skips immediately unless `EVENROTA_IPHONE_MEASURE=1`; no new class or canonical class-list change. Seeds 1–10 include historical worst seed 9. Every expected stage must exist, have valid elapsed time and be optimal. Time-limit/failed/missing stages or memory fail with seed/stage messages, never skip. The test stops at the first failed seed without retrying and retains partial rows.
- JSON and readable text are `.keepAlways` XCTest attachments (`real-iphone.json`, `real-iphone-summary.txt`). Include destination, hardware model/iOS, thermal states, revision, fixture/core hashes, warmup and total generate/worker times, stage status/times, costs, Calls hash/count and memory. An exceptional bridge/warmup failure still attaches partial diagnostics when the process survives.
- **Memory scope:** `task_info(TASK_VM_INFO).ledger_phys_footprint_peak` is the host process's kernel lifetime high-water physical footprint, with current footprint alongside it. Fallback: Darwin `getrusage.ru_maxrss` lifetime peak RSS in bytes. These are genuine peaks rather than an end-of-solve sample. **Neither includes the separate WebKit WebContent process containing the WASM solver.** The test and guide disclose that limit. Missing both metrics fails the measurement. Peaks accumulate across seeds; they are not per-seed deltas.
- Added **`test.sh --real-device` / `--device-id <UDID>`**, dispatching before the simulator shutdown trap or normal preflight. Selection uses `devicectl` JSON and explicitly requires a *physical iPhone*, never a simulated “connected” device. Auto-selection requires exactly one connected phone; a CoreDevice ID can also resolve to its hardware UDID when explicitly supplied.
- The real path runs only the measurement, with independent timestamped derived data/results under `apple/.build-out/real-iphone/`. `EvenrotaMeasurement.xcscheme` has only the app and hosted unit tests, avoiding the UI runner's extra signing target. The app target's effective Personal Team is read from Xcode build settings and applied to the tests; automatic signing uses `-allowProvisioningUpdates -allowProvisioningDeviceRegistration`. No Apple Account/password handling, signing identity changes, identifier overrides, or store-reset flags.
- Opt-in/revision are written into the generated `.xctestrun` rather than trusting Mac environment forwarding to hardware. Other test targets are removed and OnlyTestIdentifiers is pinned to this single method. Retries/parallel tests are disabled. Export runs after test failure too; missing, simulator, partial, malformed, non-optimal or memory-less results fail the export gate. Result bundle, logs and original attachment manifest remain available.
- Added `--measure` only for the planner's explicitly selected simulator smoke test, requiring exactly one device and this one method. It is not enabled in the normal suite. Existing normal test behavior is preserved.
- Shared `packages/engine/bench/real-iphone-fixture.ts` now supplies make-reference and the Node measurement. `real-iphone.ts --check-fixture` checks the tracked July input against today's fixture without solving or regenerating anything. The physical runner uses this cheap freshness check, assets/core and canonical class checks, avoiding unrelated parity solves during the owner session. No tracked reference/golden was regenerated.
- Added first-time numbered guide **[apple/REAL-IPHONE.md](../../apple/REAL-IPHONE.md)** and linked it from the README. It covers updates, cable/trust, Developer Mode, the owner's Xcode account/Personal Team, permanent bundle ID, 7-day/app limits, first launch/profile trust, the one command, evidence handoff and five failure cases. Apple documentation is linked next to each relevant instruction. Xcode 27.0 / 27A266a and CLI options were checked locally; exact GUI/phone wording and real signing are explicitly unverified. Native UI inspection returned `Computer Use server error -10005: timeoutReached`; no account/settings were changed.

Code commits: `559c7b9` (measurement and shared fixture/Node runner), `e0998a6` (physical runner/export/host checks), `5bc72ce` (dedicated scheme). Each includes the requested Claude Opus 5.5 co-author trailer. Documentation/baseline report are committed as the final step.

## Round-1 Node timing baseline (retained historical comparison)

Measured 16 October 2026 on this Mac (Apple M4, 16 GB, Node **22.23.2**, Darwin arm64), engine at phase-2 `9a0b9f0`. Other work was running, so this is a comparison snapshot, not an isolated CPU benchmark. All ten seeds ran **serially**, each in a fresh Node process with a fresh warmed solver. Peak RSS includes the whole Node process and solver; it is **not directly comparable to the iPhone host-only peak**. Startup/warmup is excluded from generate time; lifetime RSS includes it.

Command:

```sh
npx tsx packages/engine/bench/real-iphone.ts --output apple/.build-out/real-iphone-kit-r1/node-baseline.json
```

Stage ms come from today's `StageReport.seconds`: elapsed wall clock around `highs.solve`, excluding LP serialization/model preparation, validation and bridge transport. Generate ms cover the complete generate call. The same definitions are used in Apple attachments. **All 30 stages optimal**, Strict **0**, Soft **6000**, **155 Calls** for every seed, default limits/gap unchanged.

| Seed | Cover ms | Strict ms | Soft ms | Generate ms | Node peak RSS MiB | Canonical hash |
|---|---:|---:|---:|---:|---:|---|
| 1 | 116.3 | 469.1 | 4265.9 | 4988.9 | 560.5 | `dd52b17a27e2` |
| 2 | 105.7 | 454.5 | 7259.2 | 7939.1 | 643.7 | `69f197b46210` |
| 3 | 120.0 | 495.3 | 4412.8 | 5142.9 | 614.3 | `048a1ff86e48` |
| 4 | 117.9 | 470.1 | 8251.9 | 8972.4 | 781.3 | `c938af2f5643` |
| 5 | 124.0 | 480.2 | 5756.5 | 6484.4 | 629.6 | `a0c9b3d7495d` |
| 6 | 130.1 | 497.0 | 7903.8 | 8651.1 | 806.5 | `bd7982dc6d34` |
| 7 | 141.2 | 459.7 | 7399.7 | 8122.2 | 626.8 | `b03cae5a940a` |
| 8 | 120.6 | 477.1 | 4856.9 | 5577.2 | 722.3 | `d5c9b354d6cb` |
| 9 | 122.2 | 467.4 | 8594.8 | 9311.2 | 739.3 | `a21e1db7d84b` |
| 10 | 103.1 | 444.6 | 5215.9 | 5881.2 | 694.1 | `862ff58f3f15` |

Generate mean **7107.1 ms**, median **7211.8 ms**. Seed **9** is still worst: total **9311.2 ms**, soft **8594.8 ms**. Highest Node RSS: seed **6**, **806.5 MiB**. Every canonical hash matches report 204. Its [worst-seed table](204.md) now has a dated current-engine Node column; old simulator/Node evidence stays labelled historical.

Fresh fixture SHA-256: `d1adbdc27a9f7197ec2ba3b2414d90c2fbb76e36bd21c950249e860e7cada3c8`.
Built core SHA-256: `573d75e923ba425d45eefb2f0e625facded183fbc28b9ccd07ac19228112be56`.
Patched WASM SHA-256: `2cb79c5352537808c65dd5c99239bdb92d7edce237ea29e4eca34c35d3dfdd3c`.

The fixture exercises the current engine's legacy/default workload. It does **not** opt into multi-person staffing, shift-duty overrides, cycles, call types, alternative fairness measures or optional rule packs. Those features' existence does not make this old fixture a stress test of their combinations. Keeping this workload unchanged preserves the 204 comparison; a second extended workload would need planner specification. Seeds 1–10 and all three stages still make sense: current hashes and the worst seed match 204 exactly.

## Gates and evidence

All logs/result bundles below are in `apple/.build-out/real-iphone-kit-r1/` (ignored).

| Gate | Result / evidence |
|---|---|
| `scripts/bootstrap-worktree.sh` | PASS: npm ci --ignore-scripts, deterministic core, schema 9 pins |
| Serial Node baseline above | PASS: all 10 seeds / 30 stages optimal; `node-baseline.json`, `node-baseline.log` |
| Fixture freshness | PASS: `real-iphone.ts --check-fixture`; current tracked bytes |
| `apple/scripts/test.sh --preflight` | PASS: assets, deterministic core, all six goldens, schema, 34 canonical classes, scan-host; `preflight.log`. No simulator. Existing PDF.js host warnings remain in the log |
| Generic simulator `build-for-testing` | PASS for arm64 + x86_64, **0 result-bundle warnings**, derived data `apple/.build-out/dd-sol`; `build-simulator-final.xcresult` / `.log` (final source, both architectures) |
| Generic iPhone unsigned `build-for-testing` | PASS with `CODE_SIGNING_ALLOWED=NO`, **0 result-bundle warnings**, derived data `apple/.build-out/dd-sol-device`; `build-device.xcresult` / `.log` |
| Dedicated measurement scheme, unsigned generic iPhone | PASS, only 2 dependency targets (app + unit tests), **0 result-bundle warnings**; `build-measurement-scheme.xcresult` / `.log` |
| Host Python regression checks | PASS: `python3 apple/scripts/test-real-iphone.py`, 9 cases: simulator rejection including explicit IDs, new/legacy device schemas, multiple phones, unknown hardware, both xctestrun formats/env preservation/UI exclusion, attachment extraction after failures, seed/stage/time/memory completeness |
| Actual generated iPhone xctestrun copy | PASS: helper sets opt-in/revision, restricts the method and removes UI runner; original build product not changed |
| Physical runner with no physical phone | Correctly refused before build/signing/simulator interaction; `no-phone.log`. This Mac's connected device was simulated. Effective app team is currently unset |
| Shell syntax / whitespace | PASS: `sh -n` on test.sh, real-iphone.sh and queue.sh; `git diff --check` |
| Engine/core typechecks | PASS: `npm run typecheck -w @rota/engine` and `npx tsc -p apple/core`; `engine-typecheck.log`, `core-typecheck.log` |
| Simulator smoke / real signing / real iPhone | NOT RUN. No simulator control/run, Playwright, real signing or owner account interaction |

Initial generic compilation found that the SDK's C `TASK_VM_INFO_REV3_COUNT` expression macro is not imported into Swift. Replaced it with an offset/returned-byte-count check for the actual peak field, retaining the fallback. The corrected builds above pass. Xcode logs include the existing AppIntents “metadata extraction skipped” tool messages; `xcresulttool get build-results` reports warningCount **0**.

## Ready queue (not run)

**`apple/.build-out/real-iphone-kit-r1/queue.sh`**, modelled on plan-206b's `206b-r8/queue.sh`. The absolute worktree and clean expected HEAD are pinned. It takes `lockf -k "/Users/faisal/Rota app/.claude/worktrees/.simulator.lock"` for the complete `test.sh` call, then runs only `EvenrotaTests/WorstSeedTests/testRealIphoneMeasurement --measure` on **iPhone SE (3rd generation)@26.0**. No boot before the lock, background runner or retry. Output: `se-measurement.log` and its actual completion code in `se-measurement.done`. Builder did not start it. Simulator output is labelled simulator and cannot satisfy the physical export gate.

## Open questions for the planner

1. The real owner gate is still pending: actual oldest supported iPhone, Personal Team signing, all-stage optimal results and a phone-specific timing/memory review. No hardware result is inferred from builds or Node.
2. **Round 2 resolves the missing solver-side metric:** WASM linear-memory capacity is now measured inside WebContent. Optional Instruments capture can establish broader app-plus-WebContent physical memory; neither capacity nor host footprint alone is a total. No total-memory budget was supplied; none was invented.
3. The Xcode 27/iOS 26–27 menu paths are sourced to current Apple documentation, but on-screen labels and Personal Team/profile-trust behavior still need the first physical session. If it fails, preserve logs rather than changing identifiers, raising timeouts or retrying around §47.
4. If the gate is intended to include the new 215–222 feature combinations rather than the original full-size DMC workload, specify that extra workload separately. The current kit proves the original workload against the current engine, not every optional feature combination.

Final design-law review: reread the supplied law point by point. No app interface, styling, typography, interactive control or animation was added or changed; its visual-specific rules are not applicable to these XCTest/CLI/documentation changes. The owner flow uses real commands, accurate success/failure states, plain numbered instructions and explicit verification boundaries. No fake product UI or unsupported visual claims were introduced.
