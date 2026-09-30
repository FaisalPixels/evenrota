import type { SelectHTMLAttributes } from 'react';
import { CONTROL_CLASSES, LABEL_CLASSES } from './styles';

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
    <select id={selectId} name={name} className={`${CONTROL_CLASSES} pe-8 ${className}`} {...rest}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
  if (!label) return select;
  return (
    <label htmlFor={selectId} className="flex flex-col gap-1.5 text-start">
      <span className={LABEL_CLASSES}>{label}</span>
      {select}
    </label>
  );
}
