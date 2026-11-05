import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { acceptanceState } from './acceptance-fixture';

const file = fileURLToPath(new URL('../EvenrotaTests/Fixtures/acceptance-state.json', import.meta.url));
const text = JSON.stringify(acceptanceState(), null, 2) + '\n';
if (process.argv.includes('--check')) {
  if (readFileSync(file, 'utf8') !== text) throw new Error('Acceptance fixture is stale');
  console.log('Acceptance fixture is current');
} else {
  writeFileSync(file, text);
  console.log(`Wrote invented acceptance fixture: ${file}`);
}
