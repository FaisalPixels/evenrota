import { createBrowserRouter, type RouteObject } from 'react-router';
import { App } from './App';
import { HomePage } from './pages/HomePage';
import { SetupPage } from './pages/SetupPage';
import { InputsPage } from './pages/InputsPage';
import { RotaPage } from './pages/RotaPage';
import { FairnessPage } from './pages/FairnessPage';
import { ComparePage } from './pages/ComparePage';
import { ExtensionsPage } from './pages/ExtensionsPage';
import { SettingsPage } from './pages/SettingsPage';
import { DiagnosticsPage } from './pages/DiagnosticsPage';
import { ErrorPage, NotFoundPage } from './pages/ErrorPage';

/**
 * Exported separately from `router` so tests can build their own router
 * (createMemoryRouter(routes, { initialEntries: [...] })) from the same
 * route tree instead of the browser-backed one.
 */
export const routes: RouteObject[] = [
  {
    path: '/',
    element: <App />,
    errorElement: <ErrorPage />,
    children: [
      {
        // A pathless wrapper: a page that throws is replaced inside the app
        // frame, so the sidebar, save status and Settings stay reachable.
        errorElement: <ErrorPage inShell />,
        children: [
          { index: true, element: <HomePage /> },
          { path: 'setup', element: <SetupPage /> },
          { path: 'inputs/:month', element: <InputsPage /> },
          { path: 'rota/:month', element: <RotaPage /> },
          { path: 'fairness/:month', element: <FairnessPage /> },
          { path: 'compare/:month', element: <ComparePage /> },
          { path: 'extensions', element: <ExtensionsPage /> },
          { path: 'settings', element: <SettingsPage /> },
          { path: 'settings/diagnostics', element: <DiagnosticsPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];

export const router = createBrowserRouter(routes);
