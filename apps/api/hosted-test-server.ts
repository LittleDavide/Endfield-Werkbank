import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hostedWorkerModule } from './hosted-build';
import { runtime } from './runtime';
import { prepareStore } from './startup';

const folder = mkdtempSync(join(tmpdir(), 'endfield-hosted-'));
try {
  const directory = join(folder, 'd1');
  await prepareStore(directory);
  const mf = runtime(directory, 8789, 'dist', {
    contents: hostedWorkerModule(),
  });
  try {
    await mf.ready;
    console.log('Hosted Planner test server ready');
    await new Promise<void>((resolve) => {
      process.once('SIGTERM', () => resolve());
      process.once('SIGINT', () => resolve());
    });
  } finally {
    await mf.dispose();
  }
} finally {
  rmSync(folder, { recursive: true, force: true });
}
