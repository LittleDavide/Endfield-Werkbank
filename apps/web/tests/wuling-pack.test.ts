import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import talIv from '../../../data/packs/tal-iv.json';
import overrides from '../../../data/overrides/wuling.json';
import wuling from '../../../data/packs/wuling.json';
import { fromPackSites } from '../../../packages/engine/data/fromPack';
import { packSchema } from '../../../packages/engine/data/pack';
import { applyOverrides, serializePack } from '../../api/import/pack-import';
import {
  createPlan,
  planSite,
  readPlan,
  updatePlanSite,
  updatePlanDepot,
} from '../../../packages/engine/data/plan';
import { createEditor } from '../editor/editor';
import { locatePort } from '../../../packages/engine/domain/ports';
import { calculateFactory } from '../../../packages/engine/sim/calculator';

it.each([
  ['tal-iv', talIv],
  ['wuling', wuling],
] as const)(
  'reproduces the checked-in %s package deterministically',
  (id, raw) => {
    const bytes = readFileSync(
      new URL(`../../../data/packs/${id}.json`, import.meta.url),
    );
    const reordered = {
      ...raw,
      sites: raw.sites.toReversed(),
      items: raw.items.toReversed(),
      recipes: raw.recipes.toReversed(),
    };
    expect(serializePack(raw)).toBe(bytes.toString('utf8'));
    expect(serializePack(reordered)).toBe(bytes.toString('utf8'));
    expect(raw.dataVersion).toBe(
      createHash('sha256')
        .update(serializePack({ ...raw, dataVersion: undefined }))
        .digest('hex'),
    );
  },
);

it('rebuilds the Wuling pack from its catalog without the canister additions', () => {
  const original = packSchema.parse(wuling);
  const items = new Set(overrides.additionalItems.map((item) => item.id));
  const recipes = new Set(
    overrides.additionalRecipes.map((recipe) => recipe.id),
  );
  expect(items.size).toBe(4);
  expect(recipes.size).toBe(8);
  const base = {
    ...original,
    items: original.items.filter((item) => !items.has(item.id)),
    recipes: original.recipes.filter((recipe) => !recipes.has(recipe.id)),
  };
  expect(serializePack(applyOverrides(base, overrides))).toBe(
    serializePack(original),
  );
});

it('imports the HC Wuling Battery fuel recipe for both regions', () => {
  for (const raw of [talIv, wuling]) {
    const { recipes } = packSchema.parse(raw);
    expect(
      recipes.find(({ id }) => id === 'r_power_gen_battery_6'),
    ).toMatchObject({
      buildingId: 'power_sta_1',
      duration: 40,
      inputs: [{ itemId: 'item_proc_battery_6', quantity: 1 }],
      powerFuel: true,
    });
  }
});

it('imports the Wuling gas disposal recipe and its compatible pipe input', () => {
  const { buildings, recipes } = packSchema.parse(wuling);
  const cleaner = buildings.find(({ id }) => id === 'liquid_cleaner_1')!;
  expect(cleaner.ports).toEqual([
    { side: 'W', index: 1, kind: 'in', medium: 'pipe' },
  ]);
  expect(
    recipes.find(
      ({ id }) =>
        id === 'r_chrono_wastewater_treatment_void_turbid_lucidolite_gas_basic',
    ),
  ).toMatchObject({
    buildingId: cleaner.id,
    duration: 2,
    inputs: [{ itemId: 'item_gas_copper_bright_turbid', quantity: 1 }],
    outputs: [],
  });
});

it('uses the German outpost names without changing Wuling site IDs', () => {
  const sites = fromPackSites(wuling).map(({ site }) => site);
  expect(sites).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: 'stm_hongs_3',
        name: 'Xiranfluss-Wolkensäer-Station',
      }),
      expect.objectContaining({
        id: 'wuling_tianwangping_aid',
        name: 'Baustelle auf den Himmelskönigebenen',
      }),
      expect.objectContaining({
        id: 'wuling_heart_repair_station',
        name: 'Kardiologische Sanierungsstation',
      }),
    ]),
  );
});

