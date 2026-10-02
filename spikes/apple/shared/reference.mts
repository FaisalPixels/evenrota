/**
 * Plan 203 step 1.2: the Node reference every option is compared against.
 *
 *   npx tsx spikes/apple/shared/reference.mts
 *
 * Runs `generate` on fixture-july.json for no seed and for seed 1 (and, for
 * gate b, no seed on fixture-july-arabic.json). Writes:
 *   - reference-<seed>.json (committed): canonicalResult() of the run;
 *   - .build-out/lp/lp-<seed>-<stage>.lp: the LP text each stage handed to
 *     HiGHS, recorded through the public Solver seam (not committed: large and
 *     reproducible; lp-checksums.txt, committed, pins it);
 *   - .build-out/lp/wasm-<seed>-<stage>.json: the wasm solve of that exact text
 *     with the same options (status, objective, primal by column), which
 *     option C compares against.
 * Every stage must be `optimal`, and a second run must be byte-identical;
 * otherwise this exits non-zero (a plan STOP).
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import highsLoader from 'highs';
import { createHighsSolver, generate, writeLP, type GenerateInput, type Solver } from '@rota/engine';
import { canonicalResult } from './canonical.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', '.build-out', 'lp');
mkdirSync(out, { recursive: true });

interface Recorded {
  stage: string;
  lp: string;
  options: Record<string, unknown>;
}

/** The engine's own HiGHS adapter, wrapped to record the LP text and options of each stage. */
function recordingSolver(log: Recorded[]): Solver {
  const inner = createHighsSolver();
  const stages = ['cover', 'strict', 'soft'];
  return {
    async solve(model, objective, extraRows, options) {
      const opts: Record<string, unknown> = { output_flag: false, time_limit: options.timeLimitSeconds };
      if (options.relGap !== undefined) opts.mip_rel_gap = options.relGap;
      log.push({ stage: stages[log.length] ?? `extra${log.length}`, lp: writeLP(model, objective, extraRows), options: opts });
      return inner.solve(model, objective, extraRows, options);
    },
  };
}

const variants: { name: string; file: string; seed?: number }[] = [
  { name: 'none', file: 'fixture-july.json' },
  { name: '1', file: 'fixture-july.json', seed: 1 },
  { name: 'arabic-none', file: 'fixture-july-arabic.json' },
];

const highs = await highsLoader();
const checksums: string[] = [];
let failed = false;

for (const v of variants) {
  const input = JSON.parse(readFileSync(join(here, v.file), 'utf8')) as GenerateInput;
  if (v.seed !== undefined) input.options = { seed: v.seed };
  const texts: string[] = [];
  const logs: Recorded[][] = [];
  for (let run = 0; run < 2; run++) {
    const log: Recorded[] = [];
    const t0 = performance.now();
    const result = await generate(structuredClone(input), recordingSolver(log));
    const ms = performance.now() - t0;
    texts.push(canonicalResult(result));
    logs.push(log);
    console.log(`${v.name} run ${run + 1}: ${result.status} in ${(ms / 1000).toFixed(2)} s; ${result.stages.map((s) => `${s.stage} ${s.status} ${s.seconds.toFixed(2)}s`).join(', ')}; strict ${result.strictCost}, soft ${result.softCost}, calls ${result.calls.length}`);
    if (result.stages.some((s) => s.status !== 'optimal')) {
      console.error(`STOP: ${v.name} has a stage that is not optimal`);
      failed = true;
    }
  }
  const same = texts[0] === texts[1] && logs[0]!.every((r, i) => r.lp === logs[1]![i]!.lp);
  console.log(`${v.name}: two runs byte-identical (result and LP text): ${same}`);
  if (!same) failed = true;
  writeFileSync(join(here, `reference-${v.name}.json`), texts[0]!);
  if (v.name.startsWith('arabic')) continue;
  for (const r of logs[0]!) {
    const base = `${v.name}-${r.stage}`;
    writeFileSync(join(out, `lp-${base}.lp`), r.lp);
    checksums.push(`${createHash('sha256').update(r.lp).digest('hex')}  lp-${base}.lp  ${JSON.stringify(r.options)}`);
    const t0 = performance.now();
    const raw = highs.solve(r.lp, r.options as Parameters<typeof highs.solve>[1]);
    const seconds = (performance.now() - t0) / 1000;
    const primal: Record<string, number> = {};
    for (const [name, col] of Object.entries(raw.Columns)) primal[name] = (col as { Primal: number }).Primal;
    writeFileSync(
      join(out, `wasm-${base}.json`),
      JSON.stringify({ status: raw.Status, objective: raw.ObjectiveValue, seconds, options: r.options, primal }),
    );
    console.log(`  wasm re-solve ${base}: ${raw.Status} obj ${raw.ObjectiveValue} in ${seconds.toFixed(2)} s, ${Object.keys(primal).length} columns, LP ${(r.lp.length / 1024).toFixed(0)} KiB`);
  }
}
writeFileSync(join(here, 'lp-checksums.txt'), checksums.join('\n') + '\n');
if (failed) process.exit(1);
