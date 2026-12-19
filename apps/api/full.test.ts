import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  capture,
  catalog,
  pilot,
  verifyBackup,
} from '../../packages/engine/data/catalog';
import { packSchema } from '../../packages/engine/data/pack';
import { publish } from './database';
import { migrate } from './migrations';
import { samplePacks } from './pilot.fixture';
import { runtime } from './runtime';
import { seed } from './seed';
import { sourcePacks } from './sources';
import { prepareStore } from './startup';

it('keeps the pilot live through an interrupted upgrade, resumes and preserves the old URLs', async () => {
  mkdirSync('.cache', { recursive: true });
  const root = mkdtempSync('.cache/upgrade-');
  const start = () => runtime(root);
  let mf = start();
  const get: typeof fetch = async (path, init) =>
    fetch(new URL(String(path), await mf.ready), init);
  try {
    const db = await mf.getD1Database('DB');
    await migrate(db);
    await publish(db, samplePacks(), 'initialize');
    const original = await capture(get, pilot);
    const sources = sourcePacks();
    await db
      .prepare(
        `CREATE TRIGGER interrupt BEFORE INSERT ON recipe_line
      WHEN (SELECT region FROM region_pack WHERE id=NEW.pack_id)='wuling'
      BEGIN SELECT RAISE(ABORT,'interrupt'); END`,
      )
      .run();
    await expect(publish(db, sources, 'upgrade')).rejects.toThrow('interrupt');
    expect(await capture(get, pilot)).toBe(original);
    expect(
      (await get('/api/catalog/releases/' + catalog.id + '/packs/tal-iv'))
        .status,
    ).toBe(404);
    expect(
      await db.prepare('SELECT count(*) AS n FROM region_pack').first('n'),
    ).toBe(3);
    await db.prepare('DROP TRIGGER interrupt').run();
    await mf.dispose();
    await prepareStore(root);
    await prepareStore(root);
    mf = start();
    const full = await capture(get);
    const data = await verifyBackup(full);
    const old = await verifyBackup(original);
    for (const region of ['tal-iv', 'wuling'] as const) {
      expect(Buffer.from(data[region])).toEqual(
        readFileSync('data/packs/' + region + '.json'),
      );
      expect(
        await (
          await get('/api/catalog/releases/' + pilot.id + '/packs/' + region)
        ).text(),
      ).toBe(old[region]);
    }
    await expect(
      verifyBackup(JSON.stringify({ ...data, wuling: old.wuling })),
    ).rejects.toThrow('hash mismatch');
    await mf.dispose();
    mf = runtime(join(root, 'recovery'));
    const recovery = await mf.getD1Database('DB');
    await migrate(recovery);
    expect(await seed(recovery, original)).toBe(pilot.id);
    expect(await seed(recovery, full, 'upgrade')).toBe(catalog.id);
    expect(await capture(get)).toBe(full);
    await expect(seed(recovery, full, 'upgrade')).rejects.toThrow(
      'Expected the published pilot',
    );
  } finally {
    await mf.dispose();
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);

it('preserves regional data, event variants, ordered ports and the Equiragen cycle', () => {
  const counts = sourcePacks().map((p) => ({
    region: p.region.id,
    items: p.items.length,
    buildings: p.buildings.length,
    ports: p.buildings.flatMap((b) => b.ports).length,
    sites: p.sites.length,
    recipes: p.recipes.length,
    lines: p.recipes.flatMap((r) => [...r.inputs, ...r.outputs]).length,
    tags: p.recipes.flatMap((r) => r.tags).length,
    events: p.recipes.filter((r) =>
      r.tags.some((t) => t.startsWith('activity:')),
    ).length,
  }));
  expect(counts).toEqual([
    {
      region: 'tal-iv',
      items: 251,
      buildings: 33,
      ports: 187,
      sites: 4,
      recipes: 231,
      lines: 567,
      tags: 154,
      events: 17,
    },
    {
      region: 'wuling',
      items: 270,
      buildings: 95,
      ports: 343,
      sites: 7,
      recipes: 476,
      lines: 1064,
      tags: 456,
      events: 21,
    },
  ]);
  const { recipes } = packSchema.parse(
    JSON.parse(readFileSync('data/packs/wuling.json', 'utf8')),
  );
  const fill = recipes.find(
    (r) => r.id === 'filling_copperjar_gas_xiranite_enr_heng_1',
  )!;
  const separate = recipes.find(
    (r) => r.id === 'dismantler_copperjar_xiranite_enr_heng_1',
  )!;
  expect(fill.outputs).toEqual([
    { itemId: 'item_gasjar_copper_gas_xiranite_enr_heng', quantity: 1 },
  ]);
  expect(separate.inputs).toEqual(fill.outputs);
  expect(separate.outputs).toEqual([
    { itemId: 'item_copper_jar', quantity: 1 },
    { itemId: 'item_gas_xiranite_enr_heng', quantity: 1 },
  ]);
  expect(fill.inputs).toEqual(separate.outputs);
  expect([fill.duration, separate.duration]).toEqual([2, 2]);
});
