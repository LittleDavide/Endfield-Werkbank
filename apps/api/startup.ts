import { existsSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { capture } from './backup';
import { publish } from './database';
import { migrate } from './migrations';
import { runtime } from './runtime';
import { samplePacks } from './sample';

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
      if (fresh) {
        await publish(db, samplePacks(), 'initialize');
        const origin = await mf.ready;
        await capture((url, init) => fetch(new URL(String(url), origin), init));
      } else if (
        !(await db.prepare('SELECT release_id FROM catalog_current').first())
      ) {
        throw new Error(
          'Existing catalog has no active release. Inspect the volume before recovery.',
        );
      }
    } finally {
      await mf.dispose();
    }
    if (fresh) renameSync(path, directory);
  } catch (error) {
    if (fresh) rmSync(path, { recursive: true, force: true });
    throw error;
  }
}
