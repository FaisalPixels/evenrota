/** Plan 210 owner gate companion: fresh, serial Node processes, seeds 1–10.
 * npx tsx packages/engine/bench/real-iphone.ts --output <file.json>
 * --check-fixture only checks the tracked Apple input against today's fixture.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHighsSolver } from '../src/index';
import { warmSolver } from '../../../apps/web/src/engine/warmSolver';
import { generateWithSolverMemory } from '../../../apple/core/solverMemory';
import { canonicalResult } from '../../../apple/core/canonical';
import { iphoneSeeds, iphoneStages, realIphoneInput } from './real-iphone-fixture';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const fixture = readFileSync(resolve(root, 'apple/EvenrotaTests/Fixtures/fixture-july.json'));
const fresh = JSON.stringify(realIphoneInput(), null, 1) + '\n';
if (fixture.toString() !== fresh) throw new Error('fixture-july.json is stale: STOP and ask the planner to refresh the references.');
const fixtureSha256 = createHash('sha256').update(fixture).digest('hex');
if (process.argv.includes('--check-fixture')) {
  console.log(`DMC July fixture current: ${fixtureSha256}`);
  process.exit(0);
}
const seedArg = process.argv.indexOf('--seed');
if (seedArg >= 0) {
  const seed = Number(process.argv[seedArg + 1]);
  if (!iphoneSeeds.includes(seed)) throw new Error('seed must be 1–10');
  const highs = createHighsSolver();
  const solver = warmSolver(() => highs);
  await solver.warm();
  const started = performance.now();
  const result = await generateWithSolverMemory(realIphoneInput(seed), solver, () => highs.wasmMemoryBytes());
  const wallMs = performance.now() - started;
  console.log(JSON.stringify({
    seed, wallMs, status: result.status,
    stages: iphoneStages.map((stage) => {
      const report = result.stages.find((s) => s.stage === stage);
      return { stage, status: report?.status === 'optimal' ? 'optimal' : report?.status === 'time-limit' ? 'time-limit' : 'failed',
        engineStatus: report?.status ?? 'missing', wallMs: report ? report.seconds * 1000 : null };
    }),
    solverMemory: result.solverMemory,
    strictCost: result.strictCost, softCost: result.softCost, calls: result.calls.length,
    callsSha256: createHash('sha256').update(canonicalResult(result)).digest('hex'),
    peakRssBytes: process.resourceUsage().maxRSS * 1024,
    memoryScope: 'Node process lifetime peak RSS (includes solver); one fresh process per seed',
  }));
} else {
  const outputArg = process.argv.indexOf('--output');
  if (outputArg < 0 || !process.argv[outputArg + 1]) throw new Error('use --output <file.json>');
  const output = resolve(process.argv[outputArg + 1]!);
  const rows: Record<string, unknown>[] = [];
  const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();
  const payload = () => ({ schemaVersion: 2, measuredAt: new Date().toISOString(), revision,
    runtime: process.version, platform: process.platform, arch: process.arch,
    fixtureSha256, month: '2026-07', seeds: iphoneSeeds, stageTimeLimitSeconds: 20,
    stageTiming: 'solver wall clock from StageReport.seconds, excludes LP serialization and worker transport', rows });
  mkdirSync(dirname(output), { recursive: true });
  for (const seed of iphoneSeeds) {
    const child = spawnSync(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), '--seed', String(seed)],
      { cwd: root, encoding: 'utf8', timeout: 180_000, maxBuffer: 4 * 1024 * 1024 });
    if (child.status !== 0) throw new Error(`seed ${seed}: ${child.error ?? child.stderr}`);
    const row = JSON.parse(child.stdout.trim()) as Record<string, unknown>;
    rows.push(row);
    writeFileSync(output, JSON.stringify(payload(), null, 2) + '\n');
    console.log(`seed ${seed}: ${row.status}, ${Number(row.wallMs).toFixed(0)} ms, RSS ${(Number(row.peakRssBytes) / 1048576).toFixed(1)} MiB`);
    const failed = (row.stages as { stage: string; status: string }[]).filter((s) => s.status !== 'optimal');
    if (!((row.solverMemory as { maxSeenBytes: number | null }).maxSeenBytes! > 0)) throw new Error(`STOP: seed ${seed}: wasm linear memory unavailable`);
    if (failed.length || row.status !== 'optimal') throw new Error(`STOP: seed ${seed}: ${failed.map((s) => `${s.stage} ${s.status}`).join(', ') || row.status}`);
  }
  console.log(`saved ${output}`);
}
