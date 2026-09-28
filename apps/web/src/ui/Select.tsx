import type { SelectHTMLAttributes } from 'react';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  options: SelectOption[];
  label?: string;
}

export function Select({ options, label, id, name, className = '', ...rest }: SelectProps) {
  const selectId = id ?? name;
  const select = (
    <select
      id={selectId}
      name={name}
      className={`rounded-md border border-surface-2 bg-surface px-3 py-2 text-sm text-text ${className}`}
      {...rest}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
  if (!label) return select;
  return (
    <label htmlFor={selectId} className="flex flex-col gap-1 text-start">
      <span className="text-sm font-medium text-text">{label}</span>
      {select}
    </label>
  );
}
