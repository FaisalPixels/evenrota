import { expect, it } from 'vitest';
import { generate, presetById, saudiScfhsPreset, validateRota } from '../src/index';
import { T } from './helpers';
import type { Department } from '../src/types';

it.each(['emergency-3x8h', 'medicine-2x12h'])('216b %s generates a complete month with only starting values', async id => {
  const p = presetById(id);
  const d: Department = { id: 'shift', name: 'Shift department', grades: p.grades, rules: p.rules, slots: p.slots!, weekendDays: p.weekendDays, trainingYearStartMonth: p.trainingYearStartMonth, units: [], attachments: [], holidays: [], doctors: Array.from({ length: 12 }, (_, i) => ({ id: `doctor-${i}`, name: `Doctor ${String.fromCharCode(65 + i)}`, gradeId: 'attending' })) };
  const input = { department: d, month: '2026-04', options: { seed: 1 } };
  const r = await generate(input);
  expect(r.status).toBe('optimal');
  expect(r.empty).toEqual([]);
  expect(r.strictCost).toBe(0);
  expect(validateRota({ ...input, calls: r.calls }).strictCost).toBe(0);
  expect(r.warnings.filter(w => w.startsWith('Internal check failed'))).toEqual([]);
}, T);

it('Saudi Call Gap source names no real department (share-ready 6a)', () => {
  expect(saudiScfhsPreset().rules.callGap.source).toBe(
    'First department practice; SCFHS publishes no figure',
  );
});
