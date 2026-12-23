import { defineConfig } from '@playwright/test';

/**
 * Checks the built `dist/` package. There is no webServer: each test serves the
 * files itself on a loopback port, so run `bun run build` first.
 */
export default defineConfig({
  testDir: '../e2e-offline',
  outputDir: '../test-results/offline',
  use: {
    browserName: 'chromium',
    headless: true,
    // A service worker could answer requests past the request filter.
    serviceWorkers: 'block',
    launchOptions: {
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        // Backstop: no host name resolves, so nothing can leave this machine.
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      ],
    },
  },
});
