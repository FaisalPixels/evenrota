// Gate c (plan 010): same scenarios as the New York file, east of UTC, where
// a zone-dependent implementation would shift dates forward instead.
const originalTZ = process.env.TZ;
process.env.TZ = 'Asia/Riyadh';

import { afterAll, describe, it } from 'vitest';
import { runEditorTzScenarios } from './rota-editor-tz.shared';

afterAll(() => {
  if (originalTZ === undefined) delete process.env.TZ;
  else process.env.TZ = originalTZ;
});

describe('Rota editor date handling in Asia/Riyadh', () => {
  it('generates date rows, validation inputs and regeneration boundaries on ISO calendar strings', async () => {
    await runEditorTzScenarios();
  });
});
