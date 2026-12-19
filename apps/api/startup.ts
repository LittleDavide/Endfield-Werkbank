import { existsSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { capture, catalog, pilot } from '../../packages/engine/data/catalog';
import { publish } from './database';
import { migrate } from './migrations';
import { runtime } from './runtime';
import { sourcePacks } from './sources';

// Prepare a new store privately. A crash during either staging batch must
// never leave an incomplete catalog at the serving path.
export async function prepareStore(directory: string) {
  const fresh = !existsSync(directory);
  const path = fresh ? mkdtempSync(directory + '-') : directory;
  try {
    const mf = runtime(path);
    try {
      const db = await mf.getD1Database('DB');
      await migrate(db);
      const active = await db
        .prepare('SELECT release_id FROM catalog_current WHERE singleton=1')
        .first('release_id');
      const origin = await mf.ready;
      const get: typeof fetch = (url, init) =>
        fetch(new URL(String(url), origin), init);
      if (fresh) {
        await publish(db, sourcePacks(), 'initialize');
      } else if (active === pilot.id) {
        await capture(get, pilot);
        await publish(db, sourcePacks(), 'upgrade');
      } else if (!active) {
        throw new Error(
          'Existing catalog has no active release. Inspect the volume before recovery.',
        );
      } else if (active !== catalog.id) {
        throw new Error(
          'Unknown active catalog. Check the application and volume versions.',
        );
      }
      await capture(get);
    } finally {
      await mf.dispose();
    }
    if (fresh) renameSync(path, directory);
  } catch (error) {
    if (fresh) rmSync(path, { recursive: true, force: true });
    throw error;
  }
}
