import { describe, expect, it } from 'vitest';
import { checkDepartment } from '../src/check';
import { department, juniors, slot } from './helpers';
import type { Slot } from '../src/types';

const withCode = (code: string): Slot => slot('day', ['junior'], { code } as Partial<Slot>);
describe('217a Slot codes', () => {
  it('rejects empty, untrimmed, long and non-letter/digit codes', () => {
    for (const code of ['', ' ', ' D', 'DAYXX', 'D/N', 'D!']) {
      expect(checkDepartment(department({ slots: [withCode(code)] })).join()).toMatch(/code/i);
    }
  });
  it('rejects duplicates after case and both Arabic digit folds', () => {
    for (const [a,b] of [['N1','n1'], ['و١','و۱'], ['و1','و١']]) {
      expect(checkDepartment(department({ slots: [withCode(a!), slot('other', ['junior'], { code: b } as Partial<Slot>)] })).join()).toMatch(/code/i);
    }
  });
  it('accepts Arabic and short codes and leaves legacy departments unchanged', () => {
    const d = department({ doctors: juniors(2), slots: [slot('day', ['junior'])] });
    expect(checkDepartment(d)).toEqual([]);
    expect(JSON.stringify(d)).not.toContain('"code"');
    for (const code of ['D', 'N1', 'و', 'و١', 'و۱']) expect(checkDepartment({ ...d, slots: [withCode(code)] })).toEqual([]);
    const encoded = JSON.stringify({ ...d, slots: [withCode('و۱')] });
    expect(JSON.parse(encoded).slots[0].code).toBe('و۱');
  });
});

