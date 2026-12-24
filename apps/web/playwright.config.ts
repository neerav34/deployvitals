import { defineConfig, devices } from '@playwright/test';

export const E2E_DB_URL = process.env.E2E_DATABASE_URL ?? 'postgres://localhost:5432/deployvitals_e2e';
export const BASE_URL = 'http://localhost:3100';
export const E2E_SITE_KEY = 'dv_e2etest000000000000000';
const PORT = 3100;

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.ts',
  timeout: 30_000,
  use: {
    baseURL: `http://localhost:${PORT}`,
    ...devices['Desktop Chrome'],
    // Headless Chromium says "HeadlessChrome" in its UA, which the collector drops as a bot (tested separately).
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  projects: [{ name: 'chromium' }],
  webServer: {
    // Production build, so the test exercises what gets deployed.
    command: `npm run build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/demo`,
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
    env: {
      DATABASE_URL: E2E_DB_URL,
      DEMO_SITE_KEY: E2E_SITE_KEY,
      DEMO_RELEASE: 'e2e-release',
      BETTER_AUTH_URL: `http://localhost:${PORT}`,
      BETTER_AUTH_SECRET: 'e2e-only-secret-not-used-anywhere-else-0123456789', // test value, not a real secret
    },
  },
});
