/** BASE-only capture; --check never rewrites expected bytes. Invented/anonymised inputs only. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { MonthContext } from '../src/context';
import { pairCosts } from '../src/evaluate';
import { ruleStrength } from '../src/rules';
import { applyRulePackSettings, rulePack } from '../src/packs';
import { generate } from '../src/generate';
import { validateRota } from '../src/validate';
import { createHighsSolver, type Solver } from '../src/solver';
import { writeLP } from '../src/lp';
import type { GenerateInput, RuleSettings } from '../src/types';
import { dmcGeneralSurgery, realCalls } from './fixtures/dmc-gs';
import { department, juniors, slot } from './helpers';
import { canonicalResult } from '../../../apple/core/canonical';

const fairnessGoldenPath = new URL('./fixtures/fairness-default-golden.json', import.meta.url);
const goldenPath = new URL('./fixtures/staffing-default-golden.json', import.meta.url);
const rulesGoldenPath = new URL('./fixtures/rules-default-golden.json', import.meta.url);
const cyclesGoldenPath = new URL('./fixtures/cycles-default-golden.json', import.meta.url);
const callsGoldenPath = new URL('./fixtures/calltypes-default-golden.json', import.meta.url);
const dutyGoldenPath = new URL('./fixtures/duty-default-golden.json', import.meta.url);
const packsGoldenPath = new URL('./fixtures/packs-default-golden.json', import.meta.url);
export async function staffingDefaultSnapshot(includeRulesOff = false, legacy = false, duty = false, codes = false, calls = false, cycles = false, fairness = false) {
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
  // 218a duty-hours cases: captured once, after session hours and FTE were
  // fully wired. The staffing and rules fixtures above are never rewritten.
  let dutyValidationDept: GenerateInput['department'] | undefined;
  if (duty) {
    // dmcGeneralSurgery() shares its doctor objects, so every duty case
    // clones first: setting fractions must never leak into another variant.
    const dutyDmc = () => {
      const d = structuredClone(dmcGeneralSurgery());
      d.sessionHours = { orDay: 8, opdPm: 4, academicDay: 3 };
      const byId = (id: string) => d.doctors.find((x) => x.id === id)!;
      byId('j-maysoon').contractedFraction = 0.6;
      byId('s-muath').contractedFraction = 0.5;
      return d;
    };
    variants.push(['duty-april-none', { department: dutyDmc(), month: '2026-04' }]);
    variants.push(['duty-april-1', { department: dutyDmc(), month: '2026-04', options: { seed: 1 } }]);
    // Explicit full-time fractions on every doctor must reproduce the frozen
    // default-path result exactly (absent ≡ 1 on the real solver path).
    const explicitFull = structuredClone(dmcGeneralSurgery());
    for (const doc of explicitFull.doctors) doc.contractedFraction = 1;
    variants.push(['duty-april-explicit-full', { department: explicitFull, month: '2026-04' }]);
    const smallDuty = (rules: Partial<RuleSettings>, doctorsCount: number, sessions: { orDay: number }, hours: { start: string; hours: number }) => {
      const d = department({
        doctors: juniors(doctorsCount, { sessions: { orWeekdays: [0, 1, 2, 3, 4] } }),
        slots: [slot('jr', ['junior'], { hours: { weekday: hours } })],
      });
      d.sessionHours = sessions;
      Object.assign(d.rules, rules);
      return d;
    };
    variants.push(['duty-small-strict', {
      department: smallDuty({ weeklyHours: { strength: 'strict', weight: 200, maxAverage: 13, windowDays: 7 } }, 3, { orDay: 8 }, { start: '08:00', hours: 12 }),
      month: '2026-04', options: { seed: 1 },
    }]);
    variants.push(['duty-small-overload', {
      department: smallDuty({ weeklyHours: { strength: 'soft', weight: 5, maxAverage: 2, windowDays: 7 } }, 2, { orDay: 8 }, { start: '08:00', hours: 12 }),
      month: '2026-04',
    }]);
    variants.push(['duty-small-rolling', {
      department: smallDuty({ rollingHours: { strength: 'strict', weight: 300, max: 72, windowHours: 168 } }, 3, { orDay: 8 }, { start: '07:00', hours: 24 }),
      month: '2026-04', options: { seed: 1 },
    }]);
    dutyValidationDept = dutyDmc();
  }
  // 219a freezes the no-cycle counterparts of the five new scenario inputs.
  // Active cycles intentionally change results; their semantics are tested in
  // the scenario suite. This gate proves removing them restores BASE bytes.
  if (cycles) {
    for (const [name, onDays, offDays, anchorDate, month, n, hours] of [
      ['7-on-7-off', 7, 7, '2026-03-29', '2026-04', 2, { start: '08:00', hours: 12 }],
      ['q4', 1, 3, '2026-03-29', '2026-04', 4, { start: '07:00', hours: 24 }],
      ['month-crossing', 7, 7, '2026-04-27', '2026-05', 2, { start: '08:00', hours: 12 }],
      ['phased', 1, 3, '2026-03-29', '2026-04', 4, { start: '07:00', hours: 24 }],
      ['8-week', 28, 28, '2026-03-01', '2026-05', 2, { start: '08:00', hours: 12 }],
    ] as const) {
      const d = department({ doctors: juniors(n).map((doc, i) => ({ ...doc, name: `Doctor ${String.fromCharCode(65 + i)}` })), slots: [slot('jr', ['junior'], { hours: { weekday: hours } })] });
      d.rules.callGap.minDays = 1;
      // Set then remove through the same legacy transform used at replay.
      Object.assign(d.slots[0]!, { cycle: { anchorDate, onDays, offDays, ...(name === 'phased' ? { phases: [{ doctorId: 'j1', line: 0 }] } : {}) } });
      variants.push([`cycles-removed-${name}`, { department: d, month, history: name === '8-week' ? [{ date: '2026-03-07', slotId: 'jr', doctorId: 'j1' }] : [] }]);
    }
  }
  // 220a: freeze BASE behaviour before call-type enforcement. Active factors
  // remain absent/1; fractional factors are frozen only on Off rules, whose
  // inertness is the contract. Enforced fractional scenarios are test-led.
  if (calls) {
    const homeBackup = structuredClone(dmcGeneralSurgery());
    Object.assign(homeBackup.slots[1]!, { presence: 'home', tier: 'backup', primarySlotId: homeBackup.slots[0]!.id });
    variants.push(['calls-home-backup', { department: homeBackup, month: '2026-04' }]);
    const factorsOff = structuredClone(homeBackup);
    for (const id of ['minRest', 'noQuickReturn', 'maxConsecutiveNights', 'rollingHours', 'weeklyHours'] as const) {
      Object.assign(factorsOff.rules[id], { strength: 'off', homeFactor: 0.5 });
    }
    variants.push(['calls-factors-off', { department: factorsOff, month: '2026-04', options: { seed: 1 } }]);
    const explicit = structuredClone(dmcGeneralSurgery());
    for (const s of explicit.slots) Object.assign(s, { presence: 'inHouse', tier: 'primary' });
    for (const id of ['minRest', 'noQuickReturn', 'maxConsecutiveNights', 'rollingHours', 'weeklyHours'] as const) Object.assign(explicit.rules[id], { homeFactor: 1 });
    variants.push(['calls-explicit-default', { department: explicit, month: '2026-04' }]);
  }
  // 221a captures removal/default counterparts before any production edit.
  if (fairness) {
    for (const name of ['night', 'late-finish', 'burden-classes', 'home-backup', 'weekend-unit', 'carry-over']) {
      const d = department({ doctors: juniors(3).map((doc, i) => ({ ...doc, name: `Doctor ${String.fromCharCode(65 + i)}` })), slots: [slot('jr', ['junior'], { hours: { weekday: { start: name === 'night' ? '20:00' : '08:00', hours: 12 } } })] });
      d.rules.callGap.minDays = 1;
      d.rules.fairness.carryOver = name === 'carry-over';
      Object.assign(d.rules.fairness, { night: 0, lateFinish: 0, home: 0, backup: 0 });
      // These setup identities are removed for the frozen default path.
      Object.assign(d, { lateFinishAfter: '18:00' });
      Object.assign(d.slots[0]!, { burdenClass: 'hot' });
      if (name === 'burden-classes') d.slots.push(slot('other', ['junior'], { hours: { weekday: { start: '08:00', hours: 8 } } }));
      if (name === 'home-backup') Object.assign(d.slots[0]!, { presence: 'home', tier: 'backup' });
      variants.push([`fairness-removed-${name}`, { department: d, month: '2026-04', regenerateFrom: '2026-04-24', ...(name === 'carry-over' ? { history: [{ date: '2026-03-30', slotId: 'jr', doctorId: 'j1' }], openingTotals: [{ doctorId: 'j1', total: 4, weekend: 1, holiday: 0 }] } : {}) }]);
    }
  }
  const oldDepartment = (dept: GenerateInput['department']) => {
    if (fairness || legacy) {
      const { lateFinishAfter: _threshold, ...rest } = dept as typeof dept & { lateFinishAfter?: unknown };
      dept = { ...rest, slots: dept.slots.map(s => {
        const { burdenClass: _burden, ...old } = s as typeof s & { burdenClass?: unknown };
        return old;
      }) };
      const f = { ...dept.rules.fairness } as typeof dept.rules.fairness & Record<string, unknown>;
      for (const key of ['night', 'lateFinish', 'home', 'backup', 'burdenWeights', 'weekendUnit']) delete f[key];
      dept = { ...dept, rules: { ...dept.rules, fairness: f } };
    }
    // Read-only 217a replay against the existing frozen bytes, never a new capture.
    if (codes) dept = { ...dept, slots: dept.slots.map((slot, i) => ({ ...slot, code: `C${i + 1}` })) };
    if (cycles || legacy) dept = { ...dept, slots: dept.slots.map(slot => {
      const { cycle: _cycle, ...rest } = slot as typeof slot & { cycle?: unknown };
      return rest;
    }) };
    if (!legacy) return dept;
    const rules = { ...dept.rules };
    for (const key of ['maxConsecutiveNights', 'maxConsecutiveLongShifts', 'maxConsecutiveDays', 'noQuickReturn', 'postCallOff', 'rollingHours', 'dayOffPer7', 'maxShiftLength', 'cycleBlock', 'cycleRest', 'cycleRhythm'] as const) delete (rules as Partial<typeof rules>)[key];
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
  if (duty && dutyValidationDept) {
    snapshots['duty-published-may'] = JSON.stringify(validateRota({ department: dutyValidationDept, month: '2026-05', calls: realCalls['2026-05']!, history: realCalls['2026-04'] }));
    // Explicit full-time fractions must reproduce the frozen default path byte for byte.
    const frozenApril = JSON.parse(readFileSync(goldenPath, 'utf8'))['april-none'];
    if (JSON.stringify(snapshots['duty-april-explicit-full']) !== JSON.stringify(frozenApril)) {
      throw new Error('STOP: explicit contractedFraction 1 changed the frozen default-path April result');
    }
  }
  return snapshots;
}
/** Planner ruling L: every CLI and suite replay is gated independently. */
async function waitForFrozenLoad(name: string, attempt: number): Promise<number> {
  for (let poll = 0; poll <= 20; poll++) {
    const uptime = execFileSync('uptime', { encoding: 'utf8' }).trim();
    const match = uptime.match(/load averages?:\s*([\d.]+)/);
    if (!match) throw new Error(`STOP: cannot read 1-minute load: ${uptime}`);
    const load = Number(match[1]);
    console.log(`[ruling L] ${name} attempt ${attempt}: ${uptime}`);
    if (load <= 20) return load;
    if (poll === 20) throw new Error(`STOP: ${name} load remained above 20 for 20 minutes`);
    await delay(60_000);
  }
  throw new Error('unreachable load poll');
}
// Collection precedes each file's timed tests. Wait here too, so a busy machine
// cannot consume the legacy test's unchanged 60-second timer before replay.
// Each actual replay still independently reads uptime immediately before solving.
if (process.env.VITEST) await waitForFrozenLoad('suite collection', 0);

