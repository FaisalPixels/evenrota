// Gate c: the exported revision date is the local calendar day east of UTC.
const originalTZ = process.env.TZ;
process.env.TZ = 'Asia/Riyadh';

import { afterAll, describe, expect, it } from 'vitest';
import { runExportTzScenarios } from './export-tz.shared';

afterAll(() => {
  if (originalTZ === undefined) delete process.env.TZ;
  else process.env.TZ = originalTZ;
});

describe('Export revision date in Asia/Riyadh', () => {
  it('prints the local publication day, as the badge does', () => {
    expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(-180);
    runExportTzScenarios();
  });
});
