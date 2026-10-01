// Gate c: the exported revision date is the local calendar day west of UTC.
const originalTZ = process.env.TZ;
process.env.TZ = 'America/New_York';

import { afterAll, describe, expect, it } from 'vitest';
import { runExportTzScenarios } from './export-tz.shared';

afterAll(() => {
  if (originalTZ === undefined) delete process.env.TZ;
  else process.env.TZ = originalTZ;
});

describe('Export revision date in America/New_York', () => {
  it('prints the local publication day, as the badge does', () => {
    expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(300);
    runExportTzScenarios();
  });
});
