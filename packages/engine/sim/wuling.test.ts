import { expect, it } from 'vitest';
import pack from '../../../data/packs/wuling.json';
import { fromPackSites } from '../data/fromPack';
import type { PlacedEntity } from '../domain/placement';
import { belt, iron, ore, recipeId } from './fixtures';
import { createReport } from './report';
import { createSimulation, step } from './simulation';

it('produces 30 solid items per minute and reports the recipes that wait for fluid', () => {
  const [model] = fromPackSites(pack);
  const entities: PlacedEntity[] = [
    { id: 'bus', typeId: 'log_hongs_bus_source', x: 30, y: 20, rotation: 0 },
    {
      id: 'supply',
      typeId: 'unloader_1',
      x: 30,
      y: 24,
      rotation: 0,
      config: { portItems: { 'S:1': ore } },
    },
    ...[25, 26, 27].map((y) => belt(31, y)),
    {
      id: 'refinery',
      typeId: 'furnance_1',
      x: 30,
      y: 28,
      rotation: 0,
      config: { recipeId },
    },
    { id: 'mast', typeId: 'power_diffuser_1', x: 33, y: 28, rotation: 0 },
    {
      id: 'store-bus',
      typeId: 'log_hongs_bus_source',
      x: 30,
      y: 35,
      rotation: 0,
    },
    { id: 'store', typeId: 'loader_1', x: 30, y: 34, rotation: 0 },
    ...[31, 32, 33].map((y) => belt(31, y)),
    {
      id: 'bottler',
      typeId: 'filling_pd_mc_1_liquid',
      x: 35,
      y: 31,
      rotation: 0,
      config: { recipeId: 'r_liquid_filling_iron_bottle_water_default' },
    },
    {
      id: 'vaporizer',
      typeId: 'vaporizer_1',
      x: 42,
      y: 35,
      rotation: 0,
      config: { recipeId: 'r_gas_diffuser_inert_gas_environment_basic' },
    },
  ];
  const middle = step(
    createSimulation([{ model, entities }], {
      depot: { [ore]: 400, item_liquid_water: 400 },
    }),
    120_000,
  );
  const end = step(middle, 60_000);
  expect(end.depotDeposited[iron]! - middle.depotDeposited[iron]!).toBe(30);
  expect(end.sites[0]!.machines.bottler).toMatchObject({
    status: 'no-fluid',
    completedCycles: 0,
  });
  expect(end.sites[0]!.machines.vaporizer?.status).toBe('no-fluid');
  expect(
    createReport(middle, end).machines.find(({ entityIds }) =>
      entityIds.includes('bottler'),
    )?.dominant,
  ).toBe('no-fluid');
});

it('stores and accrues fluids and solids in the Wuling depot', () => {
  const [model] = fromPackSites(pack);
  const fluid = 'item_liquid_water';
  const initial = createSimulation([{ model, entities: [] }], {
    depot: { [fluid]: 10, [ore]: 5 },
    inflowPerMinute: { [fluid]: 30, [ore]: 2 },
  });
  const end = step(initial, 60_000);
  expect(end.depot).toEqual({ [ore]: 7, [fluid]: 40 });
  expect(end.depotInflow).toEqual({ [ore]: 2, [fluid]: 30 });
});

const water = 'item_liquid_water';
const bottle = 'item_iron_bottle';
const pipe = (
  x: number,
  y: number,
  from: 'N' | 'W' = 'W',
  to: 'S' | 'E' = 'E',
) => ({
  ...belt(x, y, from, to),
  id: `pipe-${x}-${y}`,
  typeId: 'pipe_straight_1x1',
});

