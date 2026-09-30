// Gate c (plan 010): the editor's date rows, the partial-regeneration
// boundary and the validation input must not depend on the host zone. West
// of UTC a local read of a UTC-midnight date lands on the previous day.
const originalTZ = process.env.TZ;
process.env.TZ = 'America/New_York';

import { afterAll, describe, it } from 'vitest';
import { runEditorTzScenarios } from './rota-editor-tz.shared';

afterAll(() => {
  if (originalTZ === undefined) delete process.env.TZ;
  else process.env.TZ = originalTZ;
});

describe('Rota editor date handling in America/New_York', () => {
  it('generates date rows, validation inputs and regeneration boundaries on ISO calendar strings', async () => {
    await runEditorTzScenarios();
  });
});
