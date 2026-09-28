import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from './routes';
import { useAppStore } from './state/store';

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
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Rota');
  });

  it('renders the Settings page heading at /settings', async () => {
    const router = createMemoryRouter(routes, { initialEntries: ['/settings'] });
    render(<RouterProvider router={router} />);
    const heading = await screen.findByRole('heading', { level: 2 });
    expect(heading.textContent).toBe('Settings');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Rota');
  });
});
