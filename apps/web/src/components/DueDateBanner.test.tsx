import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DueDateBanner } from './DueDateBanner';
import { emptyMonth } from '../state/factory';
import type { MonthRecord } from '../state/types';

function monthRecord(partial: Partial<MonthRecord>): MonthRecord {
  return { ...emptyMonth('2026-04'), ...partial };
}

function renderBanner(monthRecord: MonthRecord | undefined) {
  render(<DueDateBanner month="2026-04" monthRecord={monthRecord} />);
}

afterEach(() => {
  vi.useRealTimers();
});

describe('DueDateBanner', () => {
  it('counts down in plain style with 5 calendar days left', () => {
    vi.setSystemTime(new Date('2026-04-10T12:00:00'));
    renderBanner(monthRecord({ dueDate: '2026-04-15' }));
    expect(screen.getByTestId('due-banner').textContent).toBe('Rota due in 5 days (Wed 15 Apr)');
  });

  it('turns strict at 2 days out', () => {
    vi.setSystemTime(new Date('2026-04-13T23:00:00'));
    renderBanner(monthRecord({ dueDate: '2026-04-15' }));
    expect(screen.getByTestId('due-banner').textContent).toBe('Rota due in 2 days (Wed 15 Apr)');
    expect(screen.getByTestId('due-banner').className).toContain('text-strict');
  });

  it('is strict on the due day itself (0 days)', () => {
    vi.setSystemTime(new Date('2026-04-15T10:00:00'));
    renderBanner(monthRecord({ dueDate: '2026-04-15' }));
    expect(screen.getByTestId('due-banner').textContent).toBe('Rota due in 0 days (Wed 15 Apr)');
    expect(screen.getByTestId('due-banner').className).toContain('text-strict');
  });

  it('is overdue in the hard colour the next day', () => {
    vi.setSystemTime(new Date('2026-04-16T10:00:00'));
    renderBanner(monthRecord({ dueDate: '2026-04-15' }));
    expect(screen.getByTestId('due-banner').textContent).toBe('Overdue by 1 days');
    expect(screen.getByTestId('due-banner').className).toContain('text-hard');
  });

  it('renders nothing with no due date', () => {
    vi.setSystemTime(new Date('2026-04-10T12:00:00'));
    renderBanner(monthRecord({}));
    expect(screen.queryByTestId('due-banner')).toBeNull();
  });

  it('renders nothing for an undefined month record', () => {
    renderBanner(undefined);
    expect(screen.queryByTestId('due-banner')).toBeNull();
  });

  it('renders nothing once the month is published', () => {
    vi.setSystemTime(new Date('2026-04-10T12:00:00'));
    const published = monthRecord({
      dueDate: '2026-04-15',
      revisions: [{ number: 0, publishedAt: '2026-04-01T09:00:00.000Z', calls: [], changes: [] }],
    });
    renderBanner(published);
    expect(screen.queryByTestId('due-banner')).toBeNull();
  });

  it('counts calendar days, not instants: due on the last day of the month', () => {
    vi.setSystemTime(new Date('2026-04-01T00:30:00'));
    renderBanner(monthRecord({ dueDate: '2026-04-30' }));
    expect(screen.getByTestId('due-banner').textContent).toBe('Rota due in 29 days (Thu 30 Apr)');
  });
});
