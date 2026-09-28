import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  webServer: {
    command: 'npm run build && npm run preview',
    port: 4173,
    // Never test a stranger's server: fail loudly if port 4173 is already in
    // use (another checkout, a forgotten `npm run preview`).
    reuseExistingServer: false,
    timeout: 180_000,
  },
  use: {
    baseURL: 'http://localhost:4173',
  },
  // This product targets Apple users first, so WebKit matters as much as Chromium.
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
