import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { useAppStore } from '../state/store';
import { SCHEMA_VERSION } from '../state/types';
import { SettingsPage } from './SettingsPage';

let clicks = 0;

beforeAll(() => {
  // jsdom's Blob is not one Node's URL.createObjectURL accepts: stand in for the browser's.
  Object.assign(URL, { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} });
  HTMLAnchorElement.prototype.click = function () {
    clicks++;
  };
});

function renderSettings(): void {
  render(
    <MemoryRouter>
      <SettingsPage />
    </MemoryRouter>,
  );
}

describe('Settings "Download backup" (review finding 10)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clicks = 0;
    useAppStore.setState({ status: 'ready', state: { schemaVersion: SCHEMA_VERSION, departments: [], hospitals: [], activeDepartmentId: null, lastBackupAt: null } });
  });

  it('shows an error when no backup was produced (the store refused)', () => {
    useAppStore.setState({ status: 'loading', state: { schemaVersion: SCHEMA_VERSION, departments: [], hospitals: [], activeDepartmentId: null, lastBackupAt: null } });
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Download backup' }));
    expect(clicks).toBe(0);
    expect(screen.getByRole('alert').textContent).toContain('No backup file was created.');
  });

  it('shows an error when the browser cannot create the file', () => {
    useAppStore.setState({ status: 'ready', state: { schemaVersion: SCHEMA_VERSION, departments: [], hospitals: [], activeDepartmentId: null, lastBackupAt: null } });
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      throw new Error('The browser refused to create the file.');
    });
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Download backup' }));
    expect(screen.getByRole('alert').textContent).toContain('No backup file was created.');
  });

  it('shows no error when the backup downloads', () => {
    useAppStore.setState({ status: 'ready', state: { schemaVersion: SCHEMA_VERSION, departments: [], hospitals: [], activeDepartmentId: null, lastBackupAt: null } });
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Download backup' }));
    expect(clicks).toBe(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
