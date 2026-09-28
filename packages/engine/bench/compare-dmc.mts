/**
 * Side-by-side check against DMC General Surgery's real April–June 2026 rotas.
 * For each month, the real rota and the engine's rota are checked by the same
 * validator, with the real previous months as history.
 *
 *   npx tsx bench/compare-dmc.mts
 *
 * OR Days, clinics, Call Hours and Training Levels in the fixture are
 * PLACEHOLDERS, so rule counts show how the engine behaves, not how good the
 * real rota was.
 */
import { generate } from '../src/generate';
import { validateRota } from '../src/validate';
import type { Call, GenerateResult, ValidationResult } from '../src/types';
import { dmcGeneralSurgery, realCalls } from '../test/fixtures/dmc-gs';

const dept = dmcGeneralSurgery();
const months = ['2026-04', '2026-05', '2026-06'];

function summary(label: string, r: ValidationResult, calls: Call[]) {
  const byRule: Record<string, number> = {};
  for (const b of r.breaks) if (b.strength !== 'soft') byRule[`${b.strength}:${b.ruleId}`] = (byRule[`${b.strength}:${b.ruleId}`] ?? 0) + 1;
  const spread = (grade: string, key: 'total' | 'weekend') => {
    const rows = r.fairness.filter((f) => f.gradeId === grade && f.availableDays > 0);
    const n = rows.map((f) => f[key]);
    return n.length ? `${Math.min(...n)}–${Math.max(...n)}` : '-';
  };
  const juniors = r.fairness.filter((f) => f.gradeId === 'junior' && f.total > 0);
  const wardEr = Math.max(0, ...juniors.map((f) => Math.abs((f.bySlot['junior-ward'] ?? 0) - (f.bySlot['junior-er'] ?? 0))));
  const gaps: number[] = [];
  const byDoc = new Map<string, string[]>();
  for (const c of calls) byDoc.set(c.doctorId, [...(byDoc.get(c.doctorId) ?? []), c.date]);
  for (const ds of byDoc.values()) {
    ds.sort();
    for (let i = 1; i < ds.length; i++) gaps.push((Date.parse(ds[i]!) - Date.parse(ds[i - 1]!)) / 86400000);
  }
  return {
    label,
    empty: r.empty.length,
    strictCost: r.strictCost,
    'calls/month senior': spread('senior', 'total'),
    'calls/month junior': spread('junior', 'total'),
    'calls/month consultant': spread('consultant', 'total'),
    'weekend calls junior': spread('junior', 'weekend'),
    'max Ward/ER gap': wardEr,
    'shortest gap (days)': Math.min(...gaps),
    ...byRule,
  };
}

let history: Call[] = [];
for (const month of months) {
  const real = realCalls[month]!;
  const realResult = validateRota({ department: dept, month, calls: real, history });
  const t0 = performance.now();
  const gen: GenerateResult = await generate({ department: dept, month, history });
  const seconds = (performance.now() - t0) / 1000;
  console.log(`\n=== ${month} — generated in ${seconds.toFixed(1)} s (${gen.status}; stages ${gen.stages.map((s) => `${s.stage} ${s.seconds.toFixed(2)}s`).join(', ')})`);
  if (gen.warnings.length) console.log('warnings:', gen.warnings);
  console.table([summary('real', realResult, real), summary('engine', gen, gen.calls)]);
  const strict = gen.breaks.filter((b) => b.strength === 'strict');
  for (const b of strict.slice(0, 4)) {
    console.log(`  • ${b.message}`);
    if (b.candidates) console.log(`      others: ${b.candidates.slice(0, 4).map((c) => `${c.doctorName} (${c.status}${c.reasons.length ? ': ' + c.reasons[0] : ''})`).join('; ')}`);
  }
  if (strict.length > 4) console.log(`  … and ${strict.length - 4} more Strict breaks`);
  history = [...history, ...real];
}
