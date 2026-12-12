import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run against the production build, with the Swiss timetable API and the map
// tiles answered from fixtures, so the tests never depend on the network. Build first: npx ng build
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  // More than two browsers at once overloads a laptop and turns slow pages into false failures.
  workers: 2,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  expect: { timeout: 10_000 },
  timeout: 60_000,
  reporter: process.env['CI'] ? 'github' : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4350',
    locale: 'en-GB',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      // Locally, use the installed Edge so no browser download is needed; CI installs Chromium.
      use: { ...devices['Desktop Chrome'], ...(process.env['CI'] ? {} : { channel: 'msedge' }) },
    },
  ],
  webServer: {
    command: 'node scripts/serve-dist.mjs dist/abfahrt/browser 4350',
    url: 'http://127.0.0.1:4350',
    reuseExistingServer: !process.env['CI'],
  },
});
