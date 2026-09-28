import { createBrowserRouter, type RouteObject } from 'react-router';
import { App } from './App';
import { HomePage } from './pages/HomePage';
import { SetupPage } from './pages/SetupPage';
import { InputsPage } from './pages/InputsPage';
import { RotaPage } from './pages/RotaPage';
import { FairnessPage } from './pages/FairnessPage';
import { ComparePage } from './pages/ComparePage';
import { SettingsPage } from './pages/SettingsPage';
import { DiagnosticsPage } from './pages/DiagnosticsPage';

/**
 * Exported separately from `router` so tests can build their own router
 * (createMemoryRouter(routes, { initialEntries: [...] })) from the same
 * route tree instead of the browser-backed one.
 */
export const routes: RouteObject[] = [
  {
    path: '/',
    element: <App />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'setup', element: <SetupPage /> },
      { path: 'inputs/:month', element: <InputsPage /> },
      { path: 'rota/:month', element: <RotaPage /> },
      { path: 'fairness/:month', element: <FairnessPage /> },
      { path: 'compare/:month', element: <ComparePage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'settings/diagnostics', element: <DiagnosticsPage /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
