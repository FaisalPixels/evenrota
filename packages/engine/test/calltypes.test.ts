import { describe, expect, it } from 'vitest';
import { MonthContext, isHome, slotPresence, slotTier } from '../src/context';
import { checkDepartment } from '../src/check';
import { validateRota } from '../src/validate';
import type { Slot } from '../src/types';
import { department, juniors, slot } from './helpers';

const month = '2026-04';
const make = () => department({ doctors: juniors(2).map((d, i) => ({ ...d, name: `Doctor ${String.fromCharCode(65 + i)}` })), slots: [slot('primary', ['junior']), slot('backup', ['junior'], { presence: 'home', tier: 'backup', primarySlotId: 'primary' })] });

describe('220a call-type identity and shape', () => {
  it('reads absent and unknown identity as in-house primary without patching JSON', () => {
    const s = slot('primary', ['junior']);
    const before = JSON.stringify(s);
    expect(slotPresence(s)).toBe('inHouse');
    expect(slotTier(s)).toBe('primary');
    expect(isHome(s)).toBe(false);
    expect(JSON.stringify(s)).toBe(before);
    expect(slotPresence({ ...s, presence: 'future' } as unknown as Slot)).toBe('inHouse');
    expect(slotTier({ ...s, tier: 'future' } as unknown as Slot)).toBe('primary');
    expect(isHome({ ...s, presence: 'home' })).toBe(true);
    expect(slotTier({ ...s, tier: 'escalation' })).toBe('escalation');
  });
  it('accepts several backups and identical Grade chains, with no covering dependency', () => {
    const d = make();
    d.slots.push({ ...d.slots[1]!, id: 'escalation', name: 'Escalation', tier: 'escalation' });
    expect(checkDepartment(d)).toEqual([]);
  });
  it.each([
    { presence: 'future' }, { tier: 'future' }, { primarySlotId: 'missing' },
    { primarySlotId: 'backup' }, { tier: 'primary', primarySlotId: 'primary' },
  ])('reports malformed identity/link %j', patch => {
    const d = make(); Object.assign(d.slots[1]!, patch);
    expect(checkDepartment(d).length).toBeGreaterThan(0);
  });
  it.each(['minRest', 'noQuickReturn', 'maxConsecutiveNights', 'rollingHours', 'weeklyHours'] as const)('refuses malformed %s home factors even when Off', id => {
    for (const value of [-1, 1.01, NaN, Infinity, '0.5', null]) {
      const d = make(); Object.assign(d.rules[id], { homeFactor: value });
      expect(checkDepartment(d).join()).toContain('home');
    }
    for (const value of [undefined, 0, 0.5, 1]) {
      const d = make(); Object.assign(d.rules[id], { homeFactor: value });
      expect(checkDepartment(d)).toEqual([]);
    }
  });
  it('refuses malformed or over-shift call-back data; valid values persist unchanged', () => {
    const d = make();
    const c = { doctorId: 'j1', slotId: 'backup', date: '2026-04-01' };
    for (const value of [-1, NaN, Infinity, '2', null, 25]) {
      expect(() => validateRota({ department: d, month, calls: [{ ...c, callBackHours: value as number }] })).toThrow(/Call-back/);
    }
    for (const value of [undefined, 0, 12, 24]) {
      const calls = [{ ...c, callBackHours: value }];
      const before = JSON.stringify(calls);
      expect(() => validateRota({ department: d, month, calls })).not.toThrow();
      expect(JSON.stringify(calls)).toBe(before);
    }
    const ctx = new MonthContext({ department: d, month });
    expect(ctx.shift(d.slots[1]!, c.date).hours).toBe(24);
  });
});
