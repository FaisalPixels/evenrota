import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate, type GenerateResult } from '@rota/engine';
import { prepareGeneration, commitGeneration, inputFingerprint } from '../../apps/web/src/features/rota/generation';
import { monthInput } from '../../apps/web/src/state/selectors';
import type { AppState } from '../../apps/web/src/state/types';

const fixtures = join(dirname(fileURLToPath(import.meta.url)), '..', 'EvenrotaTests', 'Fixtures');
const scripts = JSON.parse(readFileSync(join(fixtures, 'rota-script.json'), 'utf8')) as {
  departmentId: string; month: string; scenarios: { name: string; initialState: string }[];
};
const now = '2026-04-15T10:00:00.000Z';
const normalize = (result: GenerateResult): GenerateResult => ({
  ...result, stages: result.stages.map(stage => ({ ...stage, seconds: 0 })),
});
const cases = [];
for (const [name, mode, seed] of [
  ['legacy-count-one', 'full', 7],
  ['published', 'partial', 8],
] as const) {
  const initialState = scripts.scenarios.find(scenario => scenario.name === name)!.initialState;
  const state = JSON.parse(initialState) as AppState;
  const record = state.departments[0]!;
  const month = '2026-04';
  const current = record.months[month]!;
  const input = monthInput(record, month);
  const from = mode === 'partial' ? '2026-04-08' : undefined;
  const generation = { mode, seed, ...(from ? { from } : {}) };
  const plan = prepareGeneration({ input, draft: current.draft, pinned: current.pinned,
    revisions: current.revisions.length, seed, from });
  const runs: GenerateResult[] = [];
  for (let index = 0; index < 2; index++) {
    const output = await generate(structuredClone(plan.input));
    console.log(`${name}, seed ${seed}, run ${index + 1}: ${output.status}; ${output.stages.map(s => `${s.stage}:${s.status}`).join(', ')}`);
    if (output.status !== 'optimal' || output.stages.length !== 3 || output.stages.some(stage => stage.status !== 'optimal')) {
      throw new Error(`${name}: generation parity is inconclusive; all three stages must be optimal`);
    }
    runs.push(normalize(output));
  }
  if (JSON.stringify(runs[0]) !== JSON.stringify(runs[1])) {
    throw new Error(`${name}: repeated fully optimal runs differ; refusing to replace the golden`);
  }
  const result = runs[0]!;
  const decision = commitGeneration({ record, month, plan, result, now, currentInputFingerprint: inputFingerprint(input) });
  if (decision.outcome !== 'applied') throw new Error(`${name}: unexpected shared commit refusal ${decision.outcome}`);
  for (const pin of current.pinned) {
    const committed = decision.month.draft.find(call =>
      call.date === pin.date && call.slotId === pin.slotId && call.doctorId === pin.doctorId);
    if (!committed || Object.entries(pin).some(([key, value]) =>
      JSON.stringify((committed as unknown as Record<string, unknown>)[key]) !== JSON.stringify(value))) {
      throw new Error(`${name}: a retained Pin lost metadata at generation commit`);
    }
  }
  const expectedState = { ...state, departments: [{ ...record, months: { ...record.months, [month]: decision.month } }] };
  cases.push({ name, initialState, departmentId: scripts.departmentId, month, generation, input: plan.input,
    result, expectedState, now });
}
const text = JSON.stringify({ cases }, null, 2) + '\n';
const file = join(fixtures, 'rota-generation-goldens.json');
if (process.argv.includes('--check')) {
  if (readFileSync(file, 'utf8') !== text) throw new Error('Rota generation goldens are stale');
  console.log('Rota generation goldens are current');
} else {
  writeFileSync(file, text);
  console.log(`Wrote ${file}`);
}
