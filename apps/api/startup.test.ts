import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { publish } from './database';
import { migrate } from './migrations';
import { runtime } from './runtime';
import { samplePacks } from './pilot.fixture';
import { prepareStore } from './startup';

it('initializes the full catalog and refuses to overwrite unknown or inactive stores', async () => {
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
      ).toBe(707);
      id = (await publish(db, alternative)).id;
    } finally {
      await mf.dispose();
    }
    await expect(prepareStore(directory)).rejects.toThrow(
      'Unknown active catalog',
    );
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
