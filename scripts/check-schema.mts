/**
 * R0 (issue 3): one host check for every pin a schema bump must move together.
 *
 *   npm run check:schema             the pins below (seconds, no simulator)
 *   npm run check:schema -- --goldens   also the six make-*.mts --check
 *
 * Nothing here hard-codes the current number: N is the web's SCHEMA_VERSION,
 * imported from the core, and every other pin is compared against it. A bump
 * that forgets a pin fails here instead of on a phone run.
 *
 * Assertions:
 *   1. TS SCHEMA_VERSION (import and source literal agree) equals the Swift
 *      DocumentStore.schemaVersion.
 *   2. The Swift DocumentSession.emptyState bytes, with the version
 *      interpolation substituted, equal JSON.stringify(emptyState()).
 *   3. The future fixture backup-v{N+1}.json exists, outer and inner both N+1.
 *   4. No test literal names N (or older) as "too new": every version literal
 *      in BackupFileTests' newer-schema test must be N+1 (its "up to version"
 *      must be N), and the web backup tests must keep deriving too-new cases
 *      from SCHEMA_VERSION (frozen old-reader shadows stay strictly below N).
 *   5. Pinned envelope literals: BackupUITests' "schemaVersion": N and any
 *      `schemaVersion: <n>` in BackupFile.swift must equal N.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHEMA_VERSION } from '../apps/web/src/state/types';
import { emptyState } from '../apps/web/src/state/factory';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const N = SCHEMA_VERSION;
const failures: string[] = [];

function check(ok: boolean, label: string, detail = ''): void {
  if (ok) {
    console.log(`  ok  ${label}`);
  } else {
    failures.push(label + (detail ? ` — ${detail}` : ''));
    console.log(`FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

function read(rel: string): string {
  return readFileSync(join(root, rel), 'utf8');
}

function ints(re: RegExp, text: string): number[] {
  const global = re.global ? re : new RegExp(re.source, `${re.flags}g`);
  return [...text.matchAll(global)].map((m) => Number(m[1]));
}

console.log(`check:schema — current schema N=${N} (from apps/web/src/state/types.ts)`);

// 1. The two constants agree (and the import is not a stale artifact).
const tsLiteral = ints(/export const SCHEMA_VERSION = (\d+)/, read('apps/web/src/state/types.ts'));
check(tsLiteral.length === 1 && tsLiteral[0] === N, 'TS source literal matches the imported SCHEMA_VERSION',
  `literal=${JSON.stringify(tsLiteral)} import=${N}`);
check(Number.isInteger(N) && N > 0, 'SCHEMA_VERSION is a positive integer', `got ${N}`);

const swiftVersion = ints(/static let schemaVersion = (\d+)/, read('apple/Evenrota/Store/DocumentStore.swift'));
check(swiftVersion.length === 1 && swiftVersion[0] === N,
  'Swift DocumentStore.schemaVersion equals SCHEMA_VERSION',
  `swift=${JSON.stringify(swiftVersion)} ts=${N}`);

// 2. Swift empty-state bytes equal the core's emptyState().
const session = read('apple/Evenrota/Store/DocumentSession.swift');
const emptyMatch = session.match(/static let emptyState = Data\(#"(.*)"#\.utf8\)/);
check(emptyMatch !== null, 'DocumentSession.emptyState literal found',
  'expected `static let emptyState = Data(#"..."#.utf8)`; update this checker if the shape changed');
if (emptyMatch) {
  const swiftBytes = emptyMatch[1].replaceAll('\\#(DocumentStore.schemaVersion)', String(swiftVersion[0] ?? N));
  const coreBytes = JSON.stringify(emptyState());
  check(swiftBytes === coreBytes, 'Swift emptyState bytes equal JSON.stringify(emptyState())',
    `swift=${swiftBytes} core=${coreBytes}`);
}

// 3. The future fixture is N+1 outside and inside.
const futureRel = `apple/EvenrotaTests/Fixtures/backup-v${N + 1}.json`;
check(existsSync(join(root, futureRel)), `future fixture ${futureRel} exists`);
if (existsSync(join(root, futureRel))) {
  const future = JSON.parse(read(futureRel)) as { schemaVersion?: unknown; state?: { schemaVersion?: unknown } };
  check(future.schemaVersion === N + 1, 'future fixture outer version is N+1', `outer=${String(future.schemaVersion)}`);
  check(future.state?.schemaVersion === N + 1, 'future fixture inner version is N+1', `inner=${String(future.state?.schemaVersion)}`);
}

// 4a. BackupFileTests: every literal in the newer-schema test names N+1 as too
// new (and N as what this build understands). Scanning only that function's
// body keeps the invalid-version cases ("0", "2.5", ...) out of scope.
const backupTests = read('apple/EvenrotaTests/BackupFileTests.swift');
const fnStart = backupTests.indexOf('testImportRefusesANewerSchemaOuterOrInner');
const fnEnd = fnStart < 0 ? -1 : backupTests.indexOf('func test', fnStart + 1);
check(fnStart >= 0 && fnEnd > fnStart, 'BackupFileTests newer-schema test found',
  'testImportRefusesANewerSchemaOuterOrInner not found; update this checker if renamed');
if (fnStart >= 0 && fnEnd > fnStart) {
  const body = backupTests.slice(fnStart, fnEnd);
  const groups: [string, RegExp, number][] = [
    ['versionTooNew(<n>)', /versionTooNew\((\d+)\)/g, N + 1],
    ['Data("<n>".utf8) version inputs', /Data\("(\d+)"\.utf8\)/g, N + 1],
    ['backup-v<n>.json fixture', /backup-v(\d+)\.json/g, N + 1],
    ['"(version <n>;" message', /\(version (\d+);/g, N + 1],
    ['"up to version <n>)" message', /up to version (\d+)\)/g, N],
  ];
  // A test that derives every value from DocumentStore.schemaVersion (220b
  // r2) has no literals to check; any literal it does keep must still agree.
  const derived = body.includes('DocumentStore.schemaVersion + 1');
  let literals = 0;
  for (const [label, re, want] of groups) {
    const found = ints(re, body);
    literals += found.length;
    check(found.every((v) => v === want),
      `BackupFileTests ${label} all equal ${want}`, `found=${JSON.stringify(found)}`);
  }
  check(derived || literals > 0, 'BackupFileTests newer-schema test pins or derives its versions',
    'neither DocumentStore.schemaVersion + 1 nor any version literal found');
}

// 4b. Web backup tests: too-new cases must stay derived (SCHEMA_VERSION + 1),
// never a bare literal; frozen old-reader shadows must stay below N.
const webTests = read('apps/web/src/state/backup.test.ts');
check(webTests.includes('SCHEMA_VERSION + 1'), 'web backup tests derive too-new from SCHEMA_VERSION + 1');
const bareTooNew = [...webTests.matchAll(/\b(?:backupText|tooNew)\(\s*(\d+)/g)].map((m) => m[0]);
check(bareTooNew.length === 0, 'web backup tests pass no bare integer to backupText()/tooNew()',
  `found=${JSON.stringify(bareTooNew)}`);
const shadows = ints(/const SCHEMA_VERSION = (\d+);/g, webTests);
check(shadows.length > 0 && shadows.every((v) => v < N),
  'frozen old-reader SCHEMA_VERSION shadows are all below N', `shadows=${JSON.stringify(shadows)} N=${N}`);

// 5. Pinned envelope literals that a bump must move.
const uiPins = ints(/schemaVersion\\": (\d+)/g, read('apple/EvenrotaUITests/BackupUITests.swift'));
check(uiPins.length > 0 && uiPins.every((v) => v === N), 'BackupUITests envelope pins equal N',
  `found=${JSON.stringify(uiPins)}`);
const commentPins = ints(/schemaVersion: (\d+)/g, read('apple/Evenrota/Store/BackupFile.swift'));
check(commentPins.every((v) => v === N), 'BackupFile.swift names no version other than N',
  `found=${JSON.stringify(commentPins)}`);

if (process.argv.includes('--goldens')) {
  const goldens = [
    'make-reference', 'make-backup-goldens', 'make-setup-goldens',
    'make-inputs-goldens', 'make-import-goldens', 'make-scan-goldens',
  ];
  for (const name of goldens) {
    const label = `apple/scripts/${name}.mts --check`;
    try {
      execFileSync('npx', ['tsx', `apple/scripts/${name}.mts`, '--check'], { cwd: root, stdio: 'inherit' });
      check(true, label);
    } catch {
      check(false, label, 'exited non-zero (see output above)');
    }
  }
}

if (failures.length > 0) {
  console.error(`\ncheck:schema FAILED (${failures.length}):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`check:schema passed at schema ${N}${process.argv.includes('--goldens') ? ' (including goldens)' : ''}.`);
