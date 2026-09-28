import { ALL_WEEKDAYS, weekdayLabel } from './labels';
import type { Weekday } from '@rota/engine';

export interface WeekdayPickerProps {
  /** The selected weekdays, in any order; the picker always renders Sunday–Saturday. */
  value: Weekday[];
  onChange(next: Weekday[]): void;
  /** Renders the checkboxes in a row instead of a column. */
  inline?: boolean;
  /** Accessible name for the group, when the surrounding section heading is not enough. */
  ariaLabel?: string;
}

/** Seven checkboxes, one per weekday, in engine order (0 = Sunday). */
export function WeekdayPicker({ value, onChange, inline = false, ariaLabel }: WeekdayPickerProps) {
  function toggle(day: Weekday) {
    onChange(value.includes(day) ? value.filter((d) => d !== day) : [...value, day].sort((a, b) => a - b));
  }
  return (
    <div role="group" aria-label={ariaLabel} className={`gap-x-4 gap-y-1 ${inline ? 'flex flex-row' : 'flex flex-col'}`}>
      {ALL_WEEKDAYS.map((day) => (
        <label key={day} className="flex items-center gap-2 text-sm text-text">
          <input type="checkbox" checked={value.includes(day)} onChange={() => toggle(day)} />
          <span>{weekdayLabel(day)}</span>
        </label>
      ))}
    </div>
  );
}

/** A single checkbox with its label, for toggles like "Resident Grade". */
export function Checkbox({ label, checked, onChange }: { label: string; checked: boolean; onChange(next: boolean): void }) {
  return (
    <label className="flex items-center gap-2 text-sm text-text">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}
