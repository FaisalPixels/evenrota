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
