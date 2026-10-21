/**
 * The solver seam. The engine only needs "minimise this objective over this
 * model"; HiGHS is today's implementation (ADR 0001). In a browser, run the
 * engine inside a Web Worker and pass `locateFile` so the loader finds
 * `highs.wasm`. The HiGHS build is `@rota/highs-wasm`: HiGHS 1.15.1 with the
 * duplicate-cut hash fix (plan 204a).
 */
import highsLoader from '@rota/highs-wasm';
import { writeLP, type LinearModel, type Row, type Term } from './lp';

export interface SolveOptions {
  timeLimitSeconds: number;
  /** Accepted relative optimality gap. Default: prove optimality. */
  relGap?: number;
}

export interface SolveOutcome {
  status: 'optimal' | 'time-limit' | 'infeasible' | 'error';
  /** Values for every variable (fixed ones included), or null when there is no solution. */
  values: number[] | null;
  detail: string;
  seconds: number;
}

export interface Solver {
  solve(model: LinearModel, objective: Term[], extraRows: Row[], options: SolveOptions): Promise<SolveOutcome>;
}

export interface HighsInit {
  locateFile?: (file: string) => string;
  wasmBinary?: ArrayBuffer;
}

export function createHighsSolver(init?: HighsInit): Solver & { wasmMemoryBytes(): Promise<number | null> } {
  let loaded: ReturnType<typeof highsLoader> | undefined;
  // The size a failed instance had reached, read before it is dropped: on a
  // phone that runs out of memory this is the reading that matters most.
  let failedBytes: number | null = null;
  return {
    // Measurement-only read. The pinned loader's memoryBytes getter reads
    // HEAPU8.buffer.byteLength, the view over wasmMemory.buffer. Reading the
    // getter again after each solve follows memory.grow / replaced buffers.
    // Never load a second runtime just to measure an unavailable/failed one.
    async wasmMemoryBytes() {
      return loaded ? (await loaded).memoryBytes : failedBytes;
    },
    async solve(model, objective, extraRows, options) {
      if (loaded === undefined) {
        loaded = highsLoader(init as Parameters<typeof highsLoader>[0]);
        failedBytes = null;
      }
      const highs = await loaded;
      const lp = writeLP(model, objective, extraRows);
      const t0 = performance.now();
      const opts: Record<string, unknown> = {
        output_flag: false,
        time_limit: options.timeLimitSeconds,
      };
      if (options.relGap !== undefined) opts.mip_rel_gap = options.relGap;
      let result;
      try {
        result = highs.solve(lp, opts as Parameters<typeof highs.solve>[1]);
      } catch (err) {
        // A native failure can leave the instance unusable; load a fresh one next time.
        try {
          failedBytes = highs.memoryBytes;
        } catch {
          failedBytes = null;
        }
        loaded = undefined;
        return { status: 'error', values: null, detail: String(err), seconds: (performance.now() - t0) / 1000 };
      }
      const seconds = (performance.now() - t0) / 1000;
      const status = result.Status;
      const hasSolution = Object.values(result.Columns).some((c) => typeof (c as { Primal?: number }).Primal === 'number');
      if (status === 'Infeasible') return { status: 'infeasible', values: null, detail: status, seconds };
      if (!hasSolution || (status !== 'Optimal' && status !== 'Time limit reached')) {
        return { status: 'error', values: null, detail: status, seconds };
      }
      const values = new Array<number>(model.size).fill(0);
      for (let v = 0; v < model.size; v++) {
        const f = model.fixed[v];
        if (f !== undefined) values[v] = f;
        else {
          const col = result.Columns[`v${v}`] as { Primal?: number } | undefined;
          const x = col?.Primal ?? model.lb[v] ?? 0;
          values[v] = model.kind[v] === 'continuous' ? x : Math.round(x);
        }
      }
      return { status: status === 'Optimal' ? 'optimal' : 'time-limit', values, detail: status, seconds };
    },
  };
}

let shared: Solver | undefined;

/** One HiGHS instance shared by every call that does not bring its own solver. */
export function defaultSolver(): Solver {
  shared ??= createHighsSolver();
  return shared;
}
