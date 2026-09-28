import type { InputHTMLAttributes } from 'react';

export interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string;
}

/** A <label> wrapping a text input, with optional hint and error text below it. */
export function Field({ label, hint, error, id, name, className = '', ...rest }: FieldProps) {
  const inputId = id ?? name;
  return (
    <label htmlFor={inputId} className="flex flex-col gap-1 text-start">
      <span className="text-sm font-medium text-text">{label}</span>
      <input
        id={inputId}
        name={name}
        className={`rounded-md border border-surface-2 bg-surface px-3 py-2 text-sm text-text ${className}`}
        {...rest}
      />
      {hint && !error && <span className="text-xs text-muted">{hint}</span>}
      {error && <span className="text-xs text-hard">{error}</span>}
    </label>
  );
}
