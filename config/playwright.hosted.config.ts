import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '../e2e',
  testMatch: 'shared-plans.shared.ts',
  use: {
    baseURL: 'http://127.0.0.1:8789',
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    },
  },
  webServer: {
    command: 'node --import tsx apps/api/hosted-test-server.ts',
    cwd: new URL('..', import.meta.url).pathname,
    url: 'http://127.0.0.1:8789/api/plans',
    timeout: 60_000,
  },
});
