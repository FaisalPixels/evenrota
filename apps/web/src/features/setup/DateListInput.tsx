import { useState } from 'react';
import { t } from '../../i18n';
import { Button } from '../../ui';
import type { ISODate } from '@rota/engine';

export interface DateListInputProps {
  label: string;
  dates: ISODate[];
  onChange(next: ISODate[]): void;
}

/**
 * A sorted list of dates: add with the date input, remove with ×. Used for
 * one-off OR Days and cancellations on the Doctor form.
 */
export function DateListInput({ label, dates, onChange }: DateListInputProps) {
  const [draft, setDraft] = useState('');

  function add() {
    if (!draft) return;
    onChange([...new Set([...dates, draft])].sort());
    setDraft('');
  }

  function remove(date: ISODate) {
    onChange(dates.filter((d) => d !== date));
  }

  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-medium text-text">{label}</span>
      {dates.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {dates.map((date) => (
            <li key={date} className="flex items-center gap-1 rounded-md border border-surface-2 px-2 py-1 text-sm">
              <span>{date}</span>
              <button type="button" aria-label={t('dateList.remove')} className="text-muted" onClick={() => remove(date)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-2">
        <input
          type="date"
          aria-label={label}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="rounded-md border border-surface-2 bg-surface px-3 py-2 text-sm text-text"
        />
        <Button variant="secondary" onClick={add} disabled={!draft}>
          {t('dateList.add')}
        </Button>
      </div>
    </div>
  );
}
