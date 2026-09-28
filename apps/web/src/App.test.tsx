import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from './routes';

describe('the app shell', () => {
  it('renders the Home page heading at /', () => {
    const router = createMemoryRouter(routes, { initialEntries: ['/'] });
    render(<RouterProvider router={router} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Rota');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Home');
  });

  it('renders the Settings page heading at /settings', () => {
    const router = createMemoryRouter(routes, { initialEntries: ['/settings'] });
    render(<RouterProvider router={router} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Rota');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Settings');
  });
});
