/**
 * Scaling benchmark: a synthetic department with 60 doctors and 8 Slots a day
 * (two Night Float and Weekend Block Slots included), random Leave and
 * Day-off Requests, OR Days and clinics. Run with `npm run bench`.
 */
import { generate } from '../src/generate';
import { saudiScfhsPreset } from '../src/presets';
import type { Department, Doctor, GenerateInput, Leave, Slot, Weekday } from '../src/types';

let seed = 7;
const rnd = (): number => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)]!;

export function build(): GenerateInput {
  seed = 7;
  const preset = saudiScfhsPreset();
  const doctors: Doctor[] = [];
  const add = (prefix: string, gradeId: string, n: number, level?: number) => {
    for (let i = 1; i <= n; i++) {
      doctors.push({
        id: `${prefix}${i}`,
        name: `${prefix.toUpperCase()}${i}`,
        gradeId,
        trainingLevel: level,
        sessions: gradeId === 'consultant' ? { orWeekdays: [pick([0, 1, 2, 3, 4]) as Weekday], clinics: [{ weekday: pick([0, 1, 2, 3, 4]) as Weekday, part: 'pm' }] } : undefined,
      });
    }
  };
  add('c', 'consultant', 12);
  add('a', 'assistant-consultant', 10);
  add('s', 'senior', 14, 4);
  add('j', 'junior', 24, 2);
  const residents = doctors.filter((d) => d.gradeId === 'senior' || d.gradeId === 'junior');
  const consultants = doctors.filter((d) => d.gradeId === 'consultant');
  const attachments = residents.map((r) => ({ residentId: r.id, consultantId: pick(consultants).id, from: '2026-04-01', to: '2026-06-30' }));

  const h24 = { start: '07:00', hours: 24 };
  const evening = { weekday: { start: '16:00', hours: 15 }, weekend: h24, holiday: h24 };
  const slots: Slot[] = [
    { id: 'cons', name: 'Consultant', gradeIds: ['consultant'], hours: { weekday: h24 }, weekendBlock: true },
    { id: 'ac', name: 'Assistant Consultant', gradeIds: ['assistant-consultant', 'consultant'], hours: { weekday: h24 } },
    { id: 'sen1', name: 'Senior A', gradeIds: ['senior'], hours: evening },
    { id: 'sen2', name: 'Senior B', gradeIds: ['senior'], hours: evening },
    { id: 'ward', name: 'Junior Ward', gradeIds: ['junior'], hours: evening, balanceGroup: 'junior' },
    { id: 'er', name: 'Junior ER', gradeIds: ['junior'], hours: evening, balanceGroup: 'junior' },
    { id: 'jx', name: 'Junior Extra', gradeIds: ['junior'], hours: evening, weekdays: [5, 6] },
    {
      id: 'nf',
      name: 'Night Float',
      gradeIds: ['junior', 'senior'],
      hours: { weekday: { start: '21:00', hours: 10 } },
      weekdays: [0, 1, 2, 3, 4],
      nightFloat: { restDaysAfter: 2 },
    },
  ];
  const leaves: Leave[] = [];
  for (const d of doctors) {
    if (rnd() < 0.35) {
      const start = 1 + Math.floor(rnd() * 24);
      leaves.push({ doctorId: d.id, from: `2026-04-${String(start).padStart(2, '0')}`, to: `2026-04-${String(start + 5).padStart(2, '0')}` });
    }
  }
  const dayOffRequests = doctors.flatMap((d) =>
    rnd() < 0.5 ? [{ doctorId: d.id, date: `2026-04-${String(1 + Math.floor(rnd() * 30)).padStart(2, '0')}`, status: 'approved' as const }] : [],
  );
  const department: Department = {
    id: 'bench',
    name: 'Benchmark department',
    weekendDays: preset.weekendDays,
    trainingYearStartMonth: preset.trainingYearStartMonth,
    grades: preset.grades,
    units: [],
    doctors,
    attachments,
    slots,
    academicDay: preset.academicDay,
    holidays: [],
    rules: preset.rules,
  };
  return { department, month: '2026-04', leaves, dayOffRequests };
}

async function main(): Promise<void> {
  const t0 = performance.now();
  const r = await generate(build());
  const secs = ((performance.now() - t0) / 1000).toFixed(1);
  const strict: Record<string, number> = {};
  for (const b of r.breaks) if (b.strength === 'strict') strict[b.ruleId] = (strict[b.ruleId] ?? 0) + 1;
  console.log(`60 doctors × 8 Slots, April 2026: ${secs} s total, status ${r.status}`);
  console.log('stages:', r.stages.map((s) => `${s.stage} ${s.status} ${s.seconds.toFixed(2)} s`).join(' | '));
  console.log(`calls ${r.calls.length}, empty ${r.empty.length}, Strict breaks`, strict, 'warnings', r.warnings);
}

if (!process.env.BENCH_EXPORT) void main();
