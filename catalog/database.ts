import type { D1Database } from '@cloudflare/workers-types';
import { readFileSync, readdirSync } from 'node:fs';
import { fromPackSites } from '../src/data/fromPack';
import type { DataPack } from '../src/data/pack';
import { serializePack } from '../src/data/pack-import';
import { sha256 } from './sample';

export async function migrate(db: D1Database) {
  await db
    .prepare(
      'CREATE TABLE IF NOT EXISTS catalog_migration (name TEXT PRIMARY KEY, digest TEXT NOT NULL) STRICT',
    )
    .run();
  const directory = new URL('./migrations/', import.meta.url);
  const files = readdirSync(directory)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  const { results } = await db
    .prepare('SELECT name, digest FROM catalog_migration ORDER BY name')
    .all<{ name: string; digest: string }>();
  if (results.length > files.length) throw new Error('Missing migration');
  for (const [i, name] of files.entries()) {
    const sql = readFileSync(new URL(name, directory), 'utf8');
    const digest = sha256(sql);
    const applied = results[i];
    if (applied) {
      if (applied.name !== name || applied.digest !== digest)
        throw new Error(`Migration changed: ${name}`);
      continue;
    }
    // D1 batch is transactional. Separate statements with a blank line.
    const statements = sql.trim().split(/;\r?\n\r?\n/);
    await db.batch([
      ...statements.map((s) => db.prepare(s)),
      db
        .prepare('INSERT INTO catalog_migration VALUES (?,?)')
        .bind(name, digest),
    ]);
  }
}

async function stage(db: D1Database, pack: DataPack, key: string) {
  if (
    await db
      .prepare('SELECT id FROM region_pack WHERE id = ?')
      .bind(key)
      .first()
  )
    return;
  const { items, buildings, recipes, ...metadata } = pack;
  const statements = [
    db
      .prepare(
        'INSERT INTO region_pack (id, region, metadata) VALUES (?, ?, ?)',
      )
      .bind(key, pack.region.id, JSON.stringify(metadata)),
    ...items.map((i) =>
      db
        .prepare(
          'INSERT INTO item (pack_id,id,name,transport,fluid_domain) VALUES (?,?,?,?,?)',
        )
        .bind(key, i.id, i.name, i.transport, i.fluidDomain ?? null),
    ),
    ...buildings.map(({ id, ...definition }) =>
      db
        .prepare(
          'INSERT INTO building_variant (pack_id,id,definition) VALUES (?,?,?)',
        )
        .bind(key, id, JSON.stringify(definition)),
    ),
  ];
  for (const recipe of recipes) {
    statements.push(
      db
        .prepare(
          `INSERT INTO recipe
      (pack_id,id,building_id,duration,probability,environment_item_id,power_fuel)
      VALUES (?,?,?,?,?,?,?)`,
        )
        .bind(
          key,
          recipe.id,
          recipe.buildingId,
          recipe.duration,
          recipe.probability ?? null,
          recipe.environmentItemId ?? null,
          Number(!!recipe.powerFuel),
        ),
    );
    for (const direction of ['inputs', 'outputs'] as const) {
      recipe[direction].forEach(({ itemId, quantity }, position) =>
        statements.push(
          db
            .prepare(
              'INSERT INTO recipe_line (pack_id,recipe_id,direction,position,item_id,quantity) VALUES (?,?,?,?,?,?)',
            )
            .bind(key, recipe.id, direction, position, itemId, quantity),
        ),
      );
    }
    recipe.tags.forEach((tag, position) =>
      statements.push(
        db
          .prepare(
            'INSERT INTO recipe_tag (pack_id,recipe_id,position,tag) VALUES (?,?,?,?)',
          )
          .bind(key, recipe.id, position, tag),
      ),
    );
  }
  await db.batch(statements);
}

