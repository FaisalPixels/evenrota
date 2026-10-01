import { LinearModel, type Solver } from '@rota/engine';

/**
 * The worker's solver, safe to load early and to retry (plan 018c, finding
 * 17). The engine's createHighsSolver keeps its WebAssembly loader even when
 * loading fails, so one failed attempt — offline before the first solve —
 * used to break every later solve until the page was reloaded. This wrapper
 * replaces the solver with a fresh one whenever a solve throws (only a load
 * can throw: a solve that runs reports failure as a status), so the next
 * attempt loads again.
 */
export interface WarmSolver extends Solver {
  /**
   * Loads the solver now (fetching its WebAssembly), by solving a
   * one-variable model. Resolves once it is loaded; rejects when loading
   * fails, after which the next call or solve tries again.
   */
  warm(): Promise<void>;
}

export function warmSolver(make: () => Solver): WarmSolver {
  let current = make();
  let warmed: Promise<void> | null = null;

  const solve: Solver['solve'] = async (model, objective, extraRows, options) => {
    const solver = current;
    try {
      return await solver.solve(model, objective, extraRows, options);
    } catch (err) {
      // A failed load must not stick: the next attempt gets a fresh solver.
      if (current === solver) {
        current = make();
        warmed = null;
      }
      throw err;
    }
  };

  const warm = (): Promise<void> => {
    warmed ??= (async () => {
      const model = new LinearModel();
      const v = model.addVar('binary');
      const outcome = await solve(model, [{ v, c: 1 }], [], { timeLimitSeconds: 10 });
      if (outcome.status === 'error') throw new Error(`The solver did not start: ${outcome.detail}`);
    })().catch((err: unknown) => {
      warmed = null;
      throw err;
    });
    return warmed;
  };

  return { solve, warm };
}
