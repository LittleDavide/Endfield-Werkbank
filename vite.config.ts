import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { normalizePath } from 'vite';
import { defineConfig } from 'vitest/config';

const localDirectories = ['work', '.tools', 'unity', 'builds', 'videos'];

export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    entries: ['index.html'],
  },
  server: {
    watch: {
      ignored: localDirectories.map((directory) =>
        normalizePath(
          fileURLToPath(new URL(`./${directory}`, import.meta.url)),
        ),
      ),
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'catalog/**/*.test.ts'],
  },
});
