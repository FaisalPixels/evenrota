/**
 * Plan 203: the web app's real import path re-imports a backup saved by an
 * Apple option, and the result must deep-equal the golden backup's import.
 *
 *   npx tsx spikes/apple/shared/check-backup.mts <saved-backup.json>
 */
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseBackup } from '../../../apps/web/src/state/backup';

const here = dirname(fileURLToPath(import.meta.url));
const golden = parseBackup(readFileSync(join(here, 'golden-backup.json'), 'utf8'));
const saved = parseBackup(readFileSync(process.argv[2]!, 'utf8'));
const equal = isDeepStrictEqual(golden, saved);
console.log(`web parseBackup(saved) deep-equals parseBackup(golden): ${equal}`);
console.log(`departments ${saved.departments.length}, months ${Object.keys(saved.departments[0]!.months).join(',')}, revisions ${Object.values(saved.departments[0]!.months).map((m) => m.revisions.length).join(',')}`);
process.exit(equal ? 0 : 1);
