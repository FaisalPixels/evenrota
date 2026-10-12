// Use the app's actual core.js bundle in Node. Only the Step-1 gridifier
// remains the existing smoke-test bundle until Step 3 adds readRotaBoxes.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
const pages = JSON.parse(readFileSync(process.argv[2]!, 'utf8'));
assert.equal(pages.length, 1, "one invented June page");
const scope = { ScanSmoke: undefined as unknown as { itemsToGrid: (items: unknown[], width: number) => { grid: string[][]; top: string[]; bottom: string[] } } };
runInNewContext(readFileSync('apple/EvenrotaTests/Fixtures/scan-smoke-gridifier.js', 'utf8'), scope);
const grid = scope.ScanSmoke.itemsToGrid(pages[0].items, pages[0].width);
let reply: { ok: boolean; result?: string; error?: string } | undefined;
const worker = {
  addEventListener: () => {}, // pdf.js worker setup; PDF reading is not invoked here.
  location: { href: pathToFileURL(resolve('apple/.build-out/core/core.js')).href },
  postMessage: (value: typeof reply) => { reply = value; },
  onmessage: undefined as unknown as (event: { data: unknown }) => Promise<void>,
};
Object.assign(globalThis, worker, { self: globalThis });
await import(worker.location.href);
await (globalThis as unknown as typeof worker).onmessage({ data: {
  id: 1, kind: 'parseRotaGrid',
  payload: JSON.stringify({ grid: grid.grid, extraLines: { top: grid.top, bottom: grid.bottom } }),
} });
assert.ok(reply?.ok, reply?.error ?? 'no core reply');
const rota = JSON.parse(reply.result!);
assert.equal(rota.month, '2026-06');
assert.ok(rota.rows.length >= 28, `expected >=28 dated rows, got ${rota.rows.length}`);
assert.ok(rota.slotColumns.length >= 1);
console.log(`host app-core parse: month=${rota.month}, datedRows=${rota.rows.length}, slots=${rota.slotColumns.length}`);
