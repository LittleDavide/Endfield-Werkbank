import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { fromPackSites } from '../../packages/engine/data/fromPack';
import { serializePack } from './import/pack-import';
import { recipeOutcomes } from '../../packages/engine/domain/recipes';
import { publish } from './database';
import { migrate } from './migrations';
import { runtime } from './runtime';
import { sha256 } from './sources';
import { samplePacks } from './pilot.fixture';

it('migrates local D1 and serves the exact v2 exports alongside static files after restart', async () => {
  mkdirSync('.cache', { recursive: true });
  const dir = mkdtempSync('.cache/catalog-test-');
  const assets = join(dir, 'dist');
  mkdirSync(assets);
  writeFileSync(join(assets, 'index.html'), 'planner');
  const start = () => runtime(join(dir, 'db'), 0, assets);
  let mf = start();
  const request = async (path: string, method = 'GET') =>
    fetch(new URL(path, await mf.ready), { method });
  const current = '/api/catalog/current';
  try {
    const db = await mf.getD1Database('DB');
    await migrate(db);
    expect((await request(current)).status).toBe(503);
    const sources = samplePacks();
    const release = await publish(db, sources);
    const first = await request(current);
    expect(first.headers.get('Cache-Control')).toBe('no-store');
    const manifest = await first.text();
    expect(JSON.parse(manifest)).toEqual({
      id: release.id,
      schemaVersion: 2,
      packs: release.packs.map(({ region, dataVersion, sha256 }) => ({
        region,
        dataVersion,
        sha256,
      })),
    });
    // A new process must not have to seed the DB again.
    await mf.dispose();
    mf = start();
    const reopened = await mf.getD1Database('DB');
    await migrate(reopened);
    expect(await (await request('/')).text()).toBe('planner');
    expect(await (await request(current)).text()).toBe(manifest);
    expect(await publish(reopened, sources.toReversed())).toEqual(release);
    expect(
      await reopened
        .prepare('SELECT count(*) AS n FROM catalog_release')
        .first('n'),
    ).toBe(1);
    await expect(
      reopened.prepare("UPDATE release_pack SET snapshot='{}'").run(),
    ).rejects.toThrow(/Immutable snapshot/);
    await expect(
      reopened.prepare('DELETE FROM catalog_release').run(),
    ).rejects.toThrow(/Immutable manifest/);
    const base = `/api/catalog/releases/${release.id}/packs/`;
    for (const pack of sources) {
      const response = await request(base + pack.region.id);
      expect(response.headers.get('Cache-Control')).toContain('immutable');
      const text = await response.text();
      expect(text).toBe(serializePack(pack));
      expect(sha256(text)).toBe(
        release.packs.find((p) => p.region === pack.region.id)?.sha256,
      );
    }
    for (const path of [
      base + 'unknown',
      base.replace(release.id, '0'.repeat(64)) + 'tal-iv',
      base + 'wuling%2Fother',
      '/api/plans',
    ]) {
      const result = await request(path);
      expect(result.status).toBe(404);
      expect(await result.json()).toEqual({ error: 'not_found' });
    }
    for (const path of [current, base + 'wuling']) {
      const result = await request(path, 'POST');
      expect(result.status).toBe(405);
      expect(result.headers.get('Allow')).toBe('GET');
    }
    const tal = sources.find((p) => p.region.id === 'tal-iv')!;
    await expect(
      reopened
        .prepare(
          "UPDATE recipe_line SET item_id='item_gas_acid' WHERE pack_id=?",
        )
        .bind(tal.dataVersion)
        .run(),
    ).rejects.toThrow(/FOREIGN KEY/);
    // A partial publication rolls back as a unit and keeps the old pointer.
    await expect(publish(reopened, [tal, tal])).rejects.toThrow(/UNIQUE/);
    expect(await (await request(current)).text()).toBe(manifest);
    expect(
      await reopened
        .prepare('SELECT count(*) AS n FROM catalog_release')
        .first('n'),
    ).toBe(1);
    // A different release must leave old links readable. Invalid re-imports cannot activate it.
    await publish(reopened, [tal]);
    const second = await (await request(current)).text();
    expect(second).not.toBe(manifest);
    await reopened
      .prepare('UPDATE recipe_line SET quantity=quantity+1 WHERE pack_id<>?')
      .bind(tal.dataVersion)
      .run();
    await expect(publish(reopened, sources)).rejects.toThrow(
      'Snapshot mismatch',
    );
    expect(await (await request(current)).text()).toBe(second);
    expect(await (await request(base + 'wuling')).text()).toBe(
      serializePack(sources.find((p) => p.region.id === 'wuling')),
    );
    // Recovery from the versioned inputs on a second empty D1 instance.
    await mf.dispose();
    mf = runtime(join(dir, 'restore'));
    const restored = await mf.getD1Database('DB');
    await migrate(restored);
    expect(await publish(restored, samplePacks())).toEqual(release);
    expect(await (await request(current)).text()).toBe(manifest);
  } finally {
    await mf.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);

it('exercises both event groups, exclusive outcomes, activation and two-product recipes', () => {
  const wuling = samplePacks().find((pack) => pack.region.id === 'wuling')!;
  const [model] = fromPackSites(wuling);
  const [disabled] = fromPackSites(wuling, { eventTags: [] });
  const building = (id: string) => model.buildings.find((b) => b.id === id)!;
  const reactor = building('gas_reactor_1');
  const chance = reactor.recipes!.find((r) => r.probability)!;
  expect(recipeOutcomes(chance, reactor)?.map((r) => r.probability)).toEqual([
    0.5, 0.5,
  ]);
  expect(
    reactor.recipes!.some((r) => r.environmentItemId === 'item_gas_acid'),
  ).toBe(true);
  expect(building('dismantler_1').recipes![0]!.outputs).toHaveLength(2);
  const transmuter = building('transmuter_1_gastrans');
  expect(
    transmuter.ports.find((p) => p.activation)?.activation?.perMinute,
  ).toBe(6);
  expect(transmuter.recipes).toHaveLength(1);
  const events = wuling.recipes.filter((r) =>
    r.tags.some((t) => t.startsWith('activity:')),
  );
  expect(new Set(events.flatMap((r) => r.tags)).size).toBe(2);
  for (const event of events) {
    expect(
      building(event.buildingId).recipes?.some((r) => r.id === event.id),
    ).toBe(true);
    expect(
      disabled.buildings.some((b) => b.recipes?.some((r) => r.id === event.id)),
    ).toBe(false);
  }
});
