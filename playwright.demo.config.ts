import { defineConfig, devices } from '@playwright/test';

const CI = !!process.env.CI;

/**
 * Smoke tests for the static GitHub Pages demo: the VITE_DEMO=1 build served
 * by `vite preview` under the Pages base path, with no API server at all.
 */
export default defineConfig({
  testDir: './e2e/demo',
  fullyParallel: false,
  workers: 1,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: CI ? [['github'], ['html', { open: 'never', outputFolder: 'playwright-report-demo' }]] : [['list']],
  outputDir: 'test-results-demo',
  use: {
    baseURL: 'http://localhost:3301',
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
  webServer: {
    command: 'npm run build:demo -w @corkloom/web && npm run preview:demo -w @corkloom/web',
    url: 'http://localhost:3301/realtime-collab-board/',
    reuseExistingServer: !CI,
    timeout: 120_000,
  },
});
