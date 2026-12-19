import { mkdirSync, writeFileSync } from 'node:fs';
import { publish } from './database';
import { migrate } from './migrations';
import { runtime } from './runtime';
import { samplePacks } from './sample';
import { prepareStore } from './startup';

const command = process.argv[2];
const container = command === 'container';
const serve = container || command === 'serve';
if (!serve && command !== 'import')
  throw new Error('Expected serve, container or import');
const directory = container ? 'state/catalog-db' : '.cache/catalog-db';
if (container) await prepareStore(directory);
const mf = runtime(
  directory,
  serve ? 8787 : 0,
  serve ? 'dist' : undefined,
  container ? { host: '0.0.0.0' } : undefined,
);
try {
  const db = await mf.getD1Database('DB');
  if (!container) await migrate(db);
  if (serve) {
    const origin = await mf.ready;
    console.log(
      `Planner and catalog: ${container ? 'http://127.0.0.1:8787/' : origin}`,
    );
    await new Promise<void>((resolve) => {
      process.once('SIGINT', () => resolve());
      process.once('SIGTERM', () => resolve());
    });
  } else {
    const { id, packs } = await publish(db, samplePacks());
    const directory = `.cache/catalog-snapshots/${id}`;
    mkdirSync(directory, { recursive: true });
    for (const pack of packs) {
      const file = `${directory}/${pack.region}.json`;
      writeFileSync(file, pack.text);
      console.log(pack.sha256, file);
    }
  }
} finally {
  await mf.dispose();
}