it('runs a real bottling recipe at 30/min once both media arrive', () => {
  const [model] = fromPackSites(pack);
  const entities: PlacedEntity[] = [
    {
      id: 'pump',
      typeId: 'water_pump_1',
      x: 0,
      y: 30,
      rotation: 0,
      config: { recipeId: 'r_pump_water_basic' },
    },
    { id: 'pump-mast', typeId: 'power_diffuser_1', x: 5, y: 33, rotation: 0 },
    { id: 'mast', typeId: 'power_diffuser_1', x: 10, y: 33, rotation: 0 },
    { id: 'bus', typeId: 'log_hongs_bus_source', x: 13, y: 23, rotation: 0 },
    {
      id: 'feed',
      typeId: 'unloader_1',
      x: 13,
      y: 27,
      rotation: 0,
      config: { portItems: { 'S:1': bottle } },
    },
    ...[28, 29].map((y) => belt(14, y)),
    {
      id: 'bottler',
      typeId: 'filling_pd_mc_1_liquid',
      x: 13,
      y: 30,
      rotation: 0,
      config: { recipeId: 'r_liquid_filling_iron_bottle_water_default' },
    },
    {
      id: 'sink-bus',
      typeId: 'log_hongs_bus_source',
      x: 13,
      y: 39,
      rotation: 0,
    },
    { id: 'sink', typeId: 'loader_1', x: 13, y: 38, rotation: 0 },
    ...[34, 35, 36, 37].map((y) => belt(14, y)),
  ];
  const initial = (transport: PlacedEntity[]) =>
    createSimulation([{ model, entities: [...entities, ...transport] }], {
      depot: { [bottle]: 500 },
    });
  const dry = step(initial([]), 60_000);
  expect(dry.sites[0]!.machines.bottler).toMatchObject({
    status: 'no-fluid',
    completedCycles: 0,
  });
  const middle = step(
    initial(Array.from({ length: 10 }, (_, i) => pipe(i + 3, 31))),
    180_000,
  );
  const end = step(middle, 60_000);
  expect(
    end.sites[0]!.machines.bottler!.completedCycles -
      middle.sites[0]!.machines.bottler!.completedCycles,
  ).toBe(30);
  expect(
    createReport(middle, end).fluids.find(({ itemId }) => itemId === water)
      ?.usedPerMinute,
  ).toBe(30);
});

it('moves one unit per 500 ms per pipe field and reports a saturated pipe', () => {
  const [model] = fromPackSites(pack);
  expect(model.logistics).toMatchObject({
    pipeSecondsPerCell: 0.5,
    pipeItemsPerMinute: 120,
  });
  const initial = createSimulation(
    [
      {
        model,
        entities: [
          {
            id: 'out',
            typeId: 'udpipe_unloader_1',
            x: 20,
            y: 30,
            rotation: 0,
            config: { portItems: { 'E:1': water } },
          },
          ...Array.from({ length: 5 }, (_, i) => pipe(23 + i, 31)),
          { id: 'in', typeId: 'udpipe_loader_1', x: 28, y: 30, rotation: 0 },
        ],
      },
    ],
    { depot: { [water]: 20 } },
  );
  const first = step(initial, 2500);
  expect(first.depotDeposited[water]).toBeUndefined();
  expect(step(first, 100).depotDeposited[water]).toBe(1);
  const middle = step(first, 60_000);
  const end = step(middle, 60_000);
  expect(end.depotDeposited[water]! - middle.depotDeposited[water]!).toBe(120);
  const report = createReport(middle, end);
  expect(report.pipes).toMatchObject([{ cells: 5, itemsPerMinute: 120 }]);
  expect(report.belts).toHaveLength(0);
  expect(report.depot.find(({ itemId }) => itemId === water)).toMatchObject({
    fluid: true,
    net: { perMinute: 0 },
  });
});

it('keeps liquid and gas separate across both axes of a pipe bridge', () => {
  const [model] = fromPackSites(pack);
  const gas = 'item_gas_inert';
  const entities: PlacedEntity[] = [
    {
      id: 'water-feed',
      typeId: 'udpipe_unloader_1',
      x: 23,
      y: 29,
      rotation: 0,
      config: { portItems: { 'E:1': water } },
    },
    {
      id: 'gas-feed',
      typeId: 'udpipe_unloader_1',
      x: 29,
      y: 23,
      rotation: 90,
      config: { portItems: { 'E:1': gas } },
    },
    { id: 'bridge', typeId: 'pipe_connector', x: 30, y: 30, rotation: 0 },
    ...[26, 27, 28, 29, 31, 32, 33].map((x) => pipe(x, 30)),
    ...[26, 27, 28, 29, 31, 32, 33].map((y) => pipe(30, y, 'N', 'S')),
    {
      id: 'water-tank',
      typeId: 'liquid_storager_1',
      x: 34,
      y: 29,
      rotation: 0,
    },
    { id: 'gas-tank', typeId: 'gas_storager_1', x: 29, y: 34, rotation: 90 },
  ];
  const end = step(
    createSimulation([{ model, entities }], {
      depot: { [water]: 400, [gas]: 400 },
    }),
    60_000,
  );
  const site = end.sites[0]!;
  const stored = (id: string) =>
    site.tanks[site.topology.nodes.findIndex((node) => node.id === id)];
  expect(stored('water-tank')).toMatchObject({
    item: water,
    count: expect.any(Number),
  });
  expect(stored('gas-tank')).toMatchObject({
    item: gas,
    count: expect.any(Number),
  });
  expect(site.topology.nodes.filter(({ id }) => id === 'bridge')).toHaveLength(
    2,
  );
});

