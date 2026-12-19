import { mkdirSync, writeFileSync } from 'node:fs';
import { catalog, readCatalog } from '../../packages/engine/data/catalog';
import { runtime } from './runtime';
import { prepareStore } from './startup';

const command = process.argv[2];
const container = command === 'container';
const serve = container || command === 'serve';
if (!serve && command !== 'import')
  throw new Error('Expected serve, container or import');
const directory = container ? 'state/catalog-db' : '.cache/catalog-db';
if (!container) mkdirSync('.cache', { recursive: true });
await prepareStore(directory);
const mf = runtime(
  directory,
  serve ? 8787 : 0,
  serve ? 'dist' : undefined,
  container ? { host: '0.0.0.0' } : undefined,
);
try {
  const origin = await mf.ready;
  if (serve) {
    console.log(
      `Planner and catalog: ${container ? 'http://127.0.0.1:8787/' : origin}`,
    );
    await new Promise<void>((resolve) => {
      process.once('SIGINT', () => resolve());
      process.once('SIGTERM', () => resolve());
    });
  } else {
    const data = await readCatalog((path, init) =>
      fetch(new URL(String(path), origin), init),
    );
    const directory = `.cache/catalog-snapshots/${catalog.id}`;
    mkdirSync(directory, { recursive: true });
    for (const region of ['tal-iv', 'wuling'] as const) {
      const file = `${directory}/${region}.json`;
      writeFileSync(file, data[region]);
      console.log(catalog[region], file);
    }
  }
} finally {
  await mf.dispose();
}
