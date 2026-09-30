// Gate c (plan 011): publish labels, discard and has-changes must behave
// identically east of UTC.
const originalTZ = process.env.TZ;
process.env.TZ = 'Asia/Riyadh';

import { afterAll, describe, it } from 'vitest';
import { runPublishTzScenarios } from './publish-tz.shared';

afterAll(() => {
  if (originalTZ === undefined) delete process.env.TZ;
  else process.env.TZ = originalTZ;
});

describe('Publishing in Asia/Riyadh', () => {
  it('stores the given instant, restores the latest Revision on discard, and labels the Badge in this zone', async () => {
    await runPublishTzScenarios();
  });
});