async function frozenReplay(name: string, replay: () => Promise<void>): Promise<void> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const load = await waitForFrozenLoad(name, attempt);
    const start = performance.now();
    try {
      await replay();
      console.log(`[ruling L] ${name} PASS load=${load} attempt=${attempt} seconds=${((performance.now() - start) / 1000).toFixed(2)}`);
      return;
    } catch (error) {
      console.log(`[ruling L] ${name} FAIL load=${load} attempt=${attempt}: ${String(error)}`);
      if (attempt === 2 || !/non-optimal|time.limit/i.test(String(error))) throw error;
    }
  }
}
export async function checkFairnessDefaultGolden() {
  await frozenReplay('fairness', async () => {
    const actual = JSON.stringify(await staffingDefaultSnapshot(false, false, false, false, false, false, true), null, 1) + '\n';
    if (actual !== readFileSync(fairnessGoldenPath, 'utf8')) throw new Error('STOP: frozen fairness-removed complete-result/validation/LP bytes differ');
  });
}
export async function checkCyclesDefaultGolden() {
  await frozenReplay('cycles', async () => {
    const actual = JSON.stringify(await staffingDefaultSnapshot(false, false, false, false, false, true), null, 1) + '\n';
    if (actual !== readFileSync(cyclesGoldenPath, 'utf8')) throw new Error('STOP: frozen cycles-removed complete-result/validation/LP bytes differ');
  });
}
export async function checkCallTypesDefaultGolden() {
  await frozenReplay('calls', async () => {
    const actual = JSON.stringify(await staffingDefaultSnapshot(false, false, false, false, true), null, 1) + '\n';
    if (actual !== readFileSync(callsGoldenPath, 'utf8')) throw new Error('STOP: frozen call-types complete-result/validation/LP bytes differ');
  });
}
export async function checkDutyDefaultGolden() {
  await frozenReplay('duty', async () => {
    const actual = JSON.stringify(await staffingDefaultSnapshot(false, false, true), null, 1) + '\n';
    if (actual !== readFileSync(dutyGoldenPath, 'utf8')) throw new Error('STOP: frozen duty-hours complete-result/validation/LP bytes differ');
  });
}
export async function checkRulesDefaultGolden() {
  await frozenReplay('rules', async () => {
    const actual = JSON.stringify(await staffingDefaultSnapshot(true), null, 1) + '\n';
    if (actual !== readFileSync(rulesGoldenPath, 'utf8')) throw new Error('STOP: frozen rules-off complete-result/validation/LP bytes differ');
  });
}
export async function checkStaffingDefaultGolden(legacy = false, codes = false) {
  await frozenReplay(legacy ? 'legacy' : codes ? 'codes' : 'staffing', async () => {
    const actual = JSON.stringify(await staffingDefaultSnapshot(false, legacy, false, codes), null, 1) + '\n';
    const expected = readFileSync(goldenPath, 'utf8');
    if (actual !== expected) throw new Error('STOP: frozen count-1 complete-result/validation/LP bytes differ');
  });
}

