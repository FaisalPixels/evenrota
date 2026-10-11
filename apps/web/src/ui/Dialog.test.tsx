import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Dialog } from './Dialog';

// jsdom has the <dialog> element but no showModal(), which Dialog needs.
beforeAll(() => {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };
  }
});

function dialogEl(): HTMLDialogElement {
  return screen.getByRole('dialog');
}

describe('Dialog', () => {
  it('labels itself by its heading (plan 206y step 10)', () => {
    render(
      <Dialog open onClose={() => undefined}>
        <div>
          <h3 className="text-base font-semibold">A title</h3>
          <p>Body</p>
        </div>
      </Dialog>,
    );
    const dialog = dialogEl();
    const labelledBy = dialog.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    const heading = screen.getByRole('heading', { name: 'A title' });
    expect(heading.getAttribute('id')).toBe(labelledBy);
    expect(dialog.contains(heading)).toBe(true);
  });

  it('uses the first heading, and claims no label while there is none', () => {
    const { rerender } = render(
      <Dialog open onClose={() => undefined}>
        <p>No heading yet</p>
      </Dialog>,
    );
    expect(dialogEl().getAttribute('aria-labelledby')).toBeNull();

    rerender(
      <Dialog open onClose={() => undefined}>
        <div>
          <h4>The heading</h4>
          <h5>A later heading</h5>
        </div>
      </Dialog>,
    );
    const labelledBy = dialogEl().getAttribute('aria-labelledby');
    expect(screen.getByRole('heading', { name: 'The heading' }).getAttribute('id')).toBe(labelledBy);
    expect(screen.getByRole('heading', { name: 'A later heading' }).getAttribute('id')).not.toBe(labelledBy);
  });
});
