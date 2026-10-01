import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import './index.css';
import { schedulePrewarm } from './engine/prewarm';
import { direction } from './i18n';
import { router } from './routes';
import { useAppStore } from './state/store';

// English first: 'ltr' everywhere, with logical CSS only. The `?dir=rtl`
// query parameter is a TEST HOOK for the Arabic phase (plan 015): it forces
// right-to-left direction so E2E can smoke-test the layout before any
// Arabic text exists.
if (new URLSearchParams(location.search).get('dir') === 'rtl') {
  document.documentElement.dir = 'rtl';
} else {
  document.documentElement.dir = direction;
}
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

// Pre-warm the engine (plan 018c finding 17): spawn the worker and load the
// solver's WebAssembly soon after the first render, while the network is
// there, so the first Generate also works offline. Never blocks the page.
schedulePrewarm();