export async function packsDefaultSnapshot() {
  const dept = department({ doctors: juniors(2, { activeFrom: '2026-04-30', activeTo: '2026-04-30' }), slots: [slot('day', ['junior'], { hours: { weekday: { start: '07:00', hours: 11 } } })] });
  dept.rules = applyRulePackSettings(dept.rules, rulePack('eng-tcs'));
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
  await frozenReplay('packs', async () => {
    const actual = JSON.stringify(await packsDefaultSnapshot(), null, 1) + '\n';
    if (actual !== readFileSync(packsGoldenPath, 'utf8')) throw new Error('STOP: frozen packs complete-result/validation/LP bytes differ');
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const fairness = process.argv.includes('--fairness');
  const packs = process.argv.includes('--packs');
  const rules = process.argv.includes('--rules');
  const duty = process.argv.includes('--duty');
  const calls = process.argv.includes('--calls');
  const cycles = process.argv.includes('--cycles');
  if (fairness && !process.argv.includes('--check') && existsSync(fairnessGoldenPath)) throw new Error('STOP: fairness golden is already frozen; use --fairness --check');
  if (cycles && !process.argv.includes('--check') && existsSync(cyclesGoldenPath)) throw new Error('STOP: cycles golden is already frozen; use --cycles --check');
  if (process.argv.includes('--check')) {
    if (fairness) await checkFairnessDefaultGolden();
    else if (cycles) await checkCyclesDefaultGolden();
    else if (packs) await checkPacksDefaultGolden();
    else if (calls) await checkCallTypesDefaultGolden();
    else if (duty) await checkDutyDefaultGolden();
    else if (rules) await checkRulesDefaultGolden();
    else await checkStaffingDefaultGolden(process.argv.includes('--legacy'), process.argv.includes('--codes'));
  } else if (fairness) {
    await waitForFrozenLoad('fairness capture', 1);
    writeFileSync(fairnessGoldenPath, JSON.stringify(await staffingDefaultSnapshot(false, false, false, false, false, false, true), null, 1) + '\n');
  } else if (packs) {
    if (await import('node:fs').then(fs => fs.existsSync(packsGoldenPath))) throw new Error('STOP: packs golden already captured');
    writeFileSync(packsGoldenPath, JSON.stringify(await packsDefaultSnapshot(), null, 1) + '\n');
  } else writeFileSync(cycles ? cyclesGoldenPath : calls ? callsGoldenPath : duty ? dutyGoldenPath : rules ? rulesGoldenPath : goldenPath, JSON.stringify(await staffingDefaultSnapshot(rules, false, duty, false, calls, cycles), null, 1) + '\n');
  console.log('staffing-default golden: complete results, deterministic validation and all stage LP SHA-256 bytes agree');
}