it('imports the source dimensions, borders, PACs and separately positioned farm infrastructure', () => {
  const { sites } = packSchema.parse(wuling);
  expect(sites).toHaveLength(7);
  for (const [id, core, ring] of [
    ['wuling_protocol_core', 80, 10],
    ['wuling_heart_repair_station', 50, 10],
    ['wuling_tianwangping_aid', 50, 10],
    ['stm_hongs_3', 50, 10],
    ['wuling_old_dam_construction_site', 65, 10],
    ['wuling_agricultural_land', 44, 20],
    ['wuling_yuanyuan_zhuang', 38, 20],
  ] as const) {
    const site = sites.find((entry) => entry.id === id)!;
    expect(site).toMatchObject({
      width: core + ring * 2,
      height: core + ring * 2,
      border: { top: ring, right: ring, bottom: ring, left: ring },
    });
    if (ring === 20) {
      expect(site.pac).toBeUndefined();
      expect(
        site.infrastructure.some(
          ({ buildingId }) => buildingId === 'int_system_farm_terminal',
        ),
      ).toBe(true);
    } else {
      expect(site.pac).toMatchObject({ x: ring, y: ring, rotation: 0 });
    }
  }
});

it('keeps source dimensions, pipe directions and regional placement eligibility', () => {
  const [tal] = fromPackSites(talIv);
  const [main, ...sites] = fromPackSites(wuling);
  const buildings = new Map(
    main.buildings.map((building) => [building.id, building]),
  );
  expect(buildings.get('vaporizer_1')).toMatchObject({
    width: 3,
    height: 3,
    placeable: true,
    ports: [{ side: 'W', index: 1, kind: 'in', medium: 'pipe' }],
  });
  expect(buildings.get('filling_pd_mc_1_liquid')).toMatchObject({
    width: 6,
    height: 4,
    placeable: true,
  });
  expect(
    buildings
      .get('filling_pd_mc_1_liquid')!
      .ports.filter(({ medium }) => medium === 'pipe'),
  ).toEqual([{ side: 'W', index: 2, kind: 'in', medium: 'pipe' }]);
  expect(buildings.get('shaper_1_gas')?.placeable).toBe(true);
  for (const id of ['dumper_1', 'miner_4'])
    expect(buildings.get(id)?.placeable).toBe(false);
  expect(tal.buildings.find(({ id }) => id === 'vaporizer_1')?.placeable).toBe(
    false,
  );
  const farm = sites.find(
    ({ site }) => site.id === 'wuling_agricultural_land',
  )!;
  const village = sites.find(
    ({ site }) => site.id === 'wuling_yuanyuan_zhuang',
  )!;
  expect(farm.fixedEntities).toEqual([]);
  expect(village.fixedEntities).toEqual([]);
  expect(
    village.buildings.filter(
      ({ placeable, categoryId }) => placeable && categoryId === 'agriculture',
    ).length,
  ).toBeGreaterThan(
    farm.buildings.filter(
      ({ placeable, categoryId }) => placeable && categoryId === 'agriculture',
    ).length,
  );
});

it('adds Wuling with current start layouts while preserving Tal IV and independent depot settings', () => {
  const [main, ...talSites] = fromPackSites(talIv);
  const wulingSites = fromPackSites(wuling);
  const old = updatePlanDepot(createPlan(main, talSites), main.region.id, {
    initialStock: { ore: 40 },
    inflowPerMinute: {},
    cap: 200,
  });
  const migrated = readPlan(old, main, [...talSites, ...wulingSites]);
  expect(migrated.schemaVersion).toBe(2);
  expect(migrated.regions[0]).toEqual(old.regions[0]);
  expect(migrated.regions[1]).toMatchObject({
    id: 'wuling',
    sites: expect.any(Array),
  });
  for (const site of wulingSites)
    expect(planSite(migrated, site).entities).toEqual(site.fixedEntities);
  const saved = updatePlanDepot(migrated, 'wuling', {
    initialStock: { ore: 17 },
    inflowPerMinute: { ore: 2.5 },
    cap: 300,
  });
  expect(saved.regions.map(({ depot }) => depot?.initialStock.ore)).toEqual([
    40, 17,
  ]);
});

it('requires an in-core Wuling bus segment to connect to a placed source', () => {
  const [main] = fromPackSites(wuling);
  const editor = createEditor(main).getState;
  const place = (typeId: string, x: number, y: number) =>
    editor().execute({ kind: 'place', typeId, cell: { x, y }, rotation: 0 });
  expect(place('log_hongs_bus', 34, 30)).toBe(false);
  expect(place('log_hongs_bus_source', 3, 30)).toBe(false);
  expect(place('log_hongs_bus_source', 30, 30)).toBe(true);
  expect(place('log_hongs_bus', 34, 30)).toBe(true);
  expect(place('unloader_1', 34, 38)).toBe(true);
  editor().selectAt({ x: 31, y: 31 });
  expect(editor().execute({ kind: 'delete-selection' })).toBe(false);
  expect(editor().blockedPlacement?.kind).toBe('depot-bus-dependent');
  expect(editor().getIssues().size).toBe(0);
});

