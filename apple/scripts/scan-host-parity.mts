// Host check of Swift's real readRotaBoxes payload against the app bundle.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const payload = readFileSync(process.argv[2]!, 'utf8');
const golden = JSON.parse(readFileSync('apple/EvenrotaTests/Fixtures/scan-goldens.json', 'utf8')).results[0].rotas;
let reply: { ok: boolean; result?: string; error?: string } | undefined;
const worker = {
  addEventListener: () => {},
  location: { href: pathToFileURL(resolve('apple/.build-out/core/core.js')).href },
  postMessage: (value: typeof reply) => { reply = value; },
  onmessage: undefined as unknown as (event: { data: unknown }) => Promise<void>,
};
Object.assign(globalThis, worker, { self: globalThis });
await import(worker.location.href);
await (globalThis as unknown as typeof worker).onmessage({ data: { id: 1, kind: 'readRotaBoxes', payload } });
assert.ok(reply?.ok, reply?.error);
assert.equal(JSON.stringify(JSON.parse(reply.result!).value), golden, 'Swift grades payload must retain Attending Units classification');
console.log('Swift payload -> app-core scan golden: byte-identical');
