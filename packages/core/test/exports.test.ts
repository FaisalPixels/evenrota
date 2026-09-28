import { describe, expect, it } from 'vitest';
import { buildRotaIcs } from '../src/exports/ical';
import { buildRotaCsv, csvFilename } from '../src/exports/csv';
import { buildRotaPrintHtml } from '../src/exports/print';
import { mergeStates, parseBackup, serializeBackup } from '../src/exports/backup';
import { createSampleState } from '../src/sampleData';
import { generateMonth } from '../src/generator';
import { emptyState, type AppState } from '../src/types';

const MONTH = '2026-09';

function withGeneratedRota(): AppState {
  const state = createSampleState(MONTH);
  const result = generateMonth(state, MONTH, { seed: 42 });
  return {
    ...state,
    months: {
      [MONTH]: { month: MONTH, assignments: result.assignments, publishedAt: null, isRevised: false },
    },
  };
}

describe('iCal export', () => {
  it('produces a well-formed calendar for one person', () => {
    const state = withGeneratedRota();
    const ics = buildRotaIcs(state, MONTH, { personId: 'r-huda', withReminders: true });
    expect(ics.startsWith('BEGIN:VCALENDAR')).toBe(true);
    expect(ics.trimEnd().endsWith('END:VCALENDAR')).toBe(true);
    expect(ics).toContain('VERSION:2.0');
    expect(ics).toContain('DTSTART:');
    expect(ics).toContain('END:VEVENT');
    expect(ics).toContain('BEGIN:VALARM');
  });

  it('writes a 24 hour event that ends the next morning', () => {
    const state = withGeneratedRota();
    const ics = buildRotaIcs(state, MONTH, {});
    const start = /DTSTART:(\d{8})T(\d{6})/.exec(ics);
    const end = /DTEND:(\d{8})T(\d{6})/.exec(ics);
    expect(start).not.toBeNull();
    expect(end).not.toBeNull();
    const startMs = Date.UTC(
      Number(start![1]!.slice(0, 4)),
      Number(start![1]!.slice(4, 6)) - 1,
      Number(start![1]!.slice(6, 8)),
      Number(start![2]!.slice(0, 2)),
    );
    const endMs = Date.UTC(
      Number(end![1]!.slice(0, 4)),
      Number(end![1]!.slice(4, 6)) - 1,
      Number(end![1]!.slice(6, 8)),
      Number(end![2]!.slice(0, 2)),
    );
    expect(endMs - startMs).toBe(24 * 3600 * 1000);
  });

  it('uses the configured call start hour', () => {
    const state: AppState = {
      ...withGeneratedRota(),
      settings: { ...createSampleState(MONTH).settings, callStartHour: 20 },
    };
    const ics = buildRotaIcs(state, MONTH, {});
    expect(ics).toMatch(/DTSTART:\d{8}T200000/);
  });

  it('only contains the person’s own calls in a personal file', () => {
    const state = withGeneratedRota();
    const personal = buildRotaIcs(state, MONTH, { personId: 'r-huda' });
    const events = (personal.match(/BEGIN:VEVENT/g) ?? []).length;
    const monthRota = state.months[MONTH]!;
    const expected = Object.values(monthRota.assignments).filter(
      (day) => day.residentId === 'r-huda' || day.consultantId === 'r-huda',
    ).length;
    expect(events).toBe(expected);
  });

  it('escapes commas and semicolons in text fields', () => {
    const state = createSampleState(MONTH);
    state.residents[0] = { ...state.residents[0]!, name: 'Dr. A; B, C' };
    const withRota: AppState = {
      ...state,
      months: {
        [MONTH]: {
          month: MONTH,
          assignments: { '2026-09-01': { residentId: 'r-huda', consultantId: 'c-alharbi' } },
          publishedAt: null,
          isRevised: false,
        },
      },
    };
    const ics = buildRotaIcs(withRota, MONTH, {});
    expect(ics).toContain('Dr. A\\; B\\, C');
  });
});

describe('CSV export', () => {
  it('has a header and one row per day of the month', () => {
    const state = withGeneratedRota();
    const csv = buildRotaCsv(state, MONTH);
    const lines = csv.trim().split('\n');
    expect(lines[0]).toContain('On-call resident');
    expect(lines[0]).toContain('Post-call resident');
    expect(lines).toHaveLength(31); // header + 30 days
  });

  it('quotes fields containing commas', () => {
    const state = withGeneratedRota();
    const csv = buildRotaCsv(state, MONTH);
    for (const line of csv.split('\n').slice(1)) {
      expect(line).toMatch(/^"|^[^"]*$/);
    }
  });

  it('names the file after the month', () => {
    expect(csvFilename(MONTH)).toBe('on-call-rota-september-2026.csv');
  });
});

describe('print export', () => {
  it('renders a self-contained page with the month and every day', () => {
    const state = withGeneratedRota();
    const html = buildRotaPrintHtml(state, MONTH, 'Surgery');
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('September 2026');
    expect(html).toContain('Surgery');
    expect(html).toContain('Resident call counts');
    expect((html.match(/<tr/g) ?? []).length).toBeGreaterThan(30);
    expect(html).not.toContain('undefined');
  });

  it('marks a draft that was never published', () => {
    const state = withGeneratedRota();
    expect(buildRotaPrintHtml(state, MONTH)).toContain('DRAFT');
  });
});

describe('backup', () => {
  it('round-trips a state', () => {
    const state = withGeneratedRota();
    const parsed = parseBackup(serializeBackup(state));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.state.residents).toHaveLength(state.residents.length);
    expect(parsed.state.months[MONTH]?.assignments).toEqual(state.months[MONTH]?.assignments);
  });

  it('rejects text that is not JSON', () => {
    const parsed = parseBackup('not json at all');
    expect(parsed.ok).toBe(false);
  });

  it('rejects a backup from a newer app version', () => {
    const state = { ...emptyState(), schemaVersion: 99 };
    const parsed = parseBackup(JSON.stringify(state));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain('newer version');
  });

  it('accepts a bare state object without the wrapper', () => {
    const state = withGeneratedRota();
    const parsed = parseBackup(JSON.stringify(state));
    expect(parsed.ok).toBe(true);
  });

  it('warns when the backup has nobody in it', () => {
    const parsed = parseBackup(JSON.stringify(emptyState()));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.warnings.length).toBeGreaterThan(0);
  });

  it('merges two devices without duplicating people', () => {
    const a = createSampleState(MONTH);
    const b = createSampleState(MONTH);
    b.residents = b.residents.slice(0, 2);
    const merged = mergeStates(a, b);
    expect(merged.residents).toHaveLength(a.residents.length);
  });
});