it.each([
  [undefined, undefined, 120],
  [water, undefined, 120],
  ['item_gas_inert', undefined, 0],
  [undefined, 30, 30],
  [water, 30, 30],
] as const)(
  'applies pipe admission filter %s and limit %s',
  (itemId, limit, expected) => {
    const [model] = fromPackSites(pack);
    const entities: PlacedEntity[] = [
      {
        id: 'out',
        typeId: 'udpipe_unloader_1',
        x: 20,
        y: 30,
        rotation: 0,
        config: { portItems: { 'E:1': water } },
      },
      pipe(23, 31),
      {
        id: 'control',
        typeId: 'pipe_admission',
        x: 24,
        y: 31,
        rotation: 270,
        config: {
          portItems: itemId ? { 'S:0': itemId } : undefined,
          portLimits: limit ? { 'S:0': limit } : undefined,
        },
      },
      pipe(25, 31),
      { id: 'in', typeId: 'udpipe_loader_1', x: 26, y: 30, rotation: 0 },
    ];
    const warm = step(
      createSimulation([{ model, entities }], { depot: { [water]: 50 } }),
      60_000,
    );
    const end = step(warm, 60_000);
    expect(
      (end.depotDeposited[water] ?? 0) - (warm.depotDeposited[water] ?? 0),
    ).toBe(expected);
  },
);

it.each([
  [undefined, undefined, 30],
  [ore, undefined, 30],
  [iron, undefined, 0],
  [undefined, 12, 12],
  [ore, 12, 12],
  [ore, 60, 30],
] as const)(
  'applies belt admission filter %s and limit %s',
  (itemId, limit, expected) => {
    const [model] = fromPackSites(pack);
    const entities: PlacedEntity[] = [
      {
        id: 'feed-bus',
        typeId: 'log_hongs_bus_source',
        x: 30,
        y: 20,
        rotation: 0,
      },
      {
        id: 'feed',
        typeId: 'unloader_1',
        x: 30,
        y: 24,
        rotation: 0,
        config: { portItems: { 'S:1': ore } },
      },
      ...[25, 26, 28, 29, 30, 31, 32, 33].map((y) => belt(31, y)),
      {
        id: 'controller',
        typeId: 'log_admission',
        x: 31,
        y: 27,
        rotation: 0,
        config: {
          portItems: itemId ? { 'S:0': itemId } : undefined,
          portLimits: limit !== undefined ? { 'S:0': limit } : undefined,
        },
      },
      { id: 'sink', typeId: 'loader_1', x: 30, y: 34, rotation: 0 },
      {
        id: 'sink-bus',
        typeId: 'log_hongs_bus_source',
        x: 30,
        y: 35,
        rotation: 0,
      },
    ];
    const warm = step(
      createSimulation([{ model, entities }], { depot: { [ore]: 150 } }),
      60_000,
    );
    const end = step(warm, 60_000);
    expect(
      (end.depotDeposited[ore] ?? 0) - (warm.depotDeposited[ore] ?? 0),
    ).toBe(expected);
  },
);

