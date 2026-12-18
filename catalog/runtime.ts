import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Miniflare } from 'miniflare';
import ts from 'typescript';

export function runtime(directory: string, port = 0, assets?: string) {
  const source = readFileSync(new URL('./worker.ts', import.meta.url), 'utf8');
  const contents = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2023,
    },
  }).outputText;
  return new Miniflare({
    host: '127.0.0.1',
    port,
    cf: false,
    telemetry: { enabled: false },
    enableDevRegistry: false,
    logRequests: false,
    resourcePersistencePath: resolve(directory),
    workers: [
      {
        config: {
          name: 'catalog',
          compatibilityDate: '2026-06-01',
          manifest: {
            mainModule: 'worker.js',
            modules: { 'worker.js': { type: 'esm', contents } },
          },
          env: { DB: { type: 'd1', id: 'catalog' } },
          assets: assets
            ? {
                directory: resolve(assets),
                hasUserWorker: true,
                runWorkerFirst: ['/api/*'],
              }
            : undefined,
        },
      },
    ],
  });
}
