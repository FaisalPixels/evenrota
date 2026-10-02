import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: { format: 'es' },
  // Pre-bundling rewrites the solver's module and breaks how it finds its .wasm file.
  optimizeDeps: { exclude: ['@rota/highs-wasm'] },
  test: { environment: 'jsdom', setupFiles: ['./test/setup.ts'], include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'] },
});
