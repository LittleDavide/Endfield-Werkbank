import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { normalizePath } from 'vite';
import { defineConfig } from 'vitest/config';

const localDirectories = ['work', '.tools', 'unity', 'builds', 'videos'];

export default defineConfig({
  root: 'apps/web',
  build: { outDir: '../../dist', emptyOutDir: true },
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    entries: ['index.html'],
  },
  server: {
    fs: {
      allow: [
        'apps/web',
        'packages/engine',
        'data/packs',
        'data/planning',
        'data/names',
        'reference/game',
        'node_modules',
      ].map((path) => fileURLToPath(new URL('./' + path, import.meta.url))),
    },
    watch: {
      ignored: localDirectories.map((directory) =>
        normalizePath(
          fileURLToPath(new URL(`./${directory}`, import.meta.url)),
        ),
      ),
    },
  },
  test: {
    root: fileURLToPath(new URL('.', import.meta.url)),
    include: [
      'apps/**/*.test.ts',
      'packages/**/*.test.ts',
      'scripts/ci-cosmetic.test.mjs',
      'scripts/ci-plan.test.mjs',
      'scripts/factory-proposal.cli.test.ts',
      'scripts/reference-cases.test.mjs',
      'scripts/release-licenses.test.mjs',
      'scripts/turbo-tasks.test.mjs',
    ],
  },
});
