/**
 * Plan 203 step 1.1: the `generate` input the spike solves everywhere.
 *
 *   npx tsx spikes/apple/shared/export-fixture.mts
 *
 * The DMC General Surgery fixture's department (invented names only, from the
 * committed anonymised fixture), month 2026-07, with the April–June Calls as
 * history. Writes fixture-july.json and, for gate b, fixture-july-arabic.json:
 * the same input plus one invented Arabic-named junior.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Call, GenerateInput } from '@rota/engine';
import { dmcGeneralSurgery, realCalls } from '../../../packages/engine/test/fixtures/dmc-gs';

const here = dirname(fileURLToPath(import.meta.url));
const history: Call[] = ['2026-04', '2026-05', '2026-06'].flatMap((m) => realCalls[m]!);
const input: GenerateInput = { department: dmcGeneralSurgery(), month: '2026-07', history };
writeFileSync(join(here, 'fixture-july.json'), JSON.stringify(input, null, 1) + '\n');

// Gate b: an invented doctor with an Arabic name and both Arabic digit
// families in the display name. Not a real person.
const arabic = structuredClone(input);
arabic.department.doctors.push({
  id: 'j-test-arabic',
  name: 'د. سَلمى المُختبِر ٣ ۴',
  gradeId: 'junior',
  unitId: 'unit-1',
});
writeFileSync(join(here, 'fixture-july-arabic.json'), JSON.stringify(arabic, null, 1) + '\n');
console.log(`doctors ${input.department.doctors.length}, slots ${input.department.slots.length}, history Calls ${history.length}`);
