// Vitest setup file for the web app's jsdom environment.
//
// @testing-library/react does not auto-register per-test DOM cleanup unless
// it detects a global `afterEach` (which this project's Vitest config does
// not enable via `test.globals`), so tests that call render() more than
// once per file would otherwise leak DOM between tests. Register it here
// once for every test file instead.
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
// jsdom has no IndexedDB implementation; this installs one so
// apps/web/src/state/persistence.ts (idb-keyval) works under Vitest.
import 'fake-indexeddb/auto';

afterEach(() => {
  cleanup();
});
