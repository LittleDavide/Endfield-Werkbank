import type { D1Database } from '@cloudflare/workers-types';
import { verifyBackup } from '../../packages/engine/data/catalog';
import { publish } from './database';
import { packSchema } from '../../packages/engine/data/pack';

// Separate operator entry point. No fetch handler, DDL, credentials or remote target.
export async function seed(
  db: D1Database,
  backup: string,
  mode: 'initialize' | 'upgrade' = 'initialize',
  expectedRelease?: string,
) {
  const data = await verifyBackup(backup);
  if (expectedRelease && JSON.parse(data.current).id !== expectedRelease)
    throw new Error('Unexpected backup release');
  const packs = [data['tal-iv'], data.wuling].map((text) =>
    packSchema.parse(JSON.parse(text)),
  );
  const { id } = await publish(db, packs, mode);
  return id;
}
