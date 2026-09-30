import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DiagnosticsPage } from './DiagnosticsPage';
import { setEngineForTests, type EngineClient } from '../engine/client';

function fakeEngine(generate: EngineClient['generate']): EngineClient {
  return {
    generate,
    validate: vi.fn(),
    whatWouldItTake: vi.fn(),
    candidates: vi.fn(),
    warmup: vi.fn(),
    cancel: vi.fn(),
  };
}

describe('DiagnosticsPage', () => {
  afterEach(() => {
    setEngineForTests(null);
  });

  it('a cancelled run returns to idle without showing an error', async () => {
    setEngineForTests(
      fakeEngine(
        vi.fn(() => Promise.reject(new Error('cancelled'))),
      ),
    );
    render(<DiagnosticsPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Run engine self-test' }));

    // Back to idle: the run button is enabled again and no error is shown.
    await waitFor(() => {
      const runButton = screen.getByRole('button', { name: 'Run engine self-test' }) as HTMLButtonElement;
      expect(runButton.disabled).toBe(false);
    });
    expect(screen.queryByTestId('selftest-error')).toBeNull();
  });

  it('a real failure still shows the error line', async () => {
    setEngineForTests(
      fakeEngine(
        vi.fn(() => Promise.reject(new Error('the solver failed'))),
      ),
    );
    render(<DiagnosticsPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Run engine self-test' }));

    await waitFor(() => expect(screen.queryByTestId('selftest-error')).not.toBeNull());
    expect(screen.getByTestId('selftest-error').textContent).toBe('Error: the solver failed');
  });
});
