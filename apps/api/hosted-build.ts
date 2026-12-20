import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';

export function hostedWorkerModule() {
  const [output] = buildSync({
    entryPoints: [fileURLToPath(new URL('./hosted.ts', import.meta.url))],
    bundle: true,
    format: 'esm',
    target: 'es2023',
    legalComments: 'eof',
    write: false,
  }).outputFiles;
  return output!.text;
}
