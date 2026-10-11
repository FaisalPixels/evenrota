import { useEffect, useLayoutEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}

/**
 * Wraps the native <dialog> element as a controlled modal. The dialog is
 * labelled by its heading (plan 206y step 10): after every render, the first
 * heading inside gets the dialog's id and aria-labelledby points at it, so
 * screen readers announce the title. A dialog whose content has no heading
 * yet claims no label, rather than a dangling reference.
 */
export function Dialog({ open, onClose, children, className = '' }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const headingId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const heading = el.querySelector('h2, h3, h4');
    if (!heading) {
      el.removeAttribute('aria-labelledby');
      return;
    }
    heading.id = headingId;
    el.setAttribute('aria-labelledby', headingId);
  });

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className={`m-auto max-h-[88vh] max-w-[min(92vw,56rem)] overflow-y-auto rounded-2xl border border-line bg-surface p-6 text-text shadow-[var(--shadow-raised)] ${className}`}
    >
      {children}
    </dialog>
  );
}
