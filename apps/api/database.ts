import type { D1Database } from '@cloudflare/workers-types';
import { fromPackSites } from '../../packages/engine/data/fromPack';
import type { DataPack } from '../../packages/engine/data/pack';
import { serializePack } from './import/pack-import';
import { digest } from '../../packages/engine/data/digest';
import { catalog, pilot } from '../../packages/engine/data/catalog';

// One atomic, restartable batch per region. A row in region_pack therefore
// means all its children committed. JSON arrays keep each insert at two
// bindings, independent of the number of items, recipe lines or tags.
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
      .prepare('INSERT INTO region_pack (id,region,metadata) VALUES (?,?,?)')
      .bind(key, pack.region.id, JSON.stringify(metadata)),
  ];

  function insert(table: string, columns: string[], rows: unknown[][]) {
    // Only static identifiers supplied below enter SQL. All source data is bound.
    const fields = columns.map((_, i) => `json_extract(value,'$[${i}]')`);
    const sql = `INSERT INTO ${table} (pack_id,${columns.join(',')})
      SELECT ?,${fields.join(',')} FROM json_each(?)`;
    for (let i = 0; i < rows.length; i += 200) {
      statements.push(
        db.prepare(sql).bind(key, JSON.stringify(rows.slice(i, i + 200))),
      );
    }
  }

  insert(
    'item',
    ['id', 'name', 'transport', 'fluid_domain'],
    items.map((i) => [i.id, i.name, i.transport, i.fluidDomain ?? null]),
  );
  insert(
    'building_variant',
    ['id', 'definition'],
    buildings.map(({ id, ...definition }) => [id, JSON.stringify(definition)]),
  );
  insert(
    'recipe',
    [
      'id',
      'building_id',
      'duration',
      'probability',
      'environment_item_id',
      'power_fuel',
    ],
    recipes.map((r) => [
      r.id,
      r.buildingId,
      r.duration,
      r.probability ?? null,
      r.environmentItemId ?? null,
      Number(!!r.powerFuel),
    ]),
  );
  const directions = ['inputs', 'outputs'] as const;
  insert(
    'recipe_line',
    ['recipe_id', 'direction', 'position', 'item_id', 'quantity'],
    recipes.flatMap((r) =>
      directions.flatMap((d) =>
        r[d].map(({ itemId, quantity }, i) => [r.id, d, i, itemId, quantity]),
      ),
    ),
  );
  insert(
    'recipe_tag',
    ['recipe_id', 'position', 'tag'],
    recipes.flatMap((r) => r.tags.map((tag, i) => [r.id, i, tag])),
  );
  // Fail before writing if a future pack outgrows this transaction budget.
  if (statements.length > 20)
    throw new Error('Region exceeds catalog batch budget');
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

  const byRecipe = <T extends { recipe_id: string }>(rows: T[]) => {
    const groups = new Map<string, T[]>();
    for (const row of rows) {
      const group = groups.get(row.recipe_id);
      if (group) group.push(row);
      else groups.set(row.recipe_id, [row]);
    }
    return groups;
  };
  const recipeLines = byRecipe(lines);
  const recipeTags = byRecipe(tags);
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
          (recipeLines.get(r.id) ?? [])
            .filter((l) => l.direction === direction)
            .map((l) => ({ itemId: l.item_id, quantity: l.quantity }));
        return {
          ...r,
          probability: probability ?? undefined,
          powerFuel: power_fuel ? true : undefined,
          environmentItemId: environment_item_id ?? undefined,
          inputs: ingredients('inputs'),
          outputs: ingredients('outputs'),
          tags: (recipeTags.get(r.id) ?? []).map((t) => t.tag),
        };
      },
    ),
  });
}

export async function publish(
  db: D1Database,
  sources: DataPack[],
  mode: 'publish' | 'initialize' | 'upgrade' = 'publish',
) {
  if (!sources.length) throw new Error('Empty catalog');
  if (mode === 'initialize') {
    // A failed restore may have committed either complete region, never a
    // partial one. Only resume the very same input in an unpublished store.
    if (sources.length !== 2) throw new Error('Expected both regions');
    const used = await db
      .prepare(
        `SELECT 1 WHERE EXISTS (SELECT 1 FROM region_pack WHERE id NOT IN (?,?))
      OR EXISTS (SELECT 1 FROM catalog_release) OR EXISTS (SELECT 1 FROM catalog_current)`,
      )
      .bind(sources[0]!.dataVersion, sources[1]!.dataVersion)
      .first();
    if (used) throw new Error('Expected an empty catalog');
  } else if (mode === 'upgrade') {
    const active = await db
      .prepare('SELECT release_id FROM catalog_current WHERE singleton=1')
      .first('release_id');
    if (active !== pilot.id) throw new Error('Expected the published pilot');
  }
  const packs = [];
  for (const source of sources.toSorted((a, b) =>
    a.region.id.localeCompare(b.region.id, 'en'),
  )) {
    const { dataVersion, ...payload } = source;
    if (!dataVersion || (await digest(serializePack(payload))) !== dataVersion)
      throw new Error('Invalid dataVersion');
    fromPackSites(source);
    const text = serializePack(source);
    packs.push({
      source,
      region: source.region.id,
      dataVersion,
      sha256: await digest(text),
      text,
    });
  }

  const entries = packs.map(({ region, dataVersion, sha256 }) => ({
    region,
    dataVersion,
    sha256,
  }));
  const id = await digest(JSON.stringify(entries));
  const manifest = JSON.stringify({ id, schemaVersion: 2, packs: entries });
  if (mode !== 'publish') {
    const expected = mode === 'initialize' && id === pilot.id ? pilot : catalog;
    if (id !== expected.id || (await digest(manifest)) !== expected.current)
      throw new Error('Unapproved catalog release');
  }
  for (const { source, dataVersion, text } of packs) {
    await stage(db, source, dataVersion);
    if ((await snapshot(db, dataVersion)) !== text)
      throw new Error('Snapshot mismatch');
  }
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
    // A lost race must roll back the snapshots as well as the pointer.
    // A missing or changed predecessor violates release_id NOT NULL.
    mode === 'upgrade'
      ? db
          .prepare(
            `INSERT INTO catalog_current(singleton,release_id)
             VALUES(1, CASE WHEN (SELECT release_id FROM catalog_current WHERE singleton=1)=? THEN ? END)
             ON CONFLICT(singleton) DO UPDATE SET release_id=excluded.release_id`,
          )
          .bind(pilot.id, id)
      : db
          .prepare(
            mode === 'initialize'
              ? 'INSERT INTO catalog_current VALUES (1,?)'
              : `INSERT INTO catalog_current VALUES (1,?)
    ON CONFLICT(singleton) DO UPDATE SET release_id=excluded.release_id`,
          )
          .bind(id),
  ]);
  return {
    id,
    packs: packs.map(({ region, dataVersion, sha256, text }) => ({
      region,
      dataVersion,
      sha256,
      text,
    })),
  };
}
