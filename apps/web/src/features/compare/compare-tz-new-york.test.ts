// Gate c (plan 014): month navigation, boundary-spanning gap handling and the
// engine comparison must be identical west of UTC.
const originalTZ = process.env.TZ;
process.env.TZ = 'America/New_York';

import { afterAll, describe, it } from 'vitest';
import { runCompareTzScenarios } from './compare-tz.shared';

afterAll(() => {
  if (originalTZ === undefined) delete process.env.TZ;
  else process.env.TZ = originalTZ;
});

describe('Compare in America/New_York', () => {
  it('navigates months and computes gaps on calendar keys alone', async () => {
    await runCompareTzScenarios();
  });
});
