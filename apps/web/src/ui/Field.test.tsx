import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Field } from './Field';

describe('Field', () => {
  it('the accessible name is the label alone when a hint is present, and the hint is referenced by aria-describedby', () => {
    render(<Field label="Name" hint="As written in the department's list" />);
    const input = screen.getByRole('textbox', { name: 'Name' });
    expect(input).not.toBeNull();
    // The hint must not be part of the accessible name.
    expect(input.getAttribute('aria-label')).toBeNull();
    const hint = screen.getByText("As written in the department's list");
    expect(input.getAttribute('aria-describedby')).toBe(hint.id);
  });

  it('an error is referenced by aria-describedby and sets aria-invalid', () => {
    render(<Field label="Name" hint="As written in the department's list" error="Required" />);
    const input = screen.getByRole('textbox', { name: 'Name' });
    const errorLine = screen.getByText('Required');
    expect(input.getAttribute('aria-describedby')).toBe(errorLine.id);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    // The hint is replaced by the error, so nothing dangles.
    expect(screen.queryByText("As written in the department's list")).toBeNull();
  });

  it('keeps working without a hint or error, and honours an explicit id', () => {
    render(<Field label="Name" id="doctor-name" />);
    const input = screen.getByRole('textbox', { name: 'Name' });
    expect(input.id).toBe('doctor-name');
    expect(input.getAttribute('aria-describedby')).toBeNull();
  });
});
