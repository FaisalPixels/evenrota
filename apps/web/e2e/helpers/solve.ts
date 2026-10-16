import { test } from '@playwright/test';

/**
 * Linux CI's WebKit (Playwright's build, not Safari) runs the solver's WebAssembly about 5x slower than Chromium on
 * the same runner (CI run 38955916620: 27.0 s against 5.4 s for the sample month), so a stage can stop at its 20 s
 * limit there. Only that combination may report "Good, not proven best"; Chromium and every local macOS run must
 * still prove the best result. Coverage, Strict-break and Hours assertions stay exact everywhere.
 */
export function slowCiWebkit(): boolean {
  return !!process.env.CI && test.info().project.name === 'webkit';
}

/** For `toContainText` on the rota status line. */
export function bestPossibleStatus(): string | RegExp {
  return slowCiWebkit() ? /Best possible|Good, not proven best \(time limit\)/ : 'Best possible';
}

/** For `getByText` on the status label alone. */
export function bestPossibleLabel(): string | RegExp {
  return slowCiWebkit() ? /^(Best possible|Good, not proven best \(time limit\))$/ : 'Best possible';
}
