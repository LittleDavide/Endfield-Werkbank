import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { beforeAll, describe, expect, it } from 'vitest';
import { readCatalog, verifyBackup } from '../../packages/engine/data/catalog';
import { fromPackSites } from '../../packages/engine/data/fromPack';
import type { DataPack } from '../../packages/engine/data/pack';
import type { BuildingDefinition } from '../../packages/engine/data/schema';
import { modelReference, reference } from './catalogParity.fixture';
import { runtime } from './runtime';
import { prepareStore } from './startup';

const regions = ['tal-iv', 'wuling'] as const;
// Globbed like apps/web/bundled.ts, so an additional pack shows up here too.
const offline = Object.values(
  import.meta.glob<DataPack>('../../data/packs/*.json', {
    eager: true,
    import: 'default',
  }),
);

type Catalogued = { region: { id: string } } & Record<
  'sites' | 'buildings' | 'items' | 'recipes',
  readonly { id: string }[]
>;

/** One value per region, entry and property, so that a deviation names all three. */
function properties(packs: Catalogued[]) {
  return Object.fromEntries<unknown>([
    ['regions', packs.map(({ region }) => region.id)],
    ...packs.flatMap((pack) =>
      (['sites', 'buildings', 'items', 'recipes'] as const).flatMap(
        (kind): [string, unknown][] => {
          const key = `${pack.region.id} ${kind}`;
          return [
            [`${key} count`, pack[kind].length],
            [`${key} ids`, pack[kind].map(({ id }) => id)],
            ...pack[kind].flatMap((entry) =>
              Object.entries(entry).map(
                ([property, value]): [string, unknown] => [
                  `${key} ${entry.id} ${property}`,
                  value,
                ],
              ),
            ),
          ];
        },
      ),
    ),
  ]);
}

function differences(
  expected: Record<string, unknown>,
  actual: Record<string, unknown>,
  keys = Object.keys({ ...expected, ...actual }),
) {
  return keys.filter((key) => !isDeepStrictEqual(expected[key], actual[key]));
}

const againstReference = (packs: DataPack[]) =>
  differences(reference, properties(packs), Object.keys(reference));

/** Reads the checked local catalog from a new store in an empty directory. */
async function readLocal() {
  mkdirSync('.cache', { recursive: true });
  const root = mkdtempSync('.cache/parity-');
  try {
    await prepareStore(join(root, 'db'));
    const mf = runtime(join(root, 'db'));
    try {
      return await readCatalog(async (path, init) =>
        fetch(new URL(String(path), await mf.ready), init),
      );
    } finally {
      await mf.dispose();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

it('holds the reference values offline', () => {
  expect(againstReference(offline)).toEqual([]);
});

// Apart from the rest: a pack the store rejects must not hide what differs.
describe('local reader', () => {
  let responses: Awaited<ReturnType<typeof readLocal>>;
  let local: DataPack[];

  beforeAll(async () => {
    responses = await readLocal();
    const manifest: { packs: { region: (typeof regions)[number] }[] } =
      JSON.parse(responses.current);
    local = manifest.packs.map(({ region }) => JSON.parse(responses[region]));
  }, 60000);

  it('holds the reference values', () => {
    expect(againstReference(local)).toEqual([]);
  });

  it('serves the offline packs unchanged', () => {
    expect(differences(properties(offline), properties(local))).toEqual([]);
    // Also covers what has no ID, such as categories and logistics.
    expect(local).toEqual(offline);
    for (const region of regions)
      expect(responses[region]).toBe(
        readFileSync(`data/packs/${region}.json`, 'utf8'),
      );
  });

  it('separates byte integrity from semantic deviations', async () => {
    const compact = JSON.stringify(JSON.parse(responses.wuling));
    await expect(
      verifyBackup(JSON.stringify({ ...responses, wuling: compact })),
    ).rejects.toThrow('hash mismatch: wuling');
    expect(
      againstReference([
        JSON.parse(responses['tal-iv']),
        JSON.parse(compact) as DataPack,
      ]),
    ).toEqual([]);
  });
});

const line = ({ itemId, quantity }: { itemId: string; quantity: number }) => ({
  itemId,
  quantity,
});

const recipesOf = (buildings: BuildingDefinition[]) =>
  buildings.flatMap(({ id: buildingId, recipes = [] }) =>
    recipes.map((recipe) => ({
      ...recipe,
      buildingId,
      inputs: recipe.inputs.map(line),
      outputs: recipe.outputs.map(line),
    })),
  );

// What the model takes over from a pack entry without changing it.
const takenOver =
  /^\S+ (items|recipes) \S+ |^\S+ (sites|buildings) \S+ (name|width|height|ports|pipeLimit)$/;

it.each(regions)('derives the %s model from the same entries', (region) => {
  const pack = offline.find((candidate) => candidate.region.id === region)!;
  const models = fromPackSites(pack);
  const packed = properties([pack]);
  const ids = (entries: readonly { id: string }[]) =>
    entries.map(({ id }) => id).toSorted();

  expect(ids(models.map(({ site }) => site))).toEqual(ids(pack.sites));
  for (const { site, items = [], buildings, beltAliases = {} } of models) {
    const model = properties([
      {
        region: pack.region,
        sites: [site],
        items,
        buildings,
        recipes: recipesOf(buildings),
      },
    ]);
    const shared = Object.keys(model).filter((key) => takenOver.test(key));
    expect(differences(packed, model, shared)).toEqual([]);
    expect(ids(items)).toEqual(ids(pack.items));
    // Curved transport pieces only live on as aliases of the straight ones.
    expect([...ids(buildings), ...Object.keys(beltAliases)].toSorted()).toEqual(
      ids(pack.buildings),
    );
  }

  for (const { id, siteIds } of pack.buildings)
    if (siteIds)
      expect(
        ids(
          models
            .filter((m) => m.buildings.find((b) => b.id === id)?.placeable)
            .map(({ site }) => site),
        ),
        `${region} buildings ${id} siteIds`,
      ).toEqual(siteIds.toSorted());

  const modelled = new Set(
    models.flatMap(({ buildings }) => ids(recipesOf(buildings))),
  );
  const omitted = pack.recipes.filter(({ id }) => !modelled.has(id));
  expect({
    recipes: modelled.size,
    omittedFrom: [
      ...new Set(omitted.map(({ buildingId }) => buildingId)),
    ].toSorted(),
  }).toEqual(modelReference[region]);
});

it('names region, entry and property of a moved port on a copy', () => {
  const copy = structuredClone(offline);
  // Same counts, one inlet moved to the free cell next to it.
  copy
    .find(({ region }) => region.id === 'wuling')!
    .buildings.find(({ id }) => id === 'transmuter_1_gastrans')!
    .ports.find(({ side, index }) => side === 'W' && index === 3)!.index = 2;
  const moved = ['wuling buildings transmuter_1_gastrans ports'];
  expect(differences(properties(offline), properties(copy))).toEqual(moved);
  expect(againstReference(copy)).toEqual(moved);
});

it('reports a missing site and an additional pack', () => {
  const [tal, wuling] = offline as [DataPack, DataPack];
  expect(
    againstReference([{ ...tal, sites: tal.sites.slice(1) }, wuling]),
  ).toEqual([
    'tal-iv sites count',
    'tal-iv sites ids',
    'tal-iv sites valley4_infra_outpost kind',
  ]);
  expect(
    againstReference([
      ...offline,
      { ...wuling, region: { id: 'test', name: 'Test' } },
    ]),
  ).toEqual(['regions']);
});
