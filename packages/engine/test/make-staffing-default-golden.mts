/** BASE-only capture; --check never rewrites expected bytes. Invented/anonymised inputs only. */
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { MonthContext } from '../src/context';
import { pairCosts } from '../src/evaluate';
import { ruleStrength } from '../src/rules';
import { generate } from '../src/generate';
import { validateRota } from '../src/validate';
import { createHighsSolver, type Solver } from '../src/solver';
import { writeLP } from '../src/lp';
import type { GenerateInput } from '../src/types';
import { dmcGeneralSurgery, realCalls } from './fixtures/dmc-gs';
import { department, juniors, slot } from './helpers';
import { canonicalResult } from '../../../apple/core/canonical';

const goldenPath = new URL('./fixtures/staffing-default-golden.json', import.meta.url);
const rulesGoldenPath = new URL('./fixtures/rules-default-golden.json', import.meta.url);
const packsGoldenPath = new URL('./fixtures/packs-default-golden.json', import.meta.url);
export async function staffingDefaultSnapshot(includeRulesOff = false, legacy = false) {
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
  // Captured on the 216a BASE before the catalogue/predicates exist. The
  // original staffing cases and fixture are never changed by this extension.
  if (includeRulesOff) {
    const inertRules = {
      maxConsecutiveNights: { strength: 'off', weight: 300, max: 1, restHoursAfter: 200 },
      maxConsecutiveLongShifts: { strength: 'off', weight: 300, max: 1, longShiftHours: 1 },
      maxConsecutiveDays: { strength: 'off', weight: 300, max: 1 },
      noQuickReturn: { strength: 'off', weight: 300, hours: 200 },
      postCallOff: { strength: 'off', weight: 300 },
      rollingHours: { strength: 'off', weight: 300, max: 1, windowHours: 168 },
      dayOffPer7: { strength: 'off', weight: 300, mode: 'each-7' },
      maxShiftLength: { strength: 'off', weight: 300 },
    };
    for (const [name, hours] of [['day', { start: '07:00', hours: 8 }], ['night', { start: '20:00', hours: 12 }]] as const) {
      const dept = department({ doctors: juniors(1), slots: [slot('jr', ['junior'], { hours: { weekday: hours } })] });
      dept.rules = { ...dept.rules, ...inertRules, callGap: { ...dept.rules.callGap, minDays: 1 }, minRest: { ...dept.rules.minRest, hours: 8 } } as typeof dept.rules;
      variants.push([`rules-off-${name}`, { ...small, department: dept, regenerateFrom: '2026-04-24', pinned: [pin] }]);
    }
  }
  const oldDepartment = (dept: GenerateInput['department']) => {
    if (!legacy) return dept;
    const rules = { ...dept.rules };
    for (const key of ['maxConsecutiveNights', 'maxConsecutiveLongShifts', 'maxConsecutiveDays', 'noQuickReturn', 'postCallOff', 'rollingHours', 'dayOffPer7', 'maxShiftLength'] as const) delete (rules as Partial<typeof rules>)[key];
    return { ...dept, rules };
  };
  for (const variant of variants) variant[1] = { ...variant[1], department: oldDepartment(variant[1].department) };
  small.department = oldDepartment(small.department);
  const snapshots: Record<string, unknown> = {};
  for (const [name, input] of variants) {
    // Predicate-level off inertness is part of the replay gate, even when
    // downstream strength checks also protect the serialized result.
    const ctx = new MonthContext(input);
    const doctorId = ctx.doctors[0]?.id;
    if (doctorId) for (const a of ctx.slots) for (const b of ctx.slots) {
      for (const cost of pairCosts(ctx, { doctorId, slotId: a.id, date: ctx.dates[0]! }, { doctorId, slotId: b.id, date: ctx.dates[1]! })) {
        if (ruleStrength(ctx.dept.rules, cost.ruleId) === 'off') throw new Error(`${name}: Off pair predicate emitted ${cost.ruleId}`);
      }
    }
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
  snapshots['published-may'] = JSON.stringify(validateRota({ department: oldDepartment(dmcGeneralSurgery()), month: '2026-05', calls: realCalls['2026-05']!, history: realCalls['2026-04'] }));
  return snapshots;
}
export async function checkRulesDefaultGolden() {
  const actual = JSON.stringify(await staffingDefaultSnapshot(true), null, 1) + '\n';
  if (actual !== readFileSync(rulesGoldenPath, 'utf8')) throw new Error('STOP: frozen rules-off complete-result/validation/LP bytes differ');
}
export async function checkStaffingDefaultGolden(legacy = false) {
  const actual = JSON.stringify(await staffingDefaultSnapshot(false, legacy), null, 1) + '\n';
  const expected = readFileSync(goldenPath, 'utf8');
  if (actual !== expected) throw new Error('STOP: frozen count-1 complete-result/validation/LP bytes differ');
}

/** Step-1 capture adapter: exact confirmed England parameters, before packs.ts exists.
 * Step 3 replaces this adapter with the public applyRulePackSettings API.
 */
function applyRulePackSettings(current: GenerateInput['department']['rules']) {
  const params = {
    rollingHours: { strength: 'strict', max: 72, windowHours: 168 },
    maxContinuousHours: { hours: 13, source: 'England TCS v14 [R02]' },
    maxShiftLength: { strength: 'strict' },
    minRest: { strength: 'strict', hours: 11 },
    maxConsecutiveNights: { strength: 'strict', max: 4, restHoursAfter: 46 },
    maxConsecutiveLongShifts: { strength: 'strict', max: 4, longShiftHours: 10, restHoursAfter: 48 },
    maxConsecutiveDays: { strength: 'strict', max: 7, restHoursAfter: 48 },
  };
  const result = { ...current };
  for (const [key, values] of Object.entries(params)) {
    const id = key as keyof typeof current;
    Object.assign(result, { [id]: { ...current[id], ...values } });
  }
  return result;
}

export async function packsDefaultSnapshot() {
  const dept = department({ doctors: juniors(2, { activeFrom: '2026-04-30', activeTo: '2026-04-30' }), slots: [slot('day', ['junior'], { hours: { weekday: { start: '07:00', hours: 11 } } })] });
  dept.rules = applyRulePackSettings(dept.rules);
  const input: GenerateInput = { department: dept, month: '2026-04', regenerateFrom: '2026-04-30' };
  const real = createHighsSolver();
  const lp: string[] = [];
  const solver: Solver = { async solve(model, objective, rows, options) {
    lp.push(createHash('sha256').update(writeLP(model, objective, rows)).digest('hex'));
    return { ...await real.solve(model, objective, rows, options), seconds: 0 };
  } };
  const result = await generate(input, solver);
  if (result.status !== 'optimal' || result.stages.some(s => s.status !== 'optimal')) throw new Error('packs-eng: non-optimal baseline is a STOP');
  return { 'packs-eng': { result: JSON.stringify(result), validation: JSON.stringify(validateRota({ ...input, calls: result.calls })), lp } };
}
export async function checkPacksDefaultGolden() {
  const actual = JSON.stringify(await packsDefaultSnapshot(), null, 1) + '\n';
  if (actual !== readFileSync(packsGoldenPath, 'utf8')) throw new Error('STOP: frozen packs complete-result/validation/LP bytes differ');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const packs = process.argv.includes('--packs');
  const rules = process.argv.includes('--rules');
  if (process.argv.includes('--check')) {
    if (packs) await checkPacksDefaultGolden();
    else if (rules) await checkRulesDefaultGolden();
    else await checkStaffingDefaultGolden(process.argv.includes('--legacy'));
  } else if (packs) {
    if (await import('node:fs').then(fs => fs.existsSync(packsGoldenPath))) throw new Error('STOP: packs golden already captured');
    writeFileSync(packsGoldenPath, JSON.stringify(await packsDefaultSnapshot(), null, 1) + '\n');
  } else writeFileSync(rules ? rulesGoldenPath : goldenPath, JSON.stringify(await staffingDefaultSnapshot(rules), null, 1) + '\n');
  console.log('staffing-default golden: complete results, deterministic validation and all stage LP SHA-256 bytes agree');
}
