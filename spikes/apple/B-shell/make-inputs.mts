/**
 * Plan 203 option B: builds the invented rota spreadsheet the file-input probe
 * imports (the same generator the web e2e uses), into the ignored output dir.
 *
 *   npx tsx spikes/apple/B-shell/make-inputs.mts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeRotaXlsx } from '../../../apps/web/e2e/fixtures/make-rota-xlsx';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', '.build-out', 'B-inputs');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'april-2026.xlsx'), await makeRotaXlsx());
console.log(`wrote ${join(out, 'april-2026.xlsx')}`);
