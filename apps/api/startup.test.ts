import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { publish } from './database';
import { migrate } from './migrations';
import { runtime } from './runtime';
import { samplePacks } from './sample';
import { prepareStore } from './startup';

it('initializes once and preserves a different active release on subsequent starts', async () => {
  mkdirSync('.cache', { recursive: true });
  const root = mkdtempSync('.cache/startup-');
  const directory = join(root, 'store');
  try {
    await prepareStore(directory);
    let mf = runtime(directory);
    const alternative = samplePacks().slice(0, 1);
    let id;
    try {
      const db = await mf.getD1Database('DB');
      expect(
        await db.prepare('SELECT count(*) AS n FROM recipe').first('n'),
      ).toBe(13);
      id = (await publish(db, alternative)).id;
    } finally {
      await mf.dispose();
    }
    await prepareStore(directory);
    mf = runtime(directory);
    try {
      const current = await fetch(
        new URL('/api/catalog/current', await mf.ready),
      );
      expect(await current.json()).toMatchObject({ id });
    } finally {
      await mf.dispose();
    }
    const incomplete = join(root, 'incomplete');
    mf = runtime(incomplete);
    try {
      await migrate(await mf.getD1Database('DB'));
    } finally {
      await mf.dispose();
    }
    await expect(prepareStore(incomplete)).rejects.toThrow('no active release');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);
