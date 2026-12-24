import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import limitData from '../../data/modeler-build-limits.json';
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
  const fixed = new Set([
    ...pacs,
    ...pack.sites.flatMap(({ infrastructure }) =>
      infrastructure.map(({ buildingId }) => buildingId),
    ),
  ]);
  const logistics = pack.categories.find(
    ({ countAs }) => countAs === 'logistics',
  )?.id;
  const pipeLogistics = pack.buildings.find(
    ({ transport, transportMedium }) =>
      transport === 'splitter' && transportMedium === 'pipe',
  )?.category;
  const byDisplayOrder = (
    a: { displayOrder: number },
    b: { displayOrder: number },
  ) => a.displayOrder - b.displayOrder;
  // The first model is the one callers treat as the main site.
  const sites = pack.sites.toSorted(
    (a, b) => Number(b.kind === 'main') - Number(a.kind === 'main'),
  );

  const limits = (
    limitData as Record<
      string,
      { region: object; sites: Record<string, object> }
    >
  )[pack.region.id];

  return sites.map(({ border, pac, infrastructure, ...site }, order) => ({
    buildLimits: limits && {
      order,
      site: limits.sites[site.id] ?? {},
      region: limits.region,
    },
    categories: pack.categories.toSorted(byDisplayOrder).map((category) => ({
      ...category,
      displayOrder: undefined,
    })),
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
      .toSorted(byDisplayOrder)
      .map((building) => {
        // A farm area takes its own buildings, transport and power only.
        const onFarm =
          site.factoryPlanning === false &&
          !building.siteIds &&
          building.placeable &&
          !building.unavailable &&
          !building.transport &&
          !building.powerRange;
        const unavailable =
          building.siteIds && !building.siteIds.includes(site.id)
            ? 'Andere Baufläche'
            : onFarm
              ? 'Keine Fabrikfläche'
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
          categoryId:
            building.transport !== 'belt'
              ? building.category
              : building.transportMedium === 'pipe'
                ? (pipeLogistics ?? building.category)
                : logistics,
          countAs: fixed.has(building.id)
            ? 'infrastructure'
            : building.busDock || building.busRole
              ? 'logistics'
              : undefined,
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

// Fields the model drops, and the icon, which is presentation only. Everything
// else, list order included, has to arrive exactly as the pack demands it.
const ignored = new Set([
  'beltShape',
  'category',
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
  const values = (list: { site: { id: string }; buildings: object[] }[]) =>
    Object.fromEntries<unknown>([
      // In order: the main site comes first and no site appears twice.
      [`${pack.region.id} sites`, list.map(({ site }) => site.id)],
      ...list.flatMap((model) =>
        flatten(
          {
            ...model,
            buildings: model.buildings.map((building) =>
              Object.fromEntries(
                Object.entries(building).filter(([key]) => !ignored.has(key)),
              ),
            ),
          },
          `${pack.region.id} ${model.site.id}`,
        ),
      ),
    ]);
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

/** Fresh Wuling models to alter, with their main site and its gas reactor. */
function wulingCopy() {
  const pack = packOf('wuling');
  const models = structuredClone(fromPackSites(pack));
  const main = models[0]!;
  const reactor = main.buildings.find(({ id }) => id === 'gas_reactor_1')!;
  return { pack, models, main, reactor };
}
const site = 'wuling wuling_protocol_core';

it('reports what a single site model loses or changes', () => {
  const { pack, models, main, reactor } = wulingCopy();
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
  reactor.countAs = 'infrastructure';
  reactor.categoryId = 'hidden';
  main.categories.find(({ id }) => id === 'agriculture')!.countAs = 'logistics';

  const recipes = 'buildings gas_reactor_1 recipes gas_reactor_gas_copper';
  expect(modelDeviations(pack, models).toSorted()).toEqual(
    [
      'beltAliases belt_turn_ccw_1x1 from',
      'buildings gas_reactor_1 categoryId',
      'buildings gas_reactor_1 countAs',
      'buildings gas_reactor_1 power',
      `${recipes}_bright_clear_1 probability`,
      `${recipes}_enr2_1 duration`,
      `${recipes}_enr2_1 environmentItemId`,
      `${recipes}_enr2_1 id`,
      `${recipes}_enr2_1 inputs`,
      `${recipes}_enr2_1 outputs`,
      `${recipes}_enr2_1 tags`,
      'buildings gas_reactor_1 recipes ids',
      'categories agriculture countAs',
      'dataVersion',
      'region id',
      'site border',
    ].map((key) => `${site} ${key}`),
  );
});

it.each<[string, (copy: ReturnType<typeof wulingCopy>) => void, string]>([
  [
    'a repeated recipe',
    ({ reactor }) =>
      reactor.recipes!.push(
        reactor.recipes!.find(
          ({ id }) => id === 'gas_reactor_gas_copper_enr2_1',
        )!,
      ),
    `${site} buildings gas_reactor_1 recipes ids`,
  ],
  [
    'a repeated building',
    ({ main, reactor }) => main.buildings.push(reactor),
    `${site} buildings ids`,
  ],
  ['a repeated site', ({ models, main }) => models.push(main), 'wuling sites'],
  [
    'categories out of order',
    ({ main }) => main.categories.reverse(),
    `${site} categories ids`,
  ],
  [
    'buildings out of order',
    ({ main }) => main.buildings.reverse(),
    `${site} buildings ids`,
  ],
  [
    'a sub-site in front of the main site',
    ({ models, main }) => models.splice(0, 2, models[1]!, main),
    'wuling sites',
  ],
])('reports %s', (_name, change, key) => {
  const copy = wulingCopy();
  change(copy);
  expect(modelDeviations(copy.pack, copy.models)).toEqual([key]);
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
