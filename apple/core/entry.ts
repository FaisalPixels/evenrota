/**
 * The Evenrota core (plan 204): one ES module, run as a Web Worker inside the
 * Apple app's hidden WKWebView (ADR 0002, option A). It exposes the engine
 * unchanged, plus the web app's pure modules the Apple app reuses: the backup
 * `migrate()`, the rota-import `parseRotaGrid`, and (plan 206) the shared
 * setup operations and table reading (setup.ts), and (plan 207) the
 * rota-import readers (import.ts, with pdf.js configured in pdfjsCore.ts).
 *
 * Built by apple/scripts/build-core.sh (esbuild), never committed.
 */
/// <reference lib="webworker" />
import {
  checkDepartment,
  createHighsSolver,
  generate,
  slotCandidates,
  validateRota,
  whatWouldItTake,
  type Call,
  type Department,
  type GenerateInput,
  type GenerateResult,
  type ISODate,
  type ValidateInput,
} from '@rota/engine';
import { warmSolver } from '../../apps/web/src/engine/warmSolver';
import { parseRotaGrid, type UnitsGrade } from '../../apps/web/src/import/rota/parse';
import { migrate } from '../../apps/web/src/state/persistence';
import { canonicalResult } from './canonical';
import { CORE_KINDS, type CoreReply, type CoreRequest, type EngineKind } from './protocol';
import { isInputsKind, runInputs } from './inputs';
import { isImportKind, runImport } from './import';
import { isSetupKind, runSetup } from './setup';
import { isRotaKind, runRota } from './rota';
import { generateWithSolverMemory } from './solverMemory';
import { solveTimeoutMs } from '../../apps/web/src/engine/solveBudget';
import { runRotaExport } from './export';
import { runFairnessView } from './fairness';
import { isCompareKind, runCompare } from './compare';
import { isDirectoryKind, runDirectory } from './directory';

declare const self: DedicatedWorkerGlobalScope;

// One solver per worker, loaded by 'warmup' and replaced if loading fails
// (the web worker's own wrapper). highs.wasm is served next to this script.
let currentHighs: ReturnType<typeof createHighsSolver>;
const solver = warmSolver(() => (currentHighs = createHighsSolver({ locateFile: () => new URL('highs.wasm', self.location.href).href })));

async function run(kind: string, input: unknown): Promise<unknown> {
  if (isDirectoryKind(kind)) return runDirectory(kind, input);
  if (isCompareKind(kind)) return runCompare(kind, input);
  if (isRotaKind(kind)) return runRota(kind, input);
  if (isInputsKind(kind)) return runInputs(kind, input);
  if (isSetupKind(kind)) return runSetup(kind, input);
  if (isImportKind(kind)) return runImport(kind, input);
  switch (kind as EngineKind) {
    case 'warmup':
      await solver.warm();
      return true;
    case 'generate':
      if ((input as { measureSolverMemory?: boolean } | null)?.measureSolverMemory === true) {
        await solver.warm();
        return generateWithSolverMemory(input as GenerateInput, solver, () => currentHighs.wasmMemoryBytes());
      }
      return generate(input as GenerateInput, solver);
    case 'validateRota':
      return validateRota(input as ValidateInput);
    case 'whatWouldItTake': {
      const { input: gen, current, date, slotId } = input as { input: GenerateInput; current: Call[]; date: ISODate; slotId: string };
      return whatWouldItTake(gen, current, date, slotId, solver);
    }
    case 'slotCandidates': {
      const { input: val, date, slotId } = input as { input: ValidateInput; date: ISODate; slotId: string };
      return slotCandidates(val, date, slotId);
    }
    case 'checkDepartment':
      return checkDepartment(input as Department);
    case 'migrate':
      return migrate(input);
    case 'parseRotaGrid': {
      // The input widened with optional grades (plan 207 step 3): the
      // wizard's Grade-name Units mapping then happens with department
      // knowledge. Backwards compatible; old callers send no grades.
      const { grid, extraLines, grades } = input as {
        grid: string[][];
        extraLines?: { top: string[]; bottom: string[] };
        grades?: UnitsGrade[];
      };
      return parseRotaGrid(grid, extraLines, grades);
    }
    case 'canonicalResult':
      // Already text: returned as a JSON string so every reply has one shape.
      return canonicalResult(input as GenerateResult);
    case 'solveBudget':
      return solveTimeoutMs((input as GenerateInput).options);
    case 'rotaExport':
      return runRotaExport(input);
    case 'fairnessView':
      return runFairnessView(input);
  }
}

self.onmessage = async (event: MessageEvent<CoreRequest>) => {
  const { id, kind, payload } = event.data;
  const t0 = performance.now();
  let reply: CoreReply;
  if (!CORE_KINDS.includes(kind)) {
    reply = { id, ok: false, code: 'protocol', error: `Unknown request kind "${String(kind)}".` };
  } else {
    let input: unknown;
    try {
      input = JSON.parse(payload);
    } catch (err) {
      self.postMessage({ id, ok: false, code: 'protocol', error: `The request is not JSON: ${String(err)}` } satisfies CoreReply);
      return;
    }
    try {
      const result = await run(kind, input);
      reply = { id, ok: true, result: JSON.stringify(result), ms: performance.now() - t0 };
    } catch (err) {
      reply = { id, ok: false, code: 'engine', error: err instanceof Error ? err.message : String(err) };
    }
  }
  self.postMessage(reply);
};

// A policy violation inside the worker (a blocked fetch, say) is reported to
// the host page, which forwards it to Swift's scheme log.
self.addEventListener('securitypolicyviolation', (event) => {
  const e = event as SecurityPolicyViolationEvent;
  self.postMessage({ type: 'csp', uri: e.blockedURI, directive: e.violatedDirective, from: 'worker' });
});
