import { useId } from 'react';
import type { InputHTMLAttributes } from 'react';

export interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string;
}

/**
 * A text input with its <label> and, below it, optional hint and error text.
 * The hint and error sit outside the label and are referenced with
 * aria-describedby, so the input's accessible name is the label alone.
 */
export function Field({ label, hint, error, id, name, className = '', ...rest }: FieldProps) {
  const generatedId = useId();
  const inputId = id ?? name ?? generatedId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const describedBy = error ? errorId : hint ? hintId : undefined;
  return (
    <div className="flex flex-col gap-1 text-start">
      <label htmlFor={inputId} className="text-sm font-medium text-text">
        {label}
      </label>
      <input
        id={inputId}
        name={name}
        aria-describedby={describedBy}
        aria-invalid={error ? true : undefined}
        className={`rounded-md border border-surface-2 bg-surface px-3 py-2 text-sm text-text ${className}`}
        {...rest}
      />
      {hint && !error && (
        <span id={hintId} className="text-xs text-muted">
          {hint}
        </span>
      )}
      {error && (
        <span id={errorId} className="text-xs text-hard">
          {error}
        </span>
      )}
    </div>
  );
}
