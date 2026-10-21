import { beforeEach, describe, expect, it } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import { clear } from 'idb-keyval';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from './routes';
import { useAppStore } from './state/store';
import { sampleDepartmentRecord } from './state/factory';

describe('the app shell', () => {
  // App.tsx (plan 002) renders a loading line instead of the routed page
  // until the store's load() resolves, exactly as main.tsx does before
  // rendering. Do that here too, so the tests below see the real page.
  beforeEach(async () => {
    await useAppStore.getState().load();
  });

  it('renders the Home page heading at /', async () => {
    const router = createMemoryRouter(routes, { initialEntries: ['/'] });
    render(<RouterProvider router={router} />);
    const heading = await screen.findByRole('heading', { level: 2 });
    expect(heading.textContent).toBe('Home');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Evenrota');
  });

  it('renders the Settings page heading at /settings', async () => {
    const router = createMemoryRouter(routes, { initialEntries: ['/settings'] });
    render(<RouterProvider router={router} />);
    const heading = await screen.findByRole('heading', { level: 2 });
    expect(heading.textContent).toBe('Settings');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Evenrota');
  });

  it('blocks the app with a Reload banner when another tab saved a newer version (review finding 3)', async () => {
    useAppStore.setState({ conflict: true } as Partial<ReturnType<typeof useAppStore.getState>>);
    try {
      const router = createMemoryRouter(routes, { initialEntries: ['/settings'] });
      render(<RouterProvider router={router} />);
      const banner = await screen.findByRole('alert');
      expect(banner.textContent).toContain('This Rota was changed in another tab. Reload to see the latest version.');
      expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
      // The blocked tab's own unsaved changes can be kept as a backup file before reloading.
      expect(screen.getByRole('button', { name: 'Download this tab\u2019s copy' })).toBeTruthy();
      // Blocking: the page itself is not offered for editing.
      expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    } finally {
      useAppStore.setState({ conflict: false } as Partial<ReturnType<typeof useAppStore.getState>>);
    }
  });

  it('the header says when the last backup was taken, and that none was before the first (plan 018c finding 9)', async () => {
    await clear();
    await useAppStore.getState().load();
    const router = createMemoryRouter(routes, { initialEntries: ['/'] });
    render(<RouterProvider router={router} />);
    const banner = within(screen.getByRole('banner'));
    expect(banner.getByText('No backup taken yet')).not.toBeNull();

    const at = '2026-04-02T09:30:00.000Z';
    act(() => useAppStore.getState().markBackup(at));
    expect(await banner.findByText(`Last backup: ${new Date(at).toLocaleString()}`)).not.toBeNull();
    expect(banner.queryByText('No backup taken yet')).toBeNull();
  });

  it('the monthly links follow the viewed month, keep it off the monthly pages, and never remember an invalid month', async () => {
    const record = sampleDepartmentRecord({ newId: () => `id-${Math.random()}` });
    useAppStore.setState((s) => ({ state: { ...s.state, departments: [record], activeDepartmentId: record.department.id } }));
    const router = createMemoryRouter(routes, { initialEntries: ['/fairness/2026-04'] });
    render(<RouterProvider router={router} />);
    const nav = within(screen.getByRole('banner'));
    const href = (name: string) => nav.getByRole('link', { name }).getAttribute('href');
    expect(href('Rota')).toBe('/rota/2026-04');

    await act(() => router.navigate('/setup'));
    expect(href('Rota')).toBe('/rota/2026-04');

    // A stale or typed bad month is not remembered: the links still lead out.
    await act(() => router.navigate('/rota/2026-13'));
    expect(href('Fairness')).toBe('/fairness/2026-04');
    await act(() => router.navigate('/settings'));
    expect(href('Fairness')).toBe('/fairness/2026-04');
  });
});
