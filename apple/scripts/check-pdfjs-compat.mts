/** Plan 207: exercise the missing WebKit API, not Node's native iterator. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
// As in make-import-goldens: the legacy Node adapter supplies Promise.try
// on Node 22. It does NOT supply ReadableStream async iteration.
import 'pdfjs-dist/legacy/build/pdf.mjs';
const prototype = ReadableStream.prototype;
const nativeValues = prototype.values;
const nativeIterator = prototype[Symbol.asyncIterator];
const { installStreamAsyncIterator } = await import('../core/streamAsyncIterator');
assert.equal(prototype.values, nativeValues, 'initial import preserves the native API');
assert.equal(prototype[Symbol.asyncIterator], nativeIterator);
installStreamAsyncIterator();
assert.equal(prototype.values, nativeValues);
assert.equal(prototype[Symbol.asyncIterator], nativeIterator);
delete prototype.values;
delete prototype[Symbol.asyncIterator];
installStreamAsyncIterator();
assert.equal(prototype.values, prototype[Symbol.asyncIterator]);
assert.equal(Object.getOwnPropertyDescriptor(prototype, 'values')?.enumerable, false);

const chunks = new ReadableStream<number>({ start(c) { c.enqueue(1); c.enqueue(2); c.close(); } });
const iterator = chunks.values();
assert.equal(chunks.locked, true);
assert.deepEqual(await Promise.all([iterator.next(), iterator.next(), iterator.next()]), [
  { done: false, value: 1 }, { done: false, value: 2 }, { done: true, value: undefined },
]);
assert.equal(chunks.locked, false);
assert.deepEqual(await iterator.next(), { done: true, value: undefined });

let reason: unknown;
const cancelled = new ReadableStream<number>({ start(c) { c.enqueue(3); }, cancel(r) { reason = r; } });
const early = cancelled.values();
const next = early.next();
const returned = early.return!(7);
assert.deepEqual(await next, { done: false, value: 3 });
assert.deepEqual(await returned, { done: true, value: 7 });
assert.equal(reason, 7);
assert.equal(cancelled.locked, false);

let breakCancelled = false;
const broken = new ReadableStream<number>({ start(c) { c.enqueue(4); }, cancel() { breakCancelled = true; } });
for await (const chunk of broken) { assert.equal(chunk, 4); break; }
assert.equal(breakCancelled, true);
assert.equal(broken.locked, false);

let retainedCancelled = false;
const retained = new ReadableStream<number>({ start(c) { c.enqueue(5); c.enqueue(6); }, cancel() { retainedCancelled = true; } });
for await (const chunk of retained.values({ preventCancel: true })) { assert.equal(chunk, 5); break; }
assert.equal(retainedCancelled, false);
assert.equal(retained.locked, false);
const remaining = retained.getReader();
assert.deepEqual(await remaining.read(), { done: false, value: 6 });
remaining.releaseLock();

const readError = new Error('invented read error');
const errored = new ReadableStream({ start(c) { c.error(readError); } });
const errors = errored.values();
await assert.rejects(errors.next(), (error) => error === readError);
assert.equal(errored.locked, false);
assert.deepEqual(await errors.next(), { done: true, value: undefined });

const cancelError = new Error('invented cancel error');
let finishCancel!: () => void;
const slowCancel = new ReadableStream({ cancel() { return new Promise<void>((resolve) => { finishCancel = resolve; }); } });
const slowReturn = slowCancel.values().return!();
await Promise.resolve();
assert.equal(slowCancel.locked, false, 'release before cancellation settles');
finishCancel();
await slowReturn;
const refusing = new ReadableStream({ cancel() { throw cancelError; } });
await assert.rejects(refusing.values().return!(), (error) => error === cancelError);
assert.equal(refusing.locked, false);

// The real core PDF path under the shim, against the unchanged Node oracle.
const { runImport } = await import('../core/import');
const pdfjs = await import('pdfjs-dist');
if (process.argv.includes('--built-worker')) {
  // A fresh realm cannot inherit the main core's shim. Prove that the
  // generated nested-worker prefix installs its OWN missing API.
  const url = new URL('../.build-out/core/pdf.worker.min.mjs', import.meta.url).href;
  const worker = new Worker(`
    const { parentPort } = require('node:worker_threads');
    delete ReadableStream.prototype.values;
    delete ReadableStream.prototype[Symbol.asyncIterator];
    import(${JSON.stringify(url)}).then(async () => {
      const chunks = [];
      for await (const chunk of new ReadableStream({ start(c) { c.enqueue(9); c.close(); } })) chunks.push(chunk);
      parentPort.postMessage(chunks);
    });
  `, { eval: true });
  const chunks = await new Promise((resolve, reject) => {
    worker.once('message', resolve);
    worker.once('error', reject);
  });
  assert.deepEqual(chunks, [9]);
}
pdfjs.GlobalWorkerOptions.workerSrc = new URL(process.argv.includes('--built-worker')
  ? '../.build-out/core/pdf.worker.min.mjs'
  : '../../node_modules/pdfjs-dist/build/pdf.worker.mjs', import.meta.url).href;
const fixture = JSON.parse(readFileSync(new URL('../EvenrotaTests/Fixtures/import-pdf-smoke.json', import.meta.url), 'utf8'));
const result = await runImport('readRotaPdf', { name: fixture.name, bytes: fixture.pdf });
assert.equal(JSON.stringify(result.value), fixture.golden);
assert.equal(result.idsUsed, 0);
await assert.rejects(runImport('readRotaPdf', { name: fixture.scannedName, bytes: fixture.scannedPdf }),
  (error: Error) => error.message === fixture.scannedMessage);
console.log('pdfjs compatibility: native preserved; shim ordering/close/cancel/errors/locks passed; PDF byte-identical; scan refused');
