import { useEffect, useRef, useState } from 'react';
import type { GenerateResult } from '@rota/engine';
import { t } from '../i18n';
import { Button } from '../ui';
import { getEngine } from '../engine/client';
import { sampleDepartment } from '../engine/sample';

type Status = 'idle' | 'running' | 'done' | 'error';

/**
 * The engine self-test: runs a full generate() for a sample department,
 * entirely inside this browser's Web Worker, to prove the WebAssembly
 * solver loads and solves here (not just in Node). Also the first support
 * tool: "run the self-test and tell me what it says".
 */
export function DiagnosticsPage() {
  const [status, setStatus] = useState<Status>('idle');
  const [result, setResult] = useState<GenerateResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const startRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearInterval(timerRef.current);
    },
    [],
  );

  function stopTimer() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }

  async function run() {
    setStatus('running');
    setError(null);
    setResult(null);
    startRef.current = performance.now();
    setElapsedMs(0);
    timerRef.current = setInterval(() => setElapsedMs(performance.now() - startRef.current), 100);
    try {
      const r = await getEngine().generate({ department: sampleDepartment(), month: '2026-04' });
      stopTimer();
      setElapsedMs(performance.now() - startRef.current);
      setResult(r);
      setStatus('done');
    } catch (err) {
      stopTimer();
      setElapsedMs(performance.now() - startRef.current);
      // cancel() rejects the pending generate(): back to idle, not an error.
      if (err instanceof Error && err.message === 'cancelled') {
        setStatus('idle');
        return;
      }
      setError(err instanceof Error ? err.message : String(err));
      setStatus('error');
    }
  }

  function cancel() {
    getEngine().cancel();
    stopTimer();
    setStatus('idle');
  }

  const elapsedSeconds = (elapsedMs / 1000).toFixed(1);

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold">{t('page.diagnostics.title')}</h2>
      <p className="max-w-prose text-sm text-muted">{t('diagnostics.intro')}</p>
      <div className="flex items-center gap-3">
        <Button onClick={() => void run()} disabled={status === 'running'}>
          {t('diagnostics.runButton')}
        </Button>
        {status === 'running' && (
          <>
            <span className="text-sm text-muted">{t('diagnostics.elapsed', { seconds: elapsedSeconds })}</span>
            <Button variant="secondary" onClick={cancel}>
              {t('diagnostics.cancelButton')}
            </Button>
          </>
        )}
      </div>
      {status === 'done' && result && (
        <pre data-testid="selftest-result" className="whitespace-pre-wrap rounded-md bg-surface-2 p-3 text-sm">
          {[
            t('diagnostics.result.status', { status: result.status }),
            t('diagnostics.result.calls', { count: result.calls.length }),
            result.empty.some(e => e.required !== undefined) ? t('staffing.missing', { places: result.empty.reduce((n, e) => n + (e.missing ?? 1), 0), cells: result.empty.length }) : t('diagnostics.result.empty', { count: result.empty.length }),
            t('diagnostics.result.strictCost', { cost: result.strictCost }),
            t('diagnostics.result.time', { seconds: elapsedSeconds }),
          ].join('\n')}
        </pre>
      )}
      {status === 'error' && error && (
        <p data-testid="selftest-error" className="text-sm text-hard">
          {t('diagnostics.error', { message: error })}
        </p>
      )}
    </div>
  );
}
