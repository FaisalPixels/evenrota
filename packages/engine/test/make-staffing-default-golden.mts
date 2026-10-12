/** BASE-only capture; --check never rewrites expected bytes. Invented/anonymised inputs only. */
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { generate } from '../src/generate';
import { validateRota } from '../src/validate';
import { createHighsSolver, type Solver } from '../src/solver';
import { writeLP } from '../src/lp';
import type { GenerateInput } from '../src/types';
import { dmcGeneralSurgery, realCalls } from './fixtures/dmc-gs';
import { department, juniors, slot } from './helpers';
import { canonicalResult } from '../../../apple/core/canonical';

const goldenPath = new URL('./fixtures/staffing-default-golden.json', import.meta.url);
export async function staffingDefaultSnapshot() {
  const july = JSON.parse(readFileSync(new URL('../../../apple/EvenrotaTests/Fixtures/fixture-july.json', import.meta.url), 'utf8')) as GenerateInput;
  const arabic = JSON.parse(readFileSync(new URL('../../../apple/EvenrotaTests/Fixtures/fixture-july-arabic.json', import.meta.url), 'utf8')) as GenerateInput;
  const small: GenerateInput = { department: department({ doctors: juniors(2), slots: [slot('jr', ['junior'])] }), month: '2026-04', regenerateFrom: '2026-04-29' };
  const pin = { date: '2026-04-30', slotId: 'jr', doctorId: 'j1' };
  const variants: [string, GenerateInput][] = [
    ['april-none', { department: dmcGeneralSurgery(), month: '2026-04' }],
    ['april-1', { department: dmcGeneralSurgery(), month: '2026-04', options: { seed: 1 } }],
    ['july-none', july], ['july-1', { ...july, options: { seed: 1 } }], ['july-arabic-none', arabic],
    ['empty', { ...small, department: department({ doctors: [], slots: [slot('jr', ['junior'])] }) }],
    ['pins', { ...small, pinned: [pin], options: { seed: 1 } }],
    ['duplicate-pins', { ...small, pinned: [pin, { ...pin, doctorId: 'j2' }] }],
    ['partial', { ...small, keep: [{ ...pin, date: '2026-04-02' }] }],
  ];
  const snapshots: Record<string, unknown> = {};
  for (const [name, input] of variants) {
    const real = createHighsSolver();
    const lp: string[] = [];
    const solver: Solver = { async solve(model, objective, rows, options) {
      lp.push(createHash('sha256').update(writeLP(model, objective, rows)).digest('hex'));
      return { ...await real.solve(model, objective, rows, options), seconds: 0 };
    } };
    const result = await generate(input, solver);
    if (result.status !== 'optimal' || result.stages.some(s => s.status !== 'optimal')) throw new Error(`${name}: non-optimal baseline is a STOP`);
    snapshots[name] = { result: JSON.stringify(result), lp };
    if (name.startsWith('july-')) {
      const ref = name.replace('july-', 'reference-');
      if (canonicalResult(result) !== readFileSync(new URL(`../../../apple/EvenrotaTests/Fixtures/${ref}.json`, import.meta.url), 'utf8')) throw new Error(`${ref}: canonical bytes differ`);
    }
  }
  for (const stage of ['cover', 'strict'] as const) {
    let n = 0;
    const solver: Solver = { async solve(model) {
      n++;
      return n === 1 && stage === 'strict'
        ? { status: 'optimal', values: Array(model.size).fill(0), seconds: 0, detail: 'Optimal' }
        : { status: 'error', values: null, seconds: 0, detail: 'invented failure' };
    } };
    snapshots[`failed-${stage}`] = JSON.stringify(await generate(small, solver));
  }
  snapshots['published-may'] = JSON.stringify(validateRota({ department: dmcGeneralSurgery(), month: '2026-05', calls: realCalls['2026-05']!, history: realCalls['2026-04'] }));
  return snapshots;
}
export async function checkStaffingDefaultGolden() {
  const actual = JSON.stringify(await staffingDefaultSnapshot(), null, 1) + '\n';
  const expected = readFileSync(goldenPath, 'utf8');
  if (actual !== expected) throw new Error('STOP: frozen count-1 complete-result/validation/LP bytes differ');
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) await checkStaffingDefaultGolden();
  else writeFileSync(goldenPath, JSON.stringify(await staffingDefaultSnapshot(), null, 1) + '\n');
  console.log('staffing-default golden: complete results, deterministic validation and all stage LP SHA-256 bytes agree');
}