it('keeps belts disconnected from pipe-only inputs', () => {
  const [main] = fromPackSites(wuling);
  const editor = createEditor(main).getState;
  expect(
    editor().execute({
      kind: 'place',
      typeId: 'vaporizer_1',
      cell: { x: 30, y: 30 },
      rotation: 0,
    }),
  ).toBe(true);
  const route = [
    { x: 27, y: 31 },
    { x: 30, y: 31 },
  ];
  expect(editor().previewBelt(route).at(-1)?.result.kind).toBe('missing-port');
  expect(editor().execute({ kind: 'draw-belt', waypoints: route })).toBe(false);
});

it('proposes only the six factory sites and preserves a saved agricultural layout', () => {
  const [main, ...others] = fromPackSites(wuling);
  const farm = others.find(
    ({ site }) => site.id === 'wuling_agricultural_land',
  )!;
  const saved = updatePlanSite(createPlan(main, others), farm, [
    { id: 'saved-machine', typeId: 'furnance_1', x: 25, y: 25, rotation: 0 },
  ]);
  const proposal = calculateFactory(saved, [main, ...others], {
    regionId: 'wuling',
    lockedSiteIds: [],
    goals: [
      {
        id: 'stock',
        kind: 'stock',
        itemId: main.items![0]!.id,
        amount: 1,
        priority: 1,
      },
    ],
  });
  expect(proposal.sites.map(({ id }) => id).sort()).toEqual([
    'stm_hongs_3',
    'wuling_heart_repair_station',
    'wuling_old_dam_construction_site',
    'wuling_protocol_core',
    'wuling_tianwangping_aid',
    'wuling_yuanyuan_zhuang',
  ]);
  expect(planSite(proposal.plan, farm)).toEqual(planSite(saved, farm));
});

it.each([
  'liquid_purifier_1',
  'liquid_purifier_1_gas',
  'transmuter_1_gastrans',
  'transmuter_1_liquidtrans',
  'transmuter_2_gastrans',
  'transmuter_2_solidtrans',
])('preserves %s port geometry and media in all four rotations', (typeId) => {
  const [main] = fromPackSites(wuling);
  const building = packSchema
    .parse(wuling)
    .buildings.find(({ id }) => id === typeId)!;
  const { width, height } = building;
  expect(width).toBe(height);

  for (const rotation of [0, 90, 180, 270] as const) {
    const editor = createEditor(main).getState;
    expect(
      editor().execute({
        kind: 'place',
        typeId,
        cell: { x: 34, y: 34 },
        rotation,
      }),
    ).toBe(true);
    const entity = editor().layout.entities.find(
      (entry) => entry.typeId === typeId,
    )!;
    const inspected = editor().inspectPorts(entity);
    expect(inspected).toHaveLength(building.ports.length);

    for (const [index, sourcePort] of building.ports.entries()) {
      const offset = sourcePort.index + 0.5;
      // Pack indices follow the perimeter clockwise from each side's first corner.
      const base = {
        N: { x: offset, y: 0, dx: 0, dy: -1 },
        E: { x: width, y: offset, dx: 1, dy: 0 },
        S: { x: width - offset, y: height, dx: 0, dy: 1 },
        W: { x: 0, y: height - offset, dx: -1, dy: 0 },
      };
      let { x, y, dx, dy } = base[sourcePort.side];
      for (let turn = 0; turn < rotation / 90; turn++) {
        [x, y, dx, dy] = [height - y, x, -dy || 0, dx];
      }
      const port = inspected[index]!;
      expect(port.kind).toBe(sourcePort.kind);
      expect(port.medium).toBe(sourcePort.medium);
      expect(port.fluidDomain).toBe(sourcePort.fluidDomain);
      const expectedLocation = { point: { x, y }, outward: { x: dx, y: dy } };
      expect(locatePort(port, building, 0)).toEqual(expectedLocation);
      expect(locatePort(sourcePort, building, rotation)).toEqual(
        expectedLocation,
      );
    }
  }
});