export async function snapshot(db: D1Database, key: string) {
  const metadata = await db
    .prepare('SELECT metadata FROM region_pack WHERE id=?')
    .bind(key)
    .first<string>('metadata');
  if (!metadata) throw new Error('Pack not found');
  const rows = async <T>(sql: string) =>
    (await db.prepare(sql).bind(key).all<T>()).results;
  const items = await rows<{ fluid_domain: string | null }>(
    'SELECT id,name,transport,fluid_domain FROM item WHERE pack_id=?',
  );
  const buildings = await rows<{ id: string; definition: string }>(
    'SELECT id,definition FROM building_variant WHERE pack_id=?',
  );
  const recipes = await rows<{
    id: string;
    probability: number | null;
    environment_item_id: string | null;
    power_fuel: number;
  }>(
    'SELECT id,building_id AS buildingId,duration,probability,environment_item_id,power_fuel FROM recipe WHERE pack_id=?',
  );
  const lines = await rows<{
    recipe_id: string;
    direction: string;
    item_id: string;
    quantity: number;
  }>(
    'SELECT recipe_id,direction,item_id,quantity FROM recipe_line WHERE pack_id=? ORDER BY recipe_id,direction,position',
  );
  const tags = await rows<{ recipe_id: string; tag: string }>(
    'SELECT recipe_id,tag FROM recipe_tag WHERE pack_id=? ORDER BY recipe_id,position',
  );

  return serializePack({
    ...JSON.parse(metadata),
    items: items.map(({ fluid_domain, ...item }) => ({
      ...item,
      fluidDomain: fluid_domain ?? undefined,
    })),
    buildings: buildings.map(({ id, definition }) => ({
      id,
      ...JSON.parse(definition),
    })),
    recipes: recipes.map(
      ({ probability, environment_item_id, power_fuel, ...r }) => {
        const ingredients = (direction: string) =>
          lines
            .filter((l) => l.recipe_id === r.id && l.direction === direction)
            .map((l) => ({ itemId: l.item_id, quantity: l.quantity }));
        return {
          ...r,
          probability: probability ?? undefined,
          powerFuel: power_fuel ? true : undefined,
          environmentItemId: environment_item_id ?? undefined,
          inputs: ingredients('inputs'),
          outputs: ingredients('outputs'),
          tags: tags.filter((t) => t.recipe_id === r.id).map((t) => t.tag),
        };
      },
    ),
  });
}

export async function publish(db: D1Database, sources: DataPack[]) {
  if (!sources.length) throw new Error('Empty catalog');
  const packs = [];
  for (const source of sources.toSorted((a, b) =>
    a.region.id.localeCompare(b.region.id, 'en'),
  )) {
    const { dataVersion, ...payload } = source;
    if (!dataVersion || sha256(serializePack(payload)) !== dataVersion)
      throw new Error('Invalid dataVersion');
    fromPackSites(source);
    await stage(db, source, dataVersion);
    const text = await snapshot(db, dataVersion);
    if (text !== serializePack(source)) throw new Error('Snapshot mismatch');
    packs.push({
      region: source.region.id,
      dataVersion,
      sha256: sha256(text),
      text,
    });
  }

  const entries = packs.map(({ region, dataVersion, sha256 }) => ({
    region,
    dataVersion,
    sha256,
  }));
  const id = sha256(JSON.stringify(entries));
  const manifest = JSON.stringify({ id, schemaVersion: 2, packs: entries });
  // Neither retries nor rollbacks rewrite a previously published snapshot.
  const existing = await db
    .prepare('SELECT manifest FROM catalog_release WHERE id=?')
    .bind(id)
    .first<string>('manifest');
  if (existing && existing !== manifest) throw new Error('Release conflict');
  if (existing) {
    for (const pack of packs) {
      const stored = await db
        .prepare(
          'SELECT snapshot FROM release_pack WHERE release_id = ? AND region = ?',
        )
        .bind(id, pack.region)
        .first<string>('snapshot');
      if (stored !== pack.text) throw new Error('Stored snapshot mismatch');
    }
  }
  const writes = existing
    ? []
    : [
        db
          .prepare('INSERT INTO catalog_release (id,manifest) VALUES (?,?)')
          .bind(id, manifest),
        ...packs.map((p) =>
          db
            .prepare(
              'INSERT INTO release_pack (release_id,region,pack_id,snapshot) VALUES (?,?,?,?)',
            )
            .bind(id, p.region, p.dataVersion, p.text),
        ),
      ];
  await db.batch([
    ...writes,
    db
      .prepare(
        `INSERT INTO catalog_current VALUES (1,?)
    ON CONFLICT(singleton) DO UPDATE SET release_id=excluded.release_id`,
      )
      .bind(id),
  ]);
  return { id, packs };
}
