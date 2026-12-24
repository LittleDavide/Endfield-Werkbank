import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

// Playwright kills the test server, so the server cannot clean up after itself.
// It gets a temporary folder of its own, which the runner removes on exit.
// Test workers load this file again and inherit the folder without owning it.
let temporary = process.env.HOSTED_TEST_TEMP;
if (!temporary) {
  const owned = mkdtempSync(join(tmpdir(), 'endfield-hosted-run-'));
  process.env.HOSTED_TEST_TEMP = temporary = owned;
  process.once('exit', () =>
    rmSync(owned, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100,
    }),
  );
}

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
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { TMPDIR: temporary, TEMP: temporary, TMP: temporary },
    url: 'http://127.0.0.1:8789/api/plans',
    timeout: 60_000,
  },
});
