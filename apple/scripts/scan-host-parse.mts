// Use the app core readRotaBoxes kind, including the shared multi-page loop.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const pages = JSON.parse(readFileSync(process.argv[2]!, 'utf8'));
assert.equal(pages.length, 1, "one invented June page");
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
  id: 1, kind: 'readRotaBoxes',
  payload: JSON.stringify({ pages, grades: [] }),
} });
assert.ok(reply?.ok, reply?.error ?? 'no core reply');
const rotas = JSON.parse(reply.result!).value;
assert.equal(rotas.length, 1);
const rota = rotas[0];
if (process.argv.includes('--ui')) {
  console.log(`V4 host app-core UI parse: ${JSON.stringify(rota)}`);
  assert.equal(rota.month, '2026-04');
  assert.equal(rota.rows.length, 4);
  assert.equal(rota.slotColumns.length, 3);
  for (const name of ['Dahban', 'Hatal', 'Fawwaz', 'Zumar', 'Fawaz', 'Talal']) {
    assert.ok(JSON.stringify(rota).includes(name), `recorded UI page must retain ${name}`);
  }
} else {
  assert.equal(rota.month, '2026-06');
  assert.ok(rota.rows.length >= 28, `expected >=28 dated rows, got ${rota.rows.length}`);
}
assert.ok(rota.slotColumns.length >= 1);
console.log(`host app-core parse: month=${rota.month}, datedRows=${rota.rows.length}, slots=${rota.slotColumns.length}`);
