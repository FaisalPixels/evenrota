import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import './index.css';
import { direction } from './i18n';
import { router } from './routes';
import { useAppStore } from './state/store';

document.documentElement.dir = direction;
document.documentElement.lang = 'en';

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('#root element not found');

// Starts loading the saved document from IndexedDB. App.tsx shows a loading
// line until this resolves, so routes are not rendered before it does.
void useAppStore.getState().load();

createRoot(rootEl).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
