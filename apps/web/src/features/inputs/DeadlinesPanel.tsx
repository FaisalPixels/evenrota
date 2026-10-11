import { useState } from 'react';
import { t } from '../../i18n';
import { Button, Card, Field } from '../../ui';
import { useDepartmentEditor } from '../setup/useDepartment';
import type { ISODate, MonthKey } from '@rota/engine';
import type { DepartmentRecord } from '../../state/types';
import { DeadlineCountdown } from './DeadlineCountdown';
import { setDeadline, setRequestCap } from './ops';
import type { DeadlineField } from './ops';
import { webOpDeps } from './opDeps';

const LABEL_KEY: Record<DeadlineField, 'inputs.deadlines.requestDeadline' | 'inputs.deadlines.dueDate'> = {
  requestDeadline: 'inputs.deadlines.requestDeadline',
  dueDate: 'inputs.deadlines.dueDate',
};

const HINT_KEY: Record<DeadlineField, 'inputs.deadlines.requestDeadline.hint' | 'inputs.deadlines.dueDate.hint'> = {
  requestDeadline: 'inputs.deadlines.requestDeadline.hint',
  dueDate: 'inputs.deadlines.dueDate.hint',
};

/**
 * One deadline of the month: a date editor with a countdown badge. Clearing
 * removes the value entirely (no field left behind, never an empty string).
 */
export function DeadlineEditor({ record, month, field }: { record: DepartmentRecord; month: MonthKey; field: DeadlineField }) {
  const { updateRecord } = useDepartmentEditor();
  const value = record.months[month]?.[field];

  function set(next: ISODate | undefined) {
    updateRecord((r) => setDeadline(r, { month, field, value: next }, webOpDeps));
  }

  return (
    <div className="flex items-end gap-2">
      <Field
        label={t(LABEL_KEY[field])}
        hint={t(HINT_KEY[field])}
        type="date"
        value={value ?? ''}
        onChange={(e) => set(e.target.value === '' ? undefined : e.target.value)}
      />
      {value && <DeadlineCountdown date={value} />}
      {value && (
        <Button variant="ghost" onClick={() => set(undefined)}>
          {t('inputs.deadlines.clear')}
        </Button>
      )}
    </div>
  );
}

/** The Deadlines tab: both deadlines for the month and the department's monthly request cap. */
export function DeadlinesPanel({ record, month }: { record: DepartmentRecord; month: MonthKey }) {
  return (
    <Card className="flex flex-col gap-4">
      <h4 className="font-medium">{t('inputs.deadlines.heading')}</h4>
      <DeadlineEditor record={record} month={month} field="requestDeadline" />
      <DeadlineEditor record={record} month={month} field="dueDate" />
      <RequestCap record={record} />
    </Card>
  );
}

/**
 * The monthly request cap as an editable local draft: what the user types
 * stays in the draft until it parses, so typing a 0 (in any digit family)
 * saves a real 0 instead of falling back to the default, and clearing the
 * field saves "no cap" (null) — never 0, which would block every approval.
 */
function RequestCap({ record }: { record: DepartmentRecord }) {
  const { updateRecord } = useDepartmentEditor();
  const [capDraft, setCapDraft] = useState<string | null>(null);
  const shown = capDraft ?? (record.requestCapPerMonth === null ? '' : String(record.requestCapPerMonth));

  function commit() {
    if (capDraft === null) return;
    const res = setRequestCap(record, { raw: capDraft }, webOpDeps);
    if (res.ok) updateRecord(() => res.record);
    setCapDraft(null);
  }

  return (
    <div className="w-64">
      <Field
        label={t('inputs.deadlines.cap')}
        hint={t('inputs.deadlines.cap.hint')}
        type="text"
        inputMode="numeric"
        value={shown}
        data-testid="request-cap"
        onChange={(e) => setCapDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
        }}
      />
    </div>
  );
}
