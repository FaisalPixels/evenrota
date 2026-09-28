import { describe, expect, it } from 'vitest';
import { createsPostCallDay, describeHours, endTime } from './callHours';

/**
 * The guard that the UI's Post-call statement matches the engine: ending at
 * exactly midnight is NOT overnight (context.ts checks end > day*1440 + 1440).
 */
describe('callHours', () => {
  it.each([
    ['07:00', 24, true],
    ['18:00', 14, true],
    ['07:00', 10, false],
    ['14:00', 10, false],
    ['21:00', 10, true],
  ])('%s + %s h → post-call %s', (start, hours, postCall) => {
    expect(createsPostCallDay({ start, hours })).toBe(postCall);
  });

  it('endTime reports the clock time and whether it lands on the next day', () => {
    expect(endTime({ start: '16:00', hours: 15 })).toEqual({ time: '07:00', nextDay: true });
    expect(endTime({ start: '07:00', hours: 10 })).toEqual({ time: '17:00', nextDay: false });
    expect(endTime({ start: '14:00', hours: 10 })).toEqual({ time: '00:00', nextDay: true });
    expect(endTime({ start: '07:00', hours: 24 })).toEqual({ time: '07:00', nextDay: true });
  });

  it('describeHours reads like the plan examples', () => {
    expect(describeHours({ start: '16:00', hours: 15 })).toBe('16:00–07:00 next day (15 h)');
    expect(describeHours({ start: '07:00', hours: 24 })).toBe('07:00–07:00 next day (24 h)');
    expect(describeHours({ start: '07:00', hours: 10 })).toBe('07:00–17:00 (10 h)');
  });
});
