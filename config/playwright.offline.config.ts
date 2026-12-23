import { defineConfig } from '@playwright/test';

/**
 * Checks the built `dist/` package. There is no webServer: each test serves the
 * files itself on a loopback port, which is also the browser's only proxy.
 * Run `bun run build` first.
 */
export default defineConfig({
  testDir: '../e2e-offline',
  outputDir: '../test-results/offline',
  use: {
    browserName: 'chromium',
    headless: true,
    launchOptions: {
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        // Backstop behind the proxy set per test: no host name resolves.
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      ],
    },
  },
});
