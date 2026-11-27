import { defineConfig, devices } from '@playwright/test';

/**
 * Browser smoke tests. Runs against the Vite dev server with every backend call
 * stubbed per-test via page.route, so no API server is required. Uses the
 * locally installed Chrome (channel: 'chrome') instead of downloaded browsers.
 */
const PORT = 5180;
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  // The dev server compiles lazy route chunks on first request; router
  // navigations run in a transition, so the URL can update seconds before the
  // new page (and header) render on a cold cache. Allow for that.
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    channel: 'chrome',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'mobile',
      use: {
        channel: 'chrome',
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 3,
      },
    },
  ],
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    // Keep the run hermetic: API calls go to the same origin (where page.route
    // stubs them) and Google Sign-In (an external script) is not rendered.
    env: { VITE_API_BASE_URL: '', VITE_GOOGLE_CLIENT_ID: '' },
  },
});
