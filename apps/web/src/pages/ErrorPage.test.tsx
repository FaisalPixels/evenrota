import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '../routes';
import { ErrorPage } from './ErrorPage';
import { useAppStore } from '../state/store';

describe('error and not-found pages', () => {
  it('an unknown address shows the not-found page inside the app frame', async () => {
    await useAppStore.getState().load();
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/no-such-page'] })} />);
    expect(await screen.findByRole('heading', { name: 'There is no page here' })).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Go to Home' }).getAttribute('href')).toBe('/');
  });

  it('a screen that throws shows a friendly error with its message and a way out, not the framework page', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    function Boom(): never {
      throw new Error('Not a YYYY-MM-DD date');
    }
    const router = createMemoryRouter([{ path: '/', element: <Boom />, errorElement: <ErrorPage /> }]);
    render(<RouterProvider router={router} />);
    expect(await screen.findByRole('heading', { name: 'This screen ran into a problem' })).not.toBeNull();
    expect(screen.getByTestId('error-message').textContent).toBe('Not a YYYY-MM-DD date');
    expect(screen.getByRole('button', { name: 'Reload' })).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Settings and backups' }).getAttribute('href')).toBe('/settings');
    expect(screen.queryByText(/Hey developer/)).toBeNull();
    quiet.mockRestore();
  });
});
