import { defineConfig, devices } from '@playwright/test';

const CI = !!process.env.CI;

/**
 * End-to-end tests run against a production build: the bundled API/sync
 * server on :8300 and `vite preview` on :3300, which proxies /api and /ws.
 * Postgres (5435) and Redis (6381) come from `npm run db:up` locally or
 * service containers in CI.
 */
export default defineConfig({
  testDir: './e2e',
  // The static demo has its own config (playwright.demo.config.ts).
  testIgnore: ['demo/**'],
  fullyParallel: false,
  workers: 1,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: 'http://localhost:3300',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, ...(CI ? {} : { channel: 'chrome' }) },
    },
  ],
  webServer: [
    {
      command: 'npm run build -w @corkloom/server && npm run start -w @corkloom/server',
      url: 'http://localhost:8300/api/health',
      reuseExistingServer: !CI,
      timeout: 120_000,
      env: { SEED_DEMO: 'true', RATE_LIMIT_AUTH: '500', LOG_LEVEL: 'warn' },
    },
    {
      command: 'npm run build -w @corkloom/web && npm run preview -w @corkloom/web',
      url: 'http://localhost:3300',
      reuseExistingServer: !CI,
      timeout: 120_000,
    },
  ],
});
