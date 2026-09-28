import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    // The core package is TypeScript source shared with the iOS app, so it must
    // stay unbundled for both apps to compile the same files.
    exclude: ['@rota/core'],
  },
  server: { port: 5173 },
});
