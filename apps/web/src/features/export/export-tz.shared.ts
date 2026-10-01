import { strict as assert } from 'node:assert';
import { publish } from '../publish/revisions';
import { buildExportModel } from './model';
import { department } from './test-fixtures';

/**
 * Gate c for the exported revision date, run once per pinned time zone by
 * the export-tz-*.test.ts files. A Revision published from the app stores a
 * UTC instant; the export prints its LOCAL calendar day, the same day the
 * app's badge shows — never the UTC day the instant happens to fall on.
 */
export function runExportTzScenarios(): void {
  const exported = (publishedAt: string): string | undefined => {
    const record = department();
    record.months['2026-05'] = publish(record.months['2026-05']!, publishedAt);
    return buildExportModel(record, '2026-05').revisionDate;
  };
  const badgeDay = (publishedAt: string): string => new Date(publishedAt).toLocaleDateString('en-GB');

  // Just after midnight and late in the evening of 6 May, local time: the
  // UTC day differs in Riyadh (5 May) and in New York (7 May) respectively.
  for (const [hour, minute] of [
    [1, 30],
    [22, 30],
  ] as const) {
    const stored = new Date(2026, 4, 6, hour, minute).toISOString();
    assert.equal(exported(stored), '06/05/2026', `published ${stored} (local ${hour}:${minute} on 6 May)`);
    assert.equal(exported(stored), badgeDay(stored));
  }

  // An imported Revision stores its calendar date at local noon: unchanged.
  const record = department();
  assert.equal(record.months['2026-05']!.revisions[0]!.publishedAt, '2026-05-04T12:00:00');
  assert.equal(buildExportModel(record, '2026-05').revisionDate, '04/05/2026');
}
