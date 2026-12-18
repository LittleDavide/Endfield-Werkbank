import type { D1Database } from '@cloudflare/workers-types';
import { readFileSync, readdirSync } from 'node:fs';
import { sha256 } from './sample';

export function migrationFiles() {
  const directory = new URL('./migrations/', import.meta.url);
  const files = readdirSync(directory)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  return files.map((name) => {
    const sql = readFileSync(new URL(name, directory), 'utf8');
    // One statement per paragraph. Semicolons within a trigger stay intact.
    return {
      name,
      digest: sha256(sql),
      statements: sql.trim().split(/(?<=;)\r?\n\r?\n/),
    };
  });
}

export async function migrate(db: D1Database) {
  const files = migrationFiles();
  await db
    .prepare(
      'CREATE TABLE IF NOT EXISTS catalog_migration (name TEXT PRIMARY KEY, digest TEXT NOT NULL) STRICT',
    )
    .run();
  const { results } = await db
    .prepare('SELECT name, digest FROM catalog_migration ORDER BY name')
    .all<{ name: string; digest: string }>();
  if (results.length > files.length) throw new Error('Missing migration');
  for (const [i, { name, digest, statements }] of files.entries()) {
    const applied = results[i];
    if (applied) {
      if (applied.name !== name || applied.digest !== digest)
        throw new Error(`Migration changed: ${name}`);
      continue;
    }
    await db.batch([
      ...statements.map((s) => db.prepare(s)),
      db
        .prepare('INSERT INTO catalog_migration VALUES (?,?)')
        .bind(name, digest),
    ]);
  }
}
