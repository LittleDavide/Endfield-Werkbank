import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { readCatalog, verifyBackup } from '../../packages/engine/data/catalog';
import { fromPackSites } from '../../packages/engine/data/fromPack';
import type { DataPack } from '../../packages/engine/data/pack';
import {
  againstReference,
  differences,
  flatten,
  properties,
} from '../../packages/engine/data/fixtures/catalogParity';
import type { PlannerFixture } from '../../packages/engine/data/schema';
import { runtime } from './runtime';
import { prepareStore } from './startup';

const regions = ['tal-iv', 'wuling'] as const;
// Every pack in the repository, so an additional one shows up here. The test
// in apps/web/tests/bundled.test.ts holds the offline loader to the same files.
const offline = Object.values(
  import.meta.glob<DataPack>('../../data/packs/*.json', {
    eager: true,
    import: 'default',
  }),
);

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

/** The models as the pack demands them, with every exclusion spelled out. */
function expectedModels(pack: DataPack, events: boolean) {
  const names = new Map(pack.items.map(({ id, name }) => [id, name]));
  const named = (lines: DataPack['recipes'][number]['inputs']) =>
    lines.map((line) => ({ ...line, name: names.get(line.itemId) }));
  const isCurve = ({ beltShape = 'straight' }) => beltShape !== 'straight';
  const beltAliases = Object.fromEntries(
    pack.buildings.filter(isCurve).map((curve) => [
      curve.id,
      {
        typeId: pack.buildings.find(
          (straight) =>
            straight.transport === 'belt' &&
            straight.transportMedium === curve.transportMedium &&
            !isCurve(straight),
        )?.id,
        from: curve.ports.find(({ kind }) => kind === 'in')?.side,
        to: curve.ports.find(({ kind }) => kind === 'out')?.side,
      },
    ]),
  );

  const pacs = new Set(pack.sites.map(({ pac }) => pac?.buildingId));

  return pack.sites.map(({ border, pac, infrastructure, ...site }) => ({
    region: pack.region,
    dataVersion: pack.dataVersion,
    logistics: pack.logistics,
    items: pack.items,
    site: { ...site, kind: undefined, border: border.top },
    fixedEntities: pac
      ? [
          {
            id: 'hub-pac',
            typeId: pac.buildingId,
            x: pac.x,
            y: pac.y,
            rotation: pac.rotation,
          },
        ]
      : [],
    infrastructure: infrastructure.map(({ buildingId, ...entry }) => ({
      ...entry,
      typeId: buildingId,
    })),
    beltAliases,
    buildings: pack.buildings
      .filter((building) => !isCurve(building))
      .map((building) => {
        const unavailable =
          building.siteIds && !building.siteIds.includes(site.id)
            ? 'Andere Baufläche'
            : building.unavailable;
        const activated = building.ports.some(({ activation }) => activation);
        const recipes = pack.recipes.filter(
          ({ buildingId, powerFuel, tags }) =>
            !unavailable &&
            buildingId === building.id &&
            !powerFuel &&
            !(activated && tags.includes('ConsumptionChannelRecipe')) &&
            (events || !tags.some((tag) => tag.startsWith('activity:'))),
        );
        return {
          ...building,
          unavailable,
          placeable: building.placeable && !unavailable,
          depot:
            pacs.has(building.id) ||
            Boolean(building.busDock || building.fluidDepot),
          recipes: recipes.map(({ inputs, outputs, ...recipe }) => ({
            ...recipe,
            // Implied by the building that holds the recipe.
            buildingId: undefined,
            inputs: named(inputs),
            outputs: named(outputs),
          })),
        };
      }),
  }));
}

// Presentation and grouping fields, which a pack does not state in this form.
// Everything else has to arrive exactly as the pack demands it.
const derived = new Set([
  'beltShape',
  'category',
  'categoryId',
  'countAs',
  'displayOrder',
  'icon',
  'nameLanguage',
  'siteIds',
]);

function modelDeviations(
  pack: DataPack,
  models: PlannerFixture[],
  events = true,
) {
  const values = (
    list: { site: { id: string }; buildings: object[]; categories?: unknown }[],
  ) =>
    Object.fromEntries(
      list.flatMap((model) =>
        flatten(
          {
            ...model,
            categories: undefined,
            buildings: model.buildings.map((building) =>
              Object.fromEntries(
                Object.entries(building).filter(([key]) => !derived.has(key)),
              ),
            ),
          },
          `${pack.region.id} ${model.site.id}`,
        ),
      ),
    );
  return differences(values(expectedModels(pack, events)), values(models));
}

const packOf = (region: string) =>
  offline.find((pack) => pack.region.id === region)!;

it.each(regions)('derives the %s models from the pack', (region) => {
  const pack = packOf(region);
  expect(modelDeviations(pack, fromPackSites(pack))).toEqual([]);
  expect(
    modelDeviations(pack, fromPackSites(pack, { eventTags: [] }), false),
  ).toEqual([]);
});

it('reports what a single site model loses or changes', () => {
  const pack = packOf('wuling');
  const models = structuredClone(fromPackSites(pack));
  const [main] = models;
  const reactor = main.buildings.find(({ id }) => id === 'gas_reactor_1')!;
  reactor.power = 1049;
  reactor.recipes = reactor.recipes!.filter(
    ({ id }) => id !== 'gas_reactor_gas_copper_enr2_1',
  );
  delete reactor.recipes.find(
    ({ id }) => id === 'gas_reactor_gas_copper_bright_clear_1',
  )!.probability;
  main.region.id = 'tal-iv';
  main.dataVersion = 'wrong';
  main.site.border += 1;
  main.beltAliases!.belt_turn_ccw_1x1!.from = 'S';

  const recipes = 'buildings gas_reactor_1 recipes gas_reactor_gas_copper';
  expect(modelDeviations(pack, models).toSorted()).toEqual(
    [
      'beltAliases belt_turn_ccw_1x1 from',
      'buildings gas_reactor_1 power',
      `${recipes}_bright_clear_1 probability`,
      `${recipes}_enr2_1 duration`,
      `${recipes}_enr2_1 environmentItemId`,
      `${recipes}_enr2_1 id`,
      `${recipes}_enr2_1 inputs`,
      `${recipes}_enr2_1 outputs`,
      `${recipes}_enr2_1 tags`,
      'dataVersion',
      'region id',
      'site border',
    ].map((key) => `wuling wuling_protocol_core ${key}`),
  );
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
