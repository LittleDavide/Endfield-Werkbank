import { mkdirSync, writeFileSync } from 'node:fs';
import { publish } from './database';
import { migrate } from './migrations';
import { runtime } from './runtime';
import { samplePacks } from './sample';

const command = process.argv[2];
if (command !== 'serve' && command !== 'import')
  throw new Error('Expected serve or import');
const serve = command === 'serve';
const mf = runtime(
  '.cache/catalog-db',
  serve ? 8787 : 0,
  serve ? 'dist' : undefined,
);
try {
  const db = await mf.getD1Database('DB');
  await migrate(db);
  if (serve) {
    console.log(`Planner and catalog: ${await mf.ready}`);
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