it('keeps both products of a rotated Crucible on their assigned pipe routes', () => {
  const [model] = fromPackSites(pack);
  const low = 'item_liquid_xiranite_lowpoly';
  const high = 'item_liquid_xiranite_poly';
  const entities: PlacedEntity[] = [
    {
      id: 'crucible',
      typeId: 'mix_pool_1',
      x: 30,
      y: 30,
      rotation: 90,
      config: {
        recipeId:
          'r_chrono_mix_pool_xiranite_waste_liquids_from_liquid_xiranite_and_wastewater_basic',
        prefillInputsOnStart: true,
        portItems: { 'E:1': high, 'E:3': low },
      },
    },
    { id: 'mast', typeId: 'power_diffuser_1', x: 28, y: 31, rotation: 0 },
    pipe(31, 35, 'N', 'S'),
    pipe(31, 36, 'N', 'S'),
    pipe(33, 35, 'N', 'E'),
    pipe(34, 35),
    pipe(35, 35, 'W', 'S'),
    {
      id: 'left-tank',
      typeId: 'liquid_storager_1',
      x: 30,
      y: 37,
      rotation: 90,
    },
    {
      id: 'right-tank',
      typeId: 'liquid_storager_1',
      x: 34,
      y: 36,
      rotation: 90,
    },
  ];
  const site = step(createSimulation([{ model, entities }]), 60_000).sites[0]!;
  expect(site.machines.crucible?.completedCycles).toBeGreaterThan(0);
  const tank = (id: string) =>
    site.tanks[site.topology.nodes.findIndex((node) => node.id === id)];
  expect(tank('left-tank')).toMatchObject({ item: low });
  expect(tank('left-tank')?.count).toBeGreaterThan(0);
  expect(tank('right-tank')).toMatchObject({ item: high });
  expect(tank('right-tank')?.count).toBeGreaterThan(0);
});

it.each([
  { fluid: water, tankType: 'liquid_storager_1' },
  { fluid: 'item_gas_inert', tankType: 'gas_storager_1' },
])(
  'moves $fluid through a paired conduit without disrupting other depot outlets',
  expectPairedConduitFlow,
);

function expectPairedConduitFlow({
  fluid,
  tankType,
}: {
  fluid: string;
  tankType: string;
}) {
  const [model] = fromPackSites(pack);
  const acid = 'item_liquid_acid';
  const entities: PlacedEntity[] = [
    {
      id: 'external',
      typeId: 'udpipe_unloader_1',
      x: 20,
      y: 30,
      rotation: 0,
      config: { portItems: { 'E:1': fluid }, portLimits: { 'E:1': 30 } },
    },
    pipe(23, 31),
    {
      id: 'in',
      typeId: 'udpipe_loader_1',
      x: 24,
      y: 30,
      rotation: 0,
      config: { conduitOutletId: 'out' },
    },
    // Even an old depot setting on the linked outlet must not choose its fluid.
    {
      id: 'out',
      typeId: 'udpipe_unloader_1',
      x: 40,
      y: 30,
      rotation: 0,
      config: { portItems: { 'E:1': acid }, portLimits: { 'E:1': 30 } },
    },
    pipe(43, 31),
    {
      id: 'paired-tank',
      typeId: tankType,
      x: 44,
      y: 30,
      rotation: 0,
    },
    {
      id: 'unlinked',
      typeId: 'udpipe_unloader_1',
      x: 50,
      y: 36,
      rotation: 0,
      config: { portItems: { 'E:1': acid }, portLimits: { 'E:1': 30 } },
    },
    pipe(53, 37),
    {
      id: 'depot-tank',
      typeId: 'liquid_storager_1',
      x: 54,
      y: 36,
      rotation: 0,
    },
  ];
  const state = step(
    createSimulation([{ model, entities }], {
      depot: { [fluid]: 200, [acid]: 200 },
    }),
    60_000,
  );
  const site = state.sites[0]!;
  const tank = (id: string) =>
    site.tanks[site.topology.nodes.findIndex((node) => node.id === id)];
  expect(tank('paired-tank')).toMatchObject({ item: fluid });
  expect(tank('paired-tank')?.count).toBeGreaterThan(25);
  expect(tank('depot-tank')).toMatchObject({ item: acid });
  expect(tank('depot-tank')?.count).toBeGreaterThan(25);
  expect(state.depotDeposited[fluid] ?? 0).toBe(0);
  expect(site.portItems.in?.['W:1']).toBeGreaterThan(25);
  expect(site.portItems.out?.['E:1']).toBeGreaterThan(25);
}
