/**
 * Plan 204a: compare two HiGHS WebAssembly builds on the DMC fixture (July).
 *
 *   npx tsx packages/highs-wasm/scripts/measure.mts lp <wasm> [<lpDir>]
 *   npx tsx packages/highs-wasm/scripts/measure.mts generate <wasm> <seed|none> [<fixture.json>]
 *   npx tsx packages/highs-wasm/scripts/measure.mts compare <wasmA> <wasmB> <seed|none>...
 *
 * - `lp` solves every LP text that `spikes/apple/shared/reference.mts` wrote
 *   (default `spikes/apple/.build-out/lp`), with the options pinned in
 *   `lp-checksums.txt`, and prints status, objective and a SHA-256 of the
 *   primal vector per stage.
 * - `generate` runs one `generate` through the engine's own HiGHS adapter with
 *   the given wasm binary and prints one JSON line: per stage status, seconds
 *   and wasm heap (the `WebAssembly.Memory` buffer size after the stage),
 *   wall time, Strict and Soft cost, the number of Calls and a SHA-256 of the
 *   sorted Calls. Counts and hashes only, never the Calls themselves.
 * - `compare` runs `generate` for each seed in a fresh process per build and
 *   prints a Markdown table.
 *
 * The JS glue is byte-identical between the builds, so only the wasm differs.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..', '..');
const defaultFixture = join(root, 'spikes/apple/shared/fixture-july.json');

/** Every wasm instance created in this process; HiGHS has exactly one. */
const memories: WebAssembly.Memory[] = [];
const origInstantiate = WebAssembly.instantiate.bind(WebAssembly);
(WebAssembly as { instantiate: unknown }).instantiate = async (...args: Parameters<typeof WebAssembly.instantiate>) => {
  const res = (await origInstantiate(...args)) as unknown as WebAssembly.WebAssemblyInstantiatedSource | WebAssembly.Instance;
  const instance = 'instance' in res ? res.instance : res;
  for (const v of Object.values(instance.exports)) if (v instanceof WebAssembly.Memory) memories.push(v);
  return res;
};
const heapMB = () => Math.max(0, ...memories.map((m) => m.buffer.byteLength)) / 2 ** 20;

function wasmBinary(path: string): ArrayBuffer {
  const b = readFileSync(resolve(path));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

async function lpMode(wasm: string, lpDir: string) {
  const { default: loader } = await import('highs');
  const highs = await loader({ wasmBinary: wasmBinary(wasm) } as Parameters<typeof loader>[0]);
  const options = new Map<string, Record<string, unknown>>();
  for (const line of readFileSync(join(root, 'spikes/apple/shared/lp-checksums.txt'), 'utf8').trim().split('\n')) {
    const [, file, json] = line.split('  ');
    options.set(file!, JSON.parse(json!));
  }
  for (const file of readdirSync(lpDir).filter((f) => f.endsWith('.lp')).sort()) {
    const opts = options.get(file);
    if (!opts) throw new Error(`no pinned options for ${file}`);
    const t0 = performance.now();
    const r = highs.solve(readFileSync(join(lpDir, file), 'utf8'), opts as Parameters<typeof highs.solve>[1]);
    const seconds = (performance.now() - t0) / 1000;
    const primal = Object.entries(r.Columns).map(([n, c]) => [n, (c as { Primal: number }).Primal]);
    console.log(JSON.stringify({ file, status: r.Status, objective: r.ObjectiveValue, primalSha: sha(JSON.stringify(primal)), columns: primal.length, seconds: +seconds.toFixed(2), heapMB: heapMB() }));
  }
}

async function generateMode(wasm: string, seed: string, fixture: string) {
  const { createHighsSolver, generate } = await import('@rota/engine');
  type In = Parameters<typeof generate>[0];
  const input = JSON.parse(readFileSync(fixture, 'utf8')) as In;
  if (seed !== 'none') input.options = { ...input.options, seed: Number(seed) };
  const inner = createHighsSolver({ wasmBinary: wasmBinary(wasm) });
  const stageHeap: number[] = [];
  const solver: typeof inner = {
    async solve(...a) {
      const out = await inner.solve(...a);
      stageHeap.push(heapMB());
      return out;
    },
  };
  const t0 = performance.now();
  const result = await generate(input, solver);
  const wall = (performance.now() - t0) / 1000;
  const calls = result.calls
    .map((c) => `${c.date}|${c.slotId}|${c.doctorId}`)
    .sort()
    .join('\n');
  console.log(
    JSON.stringify({
      seed,
      status: result.status,
      stages: result.stages.map((s, i) => ({ stage: s.stage, status: s.status, seconds: +s.seconds.toFixed(2), heapMB: stageHeap[i] })),
      peakHeapMB: heapMB(),
      wallSeconds: +wall.toFixed(2),
      strictCost: result.strictCost,
      softCost: result.softCost,
      calls: result.calls.length,
      empty: result.empty.length,
      callsSha: sha(calls).slice(0, 12),
    }),
  );
}

function compareMode(a: string, b: string, seeds: string[]) {
  const run = (wasm: string, seed: string) => {
    const r = spawnSync(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), 'generate', wasm, seed], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(r.stderr);
    return JSON.parse(r.stdout.trim().split('\n').pop()!);
  };
  console.log('| seed | build | stages | Strict | Soft | Calls | empty | peak heap MB | wall s | Calls hash |');
  console.log('|---|---|---|---|---|---|---|---|---|---|');
  for (const seed of seeds) {
    for (const [label, wasm] of [['A', a], ['B', b]] as const) {
      const x = run(wasm, seed);
      const stages = x.stages.map((s: { stage: string; status: string; seconds: number }) => `${s.stage} ${s.status} ${s.seconds}s`).join(', ');
      console.log(`| ${seed} | ${label} | ${stages} | ${x.strictCost} | ${x.softCost} | ${x.calls} | ${x.empty} | ${x.peakHeapMB} | ${x.wallSeconds} | ${x.callsSha} |`);
    }
  }
}

const [mode, ...rest] = process.argv.slice(2);
if (mode === 'lp') await lpMode(rest[0]!, rest[1] ?? join(root, 'spikes/apple/.build-out/lp'));
else if (mode === 'generate') await generateMode(rest[0]!, rest[1] ?? 'none', rest[2] ?? defaultFixture);
else if (mode === 'compare') compareMode(rest[0]!, rest[1]!, rest.slice(2));
else {
  console.error('usage: measure.mts lp <wasm> [lpDir] | generate <wasm> <seed|none> [fixture] | compare <wasmA> <wasmB> <seed|none>...');
  process.exit(2);
}
