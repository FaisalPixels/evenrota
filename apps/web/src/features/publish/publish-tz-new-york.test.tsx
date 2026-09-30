// Gate c (plan 011): publish labels, discard and has-changes must behave
// identically west of UTC.
const originalTZ = process.env.TZ;
process.env.TZ = 'America/New_York';

import { afterAll, describe, it } from 'vitest';
import { runPublishTzScenarios } from './publish-tz.shared';

afterAll(() => {
  if (originalTZ === undefined) delete process.env.TZ;
  else process.env.TZ = originalTZ;
});

describe('Publishing in America/New_York', () => {
  it('stores the given instant, restores the latest Revision on discard, and labels the Badge in this zone', async () => {
    await runPublishTzScenarios();
  });
});
