import { defineConfig, devices } from '@playwright/test';

/** CMS test: TinaCMS in local mode, which reads and writes the files on disk without TinaCloud. */
export default defineConfig({
  testDir: './tests/cms',
  outputDir: 'tests/test-results/',
  timeout: 60_000,
  expect: { timeout: 20_000 },
  forbidOnly: !!process.env.CI,
  workers: 1,
  reporter: [['list'], ['html', { outputFolder: 'tests/playwright-report', open: 'never' }]],
  use: { ...devices['Desktop Chrome'], trace: 'retain-on-failure' },
  webServer: {
    command: 'npx tinacms dev --noTelemetry',
    url: 'http://localhost:4001/admin/index.html',
    timeout: 120_000,
    // Never reuse a running server: it could belong to another checkout and write there
    reuseExistingServer: false,
    env: { TINA_CLIENT_ID: '', TINA_TOKEN: '', TINA_SEARCH_TOKEN: '' },
  },
});
