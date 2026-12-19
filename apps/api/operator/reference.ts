import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate, migrationFiles } from '../migrations';
import { runtime } from '../runtime';
import { catalogSchema } from './worker';

// Derive the final CREATE statements after all reviewed ALTERs on an
// isolated reference D1. Never learn the expected schema from the target.
export async function referenceSchema(files = migrationFiles()) {
  const directory = mkdtempSync(join(tmpdir(), 'catalog-schema-'));
  const mf = runtime(directory);
  try {
    const db = await mf.getD1Database('DB');
    await migrate(db, files);
    return await catalogSchema(db);
  } finally {
    await mf.dispose();
    rmSync(directory, { recursive: true, force: true });
  }
}
