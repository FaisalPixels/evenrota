// Gate c (plan 013): month navigation, Training Year bounds and YTD must be
// identical east of UTC.
const originalTZ = process.env.TZ;
process.env.TZ = 'Asia/Riyadh';

import { afterAll, describe, it } from 'vitest';
import { runFairnessTzScenarios } from './fairness-tz.shared';

afterAll(() => {
  if (originalTZ === undefined) delete process.env.TZ;
  else process.env.TZ = originalTZ;
});

describe('Fairness in Asia/Riyadh', () => {
  it('bounds the Training Year, navigates months and computes YTD on calendar keys alone', async () => {
    await runFairnessTzScenarios();
  });
});
