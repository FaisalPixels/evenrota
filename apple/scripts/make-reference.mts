/**
 * Plan 204: the Apple reference test's inputs and expected outputs, made in
 * Node with the same engine and the same patched HiGHS (@rota/highs-wasm)
 * the core bundles. Writes into apple/EvenrotaTests/Fixtures/ (the unit-test
 * target only; never the app bundle):
 *
 *   fixture-july.json         the DMC General Surgery fixture's department
 *                             (invented names, packages/engine/test/fixtures/dmc-gs.ts),
 *                             month 2026-07, April–June Calls as history
 *   fixture-july-arabic.json  the same plus one invented Arabic-named junior (gate b)
 *   reference-none.json       canonicalResult() of generate, no seed
 *   reference-1.json          the same with seed 1
 *   reference-arabic-none.json  the Arabic fixture, no seed
 *   golden-backup.json        the spike's golden web backup (invented sample data)
 *   golden-migrated.json      the web's own migrate() of its state, in Node
 *
 *   npx tsx apple/scripts/make-reference.mts           write them (each reference run twice; must agree)
 *   npx tsx apple/scripts/make-reference.mts --check   exit 1, naming each file, if any committed file is stale
 *
 * A reference whose stages are not all `optimal` (a `time-limit` stage) is
 * still written; the Swift test then reports that case "not reproducible".
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate, type Call, type GenerateInput } from '@rota/engine';
import { dmcGeneralSurgery, realCalls } from '../../packages/engine/test/fixtures/dmc-gs';
import { migrate } from '../../apps/web/src/state/persistence';
import { canonicalResult } from '../core/canonical';
import { department, juniors, slot } from '../../packages/engine/test/helpers';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const fixtures = join(here, '..', 'EvenrotaTests', 'Fixtures');
const check = process.argv.includes('--check');

const files = new Map<string, string>();
const json = (value: unknown) => JSON.stringify(value, null, 1) + '\n';

// The inputs: built exactly as plan 203's export-fixture.mts built them.
const history: Call[] = ['2026-04', '2026-05', '2026-06'].flatMap((m) => realCalls[m]!);
const input: GenerateInput = { department: dmcGeneralSurgery(), month: '2026-07', history };
files.set('fixture-july.json', json(input));
const arabic = structuredClone(input);
arabic.department.doctors.push({
  id: 'j-test-arabic',
  name: 'د. سَلمى المُختبِر ٣ ۴', // invented; Arabic-Indic ٣ and Extended ۴ digits
  gradeId: 'junior',
  unitId: 'unit-1',
});
files.set('fixture-july-arabic.json', json(arabic));

// Invented small staffing fixture: a partial team Pin on the only regenerated date.
const staffing: GenerateInput = {
  month: '2026-04', regenerateFrom: '2026-04-30',
  department: department({ doctors: juniors(4), slots: [slot('jr', ['junior'], { count: { weekday: 3, weekend: 2 }, hours: { weekday: { start: '07:00', hours: 8 } } })] }),
  pinned: [{ date: '2026-04-30', slotId: 'jr', doctorId: 'j1' }],
};
files.set('fixture-staffing.json', json(staffing));

// The references.
const variants: { name: string; input: GenerateInput; seed?: number }[] = [
  { name: 'staffing', input: staffing },
  { name: 'none', input },
  { name: '1', input, seed: 1 },
  { name: 'arabic-none', input: arabic },
];
let failed = false;
for (const v of variants) {
  const runs = check ? 1 : 2;
  const texts: string[] = [];
  for (let run = 0; run < runs; run++) {
    const copy = structuredClone(v.input);
    if (v.seed !== undefined) copy.options = { seed: v.seed };
    const t0 = performance.now();
    const result = await generate(copy);
    const seconds = (performance.now() - t0) / 1000;
    texts.push(canonicalResult(result));
    const stages = result.stages.map((s) => `${s.stage} ${s.status} ${s.seconds.toFixed(2)} s`).join(', ');
    console.log(`reference-${v.name} run ${run + 1}: ${result.status} in ${seconds.toFixed(2)} s (${stages}); Strict ${result.strictCost}, Soft ${result.softCost}, ${result.calls.length} Calls`);
    if (result.stages.some((s) => s.status !== 'optimal')) {
      console.log(`  reference-${v.name} has a stage that is not optimal: the Apple test reports it as not reproducible`);
    }
  }
  if (texts.some((t) => t !== texts[0])) {
    console.error(`reference-${v.name}: two runs differ`);
    failed = true;
  }
  files.set(`reference-${v.name}.json`, texts[0]!);
}

// The backup round trip: the web's own migrate() is the expected answer.
const golden = readFileSync(join(root, 'spikes', 'apple', 'shared', 'golden-backup.json'), 'utf8');
files.set('golden-backup.json', golden);
files.set('golden-migrated.json', json(migrate((JSON.parse(golden) as { state: unknown }).state)));

if (check) {
  const stale: string[] = [];
  for (const [name, text] of files) {
    let committed = '';
    try {
      committed = readFileSync(join(fixtures, name), 'utf8');
    } catch {
      committed = '';
    }
    if (committed !== text) stale.push(name);
  }
  if (stale.length > 0) {
    console.error(`make-reference --check: these files are stale (run npx tsx apple/scripts/make-reference.mts):\n${stale.map((s) => `  apple/EvenrotaTests/Fixtures/${s}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`make-reference --check: ${files.size} files in apple/EvenrotaTests/Fixtures are current.`);
} else {
  for (const [name, text] of files) writeFileSync(join(fixtures, name), text);
  console.log(`wrote ${files.size} files into apple/EvenrotaTests/Fixtures`);
}
if (failed) process.exit(1);
