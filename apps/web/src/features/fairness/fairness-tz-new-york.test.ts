// Gate c (plan 013): month navigation, Training Year bounds and YTD must be
// identical west of UTC.
const originalTZ = process.env.TZ;
process.env.TZ = 'America/New_York';

import { afterAll, describe, it } from 'vitest';
import { runFairnessTzScenarios } from './fairness-tz.shared';

afterAll(() => {
  if (originalTZ === undefined) delete process.env.TZ;
  else process.env.TZ = originalTZ;
});

describe('Fairness in America/New_York', () => {
  it('bounds the Training Year, navigates months and computes YTD on calendar keys alone', async () => {
    await runFairnessTzScenarios();
  });
});
