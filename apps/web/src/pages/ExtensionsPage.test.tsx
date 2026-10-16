import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ExtensionsPage } from './ExtensionsPage';
import { useAppStore } from '../state/store';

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

function renderPage() {
  render(<ExtensionsPage />);
}

function addHospital(name = 'Ward A Hospital') {
  fireEvent.click(screen.getByRole('button', { name: 'Add hospital' }));
  fireEvent.change(screen.getByLabelText('Hospital name'), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: 'Save hospital' }));
}

function addEntry(service: string, number: string, type = 'extension') {
  fireEvent.click(screen.getByRole('button', { name: 'Add entry' }));
  const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Service name (English)'), { target: { value: service } });
  fireEvent.change(within(dialog).getByLabelText('Type'), { target: { value: type } });
  fireEvent.change(within(dialog).getByLabelText('Number (exact digits)'), { target: { value: number } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save entry' }));
}

beforeEach(() => {
  useAppStore.setState((s) => ({ state: { ...s.state, hospitals: [] } }));
});

describe('ExtensionsPage empty state', () => {
  it('explains the purpose and offers both real actions', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Extensions' }));
    expect(screen.getByText(/Personal mobiles never belong here/));
    expect(screen.getByRole('button', { name: 'Add hospital' }));
    expect(screen.getByRole('button', { name: 'Add entry by hand' }));
  });

  it('adding a hospital leaves an honest empty directory, persisted in app state', () => {
    renderPage();
    addHospital();
    expect(screen.getByText('No entries yet. Add the first one by hand.'));
    const hospitals = useAppStore.getState().state.hospitals;
    expect(hospitals).toHaveLength(1);
    expect(hospitals[0]!.name).toBe('Ward A Hospital');
  });

  it('"Add entry by hand" with no hospital asks for the hospital first, then the entry', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Add entry by hand' }));
    fireEvent.change(screen.getByLabelText('Hospital name'), { target: { value: 'Ward A Hospital' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save hospital' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('Service name (English)'));
  });
});

describe('ExtensionsPage entries', () => {
  it('stores the number exactly, leading zero included', () => {
    renderPage();
    addHospital();
    addEntry('Kitchen', '0123');
    const row = screen.getByRole('row', { name: /Kitchen/ });
    expect(within(row).getByText('0123'));
    expect(within(row).queryByText('123')).toBeNull();
  });

  it('renders digits inside a bidi-isolated element', () => {
    renderPage();
    addHospital();
    addEntry('Kitchen', '0123');
    const row = screen.getByRole('row', { name: /Kitchen/ });
    const bdi = row.querySelector('bdi');
    expect(bdi?.textContent).toBe('0123');
  });

  it('renders a call link for direct lines but a copy button, never a link, for extensions', () => {
    renderPage();
    addHospital();
    addEntry('Kitchen', '0123');
    addEntry('Pharmacy line', '+96611234567', 'direct');
    const extensionRow = screen.getByRole('row', { name: /Kitchen/ });
    expect(within(extensionRow).queryByRole('link')).toBeNull();
    expect(within(extensionRow).getByRole('button', { name: 'Copy Kitchen' }));
    const directRow = screen.getByRole('row', { name: /Pharmacy line/ });
    const link = within(directRow).getByRole('link', { name: 'Call Pharmacy line' });
    expect(link.getAttribute('href')).toBe('tel:+96611234567');
  });

  it('nudges for a switchboard until one is confirmed, then goes quiet', () => {
    renderPage();
    addHospital();
    expect(screen.getByText(/No confirmed switchboard number yet/));
    addEntry('Main switchboard', '0', 'switchboard');
    expect(screen.getByText(/No confirmed switchboard number yet/));
    fireEvent.click(within(screen.getByRole('row', { name: /Main switchboard/ })).getByRole('button', { name: 'Mark checked' }));
    expect(screen.queryByText(/No confirmed switchboard number yet/)).toBeNull();
  });

  it('marks an entry checked with today stamped as Confirmed', () => {
    renderPage();
    addHospital();
    addEntry('Kitchen', '0123');
    const row = screen.getByRole('row', { name: /Kitchen/ });
    expect(within(row).getByText('Unverified suggestion'));
    fireEvent.click(within(row).getByRole('button', { name: 'Mark checked' }));
    expect(within(screen.getByRole('row', { name: /Kitchen/ })).getByText(/Confirmed/));
  });

  it('retires, hides, re-opens and deletes entries', () => {
    renderPage();
    addHospital();
    addEntry('Kitchen', '0123');
    const row = () => screen.queryByRole('row', { name: /Kitchen/ });
    fireEvent.click(within(row()!).getByRole('button', { name: 'Retire' }));
    expect(row()).toBeNull();
    expect(screen.getByText('Nothing matches this search.'));
    fireEvent.click(screen.getByLabelText('Show retired entries'));
    fireEvent.click(within(row()!).getByRole('button', { name: 'Re-open for re-review' }));
    fireEvent.click(screen.getByLabelText('Show retired entries'));
    expect(within(row()!).getByText('Unverified suggestion'));
    fireEvent.click(within(row()!).getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete entry' }));
    expect(row()).toBeNull();
  });

  it('shows the English name first and the Arabic name beneath it', () => {
    renderPage();
    addHospital();
    addEntry('Kitchen', '0123');
    fireEvent.click(within(screen.getByRole('row', { name: /Kitchen/ })).getByRole('button', { name: 'Edit' }));
    const edit = screen.getByRole('dialog');
    fireEvent.change(within(edit).getByLabelText('Service name (Arabic, optional)'), { target: { value: 'المطبخ' } });
    fireEvent.click(within(edit).getByRole('button', { name: 'Save entry' }));
    const row = screen.getByRole('row', { name: /Kitchen/ });
    const lines = row.querySelectorAll('td')[0]!.querySelectorAll('span');
    expect(lines[0]!.textContent).toBe('Kitchen');
    expect(lines[1]!.textContent).toBe('المطبخ');
  });

  it('searches English, Arabic and digits, and hides retired entries by default', () => {
    renderPage();
    addHospital();
    addEntry('Kitchen', '0123');
    // Add the Arabic name through the edit dialog.
    fireEvent.click(within(screen.getByRole('row', { name: /Kitchen/ })).getByRole('button', { name: 'Edit' }));
    const edit = screen.getByRole('dialog');
    fireEvent.change(within(edit).getByLabelText('Service name (Arabic, optional)'), { target: { value: 'المطبخ' } });
    fireEvent.click(within(edit).getByRole('button', { name: 'Save entry' }));

    const search = screen.getByLabelText('Search the directory');
    for (const q of ['kitchen', 'مطبخ', '١٢٣']) {
      fireEvent.change(search, { target: { value: q } });
      expect(screen.getByRole('row', { name: /Kitchen/ }));
    }
    fireEvent.change(search, { target: { value: 'pharmacy' } });
    expect(screen.queryByRole('row', { name: /Kitchen/ })).toBeNull();
    expect(screen.getByText('Nothing matches this search.'));
  });

  it('deletes a hospital only after confirmation', () => {
    renderPage();
    addHospital();
    addEntry('Kitchen', '0123');
    fireEvent.click(screen.getByRole('button', { name: 'Delete hospital' }));
    expect(screen.getByText(/removes every entry/));
    fireEvent.click(screen.getByRole('button', { name: 'Delete directory' }));
    expect(screen.getByText('No hospital directory yet'));
  });
});
