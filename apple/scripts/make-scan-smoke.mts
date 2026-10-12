/** Plan 208 Step 1 only: the existing web gridifier, in the TEST bundle.
 * Vision boxes run through this exact TypeScript before the existing core's
 * parseRotaGrid request. No parser is ported and no app asset is added.
 * Step 3's readRotaBoxes will replace this smoke-only bridge.
 */
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const path = fileURLToPath(new URL('../EvenrotaTests/Fixtures/scan-smoke-gridifier.js', import.meta.url));
const result = await build({
  absWorkingDir: root,
  stdin: {
    contents: "export { itemsToGrid } from './apps/web/src/import/rota/pdfGrid';",
    resolveDir: root,
    sourcefile: 'scan-smoke.ts',
  },
  bundle: true, format: 'iife', globalName: 'ScanSmoke', platform: 'browser',
  target: 'safari26', external: ['node:*'], minify: true, legalComments: 'eof', write: false,
});
const text = result.outputFiles[0]!.text;
if (process.argv.includes('--check')) {
  if (readFileSync(path, 'utf8') !== text) throw new Error('scan-smoke-gridifier.js is stale');
  console.log('scan smoke gridifier: current (test bundle only)');
} else {
  writeFileSync(path, text);
  console.log('scan smoke gridifier: written (test bundle only)');
}
