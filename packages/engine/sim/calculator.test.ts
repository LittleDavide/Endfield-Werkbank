import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';
import talIv from '../../../data/packs/tal-iv.json';
import data from '../../../data/packs/wuling.json';
import { fromPackSites } from '../data/fromPack';
import { createPlan, planSite, updatePlanDepot } from '../data/plan';
import { buildProductionModule } from './calculatorLayout';
import { calculateFactory, type FactoryDetailItems } from './calculator';

const [main, ...otherSites] = fromPackSites(data);
const fixtures = [main, ...otherSites];
const ore = 'item_iron_ore';
const ferrium = 'item_iron_nugget';
const goal = {
  id: 'ferrium',
  kind: 'sale',
  itemId: ferrium,
  siteId: main.site.id,
  amount: 30,
  priority: 1,
} as const;

function plan(inflowPerMinute: Record<string, number>) {
  return updatePlanDepot(createPlan(main, otherSites), main.region.id, {
    initialStock: {},
    inflowPerMinute,
    cap: 100_000,
  });
}

it.each([
  [23.999999999999996, 24],
  [12.5, 12.5],
])(
  'removes only numeric noise from generated belt limits (%f/min)',
  (rate, expected) => {
    const draft = buildProductionModule(
      main,
      { entities: [...(main.fixedEntities ?? [])], routes: [] },
      main.buildings.find(({ id }) => id === 'furnance_1')!,
      'r_furnace_iron_nugget_from_iron_ore_basic',
      [
        {
          kind: 'in',
          medium: 'belt',
          itemId: ore,
          perMinute: rate,
          limitInput: true,
        },
        { kind: 'out', medium: 'belt', itemId: ferrium, perMinute: rate },
      ],
      { keepExisting: false, demandSized: true },
    );
    expect(
      draft?.entities.flatMap(({ config }) =>
        Object.values(config?.portLimits ?? {}),
      ),
    ).toEqual([expected]);
  },
);

it('suggests a connected, powered Wuling line and verifies individual path loads and surplus', () => {
  const source = plan({ [ore]: 30 });
  const locked = otherSites[0]!;
  const before = structuredClone(source);
  const result = calculateFactory(source, fixtures, {
    regionId: main.region.id,
    lockedSiteIds: [locked.site.id],
    goals: [goal],
  });
  expect(result.goals[0]).toMatchObject({
    status: 'met',
    actual: 30,
    perHour: 1800,
  });
  expect(result.sites.find(({ id }) => id === main.site.id)).toMatchObject({
    addedMachines: 1,
    paths: expect.arrayContaining([
      expect.objectContaining({
        medium: 'belt',
        actualPerMinute: 30,
        capacityPerMinute: 30,
      }),
    ]),
  });
  expect(result.sites.find(({ id }) => id === locked.site.id)?.locked).toBe(
    true,
  );
  expect(planSite(result.plan, locked)).toEqual(planSite(before, locked));
  expect(source).toEqual(before);
});

it('shortens the hosted Wuling Ferrium proposal without losing depot throughput', () => {
  const source = plan({ [ore]: 30 });
  const result = calculateFactory(source, fixtures, {
    regionId: main.region.id,
    lockedSiteIds: [],
    goals: [{ ...goal, kind: 'production' }],
  });
  const paths = result.sites.find(({ id }) => id === main.site.id)?.paths;
  expect(result.goals[0]).toMatchObject({ status: 'met', actual: 30 });
  expect(paths).toHaveLength(2);
  expect(paths?.map(({ actualPerMinute }) => actualPerMinute)).toEqual([
    30, 30,
  ]);
  const beltCells = planSite(result.plan, main).entities.filter(
    ({ typeId }) => typeId === 'belt_straight_1x1',
  );
  expect(beltCells.length).toBeGreaterThan(0);
  expect(beltCells.length).toBeLessThanOrEqual(8);
});

it('keeps protected layouts and depot settings intact even when the only allowed site has no supply', () => {
  const source = plan({});
  const result = calculateFactory(source, fixtures, {
    regionId: main.region.id,
    lockedSiteIds: [main.site.id],
    goals: [goal],
  });
  expect(result.goals[0]).toMatchObject({ status: 'limited', actual: 0 });
  expect(result.goals[0]?.reasons.join(' ')).toMatch(/gesperrt/i);
  expect(result.plan).toEqual(source);
});

it.each([
  [45, 15],
  [40, 10],
  [30, 0],
])(
  'protects 30 Ferrium/min with %i ore and plans %i powder/min',
  (feed, powder) => {
    const source = plan({ [ore]: feed });
    const result = calculateFactory(source, fixtures, {
      regionId: main.region.id,
      lockedSiteIds: [],
      goals: [
        { ...goal, kind: 'production' },
        {
          ...goal,
          id: 'powder',
          itemId: 'item_iron_powder',
          kind: 'production',
          amount: 15,
          priority: 2,
        },
      ],
    });
    expect(result.goals[0]).toMatchObject({ status: 'met', actual: 30 });
    expect(result.goals[1]).toMatchObject({
      status: powder === 15 ? 'met' : 'limited',
      actual: powder,
      withoutStartStock: powder,
    });
    const controllers = planSite(result.plan, main).entities.filter(
      ({ typeId }) => typeId === 'log_admission',
    );
    if (!powder) expect(controllers).toHaveLength(0);
    else {
      expect(controllers).toEqual([
        expect.objectContaining({
          config: {
            portLimits: { 'S:0': powder },
            portItems: { 'S:0': ferrium },
          },
        }),
      ]);
      const [controller] = controllers;
      expect(
        result.sites.find(({ id }) => id === main.site.id)?.paths,
      ).toContainEqual(
        expect.objectContaining({
          itemId: ferrium,
          kind: 'in',
          ids: expect.arrayContaining([controller!.id]),
          perMinute: powder,
          actualPerMinute: powder,
          capacityPerMinute: 30,
        }),
      );
    }
  },
);

it('distinguishes a missing material from a stock held only at the start', () => {
  const source = plan({});
  const result = calculateFactory(source, fixtures, {
    regionId: main.region.id,
    lockedSiteIds: [],
    goals: [goal],
  });
  expect(result.goals[0]?.reasons.join(' ')).toMatch(/Ferrium Ore|Ferrium-Erz/);
  expect(result.goals[0]).toMatchObject({ status: 'limited', actual: 0 });
});

it('fills a local reserve and checks the other targets with the reserve already full', () => {
  const source = plan({ [ore]: 60 });
  const result = calculateFactory(source, fixtures, {
    regionId: main.region.id,
    lockedSiteIds: [],
    goals: [
      { ...goal, kind: 'stock', amount: 12 },
      { ...goal, id: 'sale', priority: 2 },
    ],
  });
  expect(result.goals[0]).toMatchObject({
    status: 'met',
    actual: 12,
    whenFull: 12,
  });
  expect(result.goals[1]).toMatchObject({
    status: 'met',
    actual: 30,
    whenFull: 30,
  });
  expect(
    planSite(result.plan, main).entities.some(
      ({ config }) => config?.reserve?.capacity === 12,
    ),
  ).toBe(true);
});

it('checks both exclusive outputs against a blocked depot and measures short gas supply', () => {
  const first = 'item_gas_copper_enr_heng';
  const second = 'item_gas_xiranite_enr_heng';
  const target = 'item_gas_copper_bright_clear';
  const reactorGoal = {
    ...goal,
    itemId: target,
    amount: 15,
    kind: 'production',
    recipeId: 'gas_reactor_gas_copper_bright_clear_1',
  } as const;
  const source = plan({ [first]: 30, [second]: 30 });
  const request = {
    regionId: main.region.id,
    lockedSiteIds: [],
    goals: [reactorGoal],
  };
  let details: FactoryDetailItems | undefined;
  const result = calculateFactory(
    source,
    fixtures,
    request,
    undefined,
    undefined,
    (items) => {
      details = items;
    },
  );
  expect(details?.gasBySite[main.site.id]).toEqual([first, second]);
  expect(JSON.stringify(result)).toBe(
    JSON.stringify(calculateFactory(source, fixtures, request)),
  );
  expect(result.goals[0]).toMatchObject({ expected: 30, status: 'met' });
  expect(
    result.branchChecks.map(({ itemId, blocked }) => [itemId, blocked.length]),
  ).toEqual([
    ['item_gas_copper_bright_clear', 1],
    ['item_gas_copper_bright_turbid', 1],
  ]);
  const short = calculateFactory(plan({ [first]: 30, [second]: 5 }), fixtures, {
    regionId: main.region.id,
    lockedSiteIds: [],
    goals: [reactorGoal],
  });
  expect(short.goals[0]).toMatchObject({ status: 'limited' });
  const gas = short.sites
    .find(({ id }) => id === main.site.id)
    ?.gas.find(({ item }) => item === 'Equiragen');
  expect(gas?.actualPerMinute).toBeLessThanOrEqual(5);
  expect(gas).toMatchObject({ minimumPerMinute: 30, plannedPerMinute: 30 });
});

it.each([
  {
    name: 'incoming supply',
    from: 'tal-iv',
    to: 'wuling',
    inflow: 30,
    stock: 0,
    actual: 30,
    cold: 30,
    status: 'met',
  },
  {
    name: 'outgoing demand',
    from: 'wuling',
    to: 'tal-iv',
    inflow: 30,
    stock: 0,
    actual: 0,
    cold: 0,
    status: 'limited',
  },
  {
    name: 'incoming start stock only',
    from: 'tal-iv',
    to: 'wuling',
    inflow: 0,
    stock: 1200,
    actual: 30,
    cold: 0,
    status: 'limited',
  },
])(
  'accounts for $name without altering transferred materials or the other region',
  ({ from, to, inflow, stock, actual, cold, status }) => {
    const regional = [...fixtures, ...fromPackSites(talIv)];
    const empty = createPlan(main, regional.slice(1));
    // The planner does not propose a new line that only runs on start stock.
    const baseline = stock
      ? calculateFactory(plan({ [ore]: 30 }), fixtures, {
          regionId: main.region.id,
          lockedSiteIds: [],
          goals: [goal],
        }).plan.regions.find(({ id }) => id === main.region.id)
      : undefined;
    if (baseline)
      empty.regions = empty.regions.map((region) =>
        region.id === baseline.id
          ? { ...region, sites: baseline.sites }
          : region,
      );
    const source = updatePlanDepot(empty, from, {
      initialStock: stock ? { [ore]: stock } : {},
      inflowPerMinute: inflow ? { [ore]: inflow } : {},
      cap: 100_000,
    });
    source.transfers = [
      { id: 'ore', fromRegion: from, toRegion: to, itemId: ore, perMinute: 30 },
    ];
    const before = structuredClone(source);
    const result = calculateFactory(source, regional, {
      regionId: main.region.id,
      lockedSiteIds: [],
      goals: [goal],
    });
    expect(result.goals[0]).toMatchObject({
      status,
      actual,
      withoutStartStock: cold,
    });
    expect(result.plan.transfers).toEqual(before.transfers);
    expect(result.plan.regions.find(({ id }) => id === 'tal-iv')).toEqual(
      before.regions.find(({ id }) => id === 'tal-iv'),
    );
    expect(source).toEqual(before);
  },
);

it('does not credit imported finished goods as regional production', () => {
  const regional = [...fixtures, ...fromPackSites(talIv)];
  const source = updatePlanDepot(
    createPlan(main, regional.slice(1)),
    'tal-iv',
    {
      initialStock: {},
      inflowPerMinute: { [ferrium]: 30 },
      cap: 100_000,
    },
  );
  source.transfers = [
    {
      id: 'bars',
      fromRegion: 'tal-iv',
      toRegion: 'wuling',
      itemId: ferrium,
      perMinute: 30,
    },
  ];
  const result = calculateFactory(source, regional, {
    regionId: main.region.id,
    lockedSiteIds: [],
    goals: [{ ...goal, kind: 'production', siteId: undefined }],
  });
  expect(result.goals[0]).toMatchObject({
    status: 'limited',
    actual: 0,
    producedPerMinute: 0,
  });
});

it('balances an existing productive layout like a locked site from either linked region', () => {
  const tal = fromPackSites(talIv);
  const regional = [...fixtures, ...tal];
  const source = updatePlanDepot(
    createPlan(main, regional.slice(1)),
    'tal-iv',
    {
      initialStock: {},
      inflowPerMinute: { [ore]: 60 },
      cap: 100_000,
    },
  );
  source.transfers = [
    {
      id: 'ore',
      fromRegion: 'tal-iv',
      toRegion: 'wuling',
      itemId: ore,
      perMinute: 30,
    },
  ];
  const saved = calculateFactory(source, regional, {
    regionId: 'wuling',
    lockedSiteIds: [],
    goals: [goal],
  }).plan;
  // Use a known working line so dropping the saved layout changes measured production.
  const hidden = regional.map((model) =>
    model === main
      ? { ...model, site: { ...model.site, factoryPlanning: false } }
      : model,
  );
  for (const regionId of ['tal-iv', 'wuling']) {
    const request = {
      regionId,
      lockedSiteIds: regional
        .filter(
          (model) =>
            model.region.id === regionId &&
            model.site.factoryPlanning !== false,
        )
        .map((model) => model.site.id),
      goals: [{ ...goal, siteId: undefined }],
    };
    const reference = calculateFactory(saved, regional, request);
    if (regionId === 'wuling') expect(reference.goals[0]?.actual).toBe(30);
    const result = calculateFactory(saved, hidden, {
      ...request,
      lockedSiteIds: request.lockedSiteIds.filter((id) => id !== main.site.id),
    });
    expect(result.goals).toEqual(reference.goals);
    expect(result.plan).toEqual(saved);
    expect(result.sites.some(({ id }) => id === main.site.id)).toBe(false);
  }
});

it('rejects an explicitly hidden Wuling goal site through the JSON entry point', () => {
  const siteId = 'wuling_agricultural_land';
  const input = {
    version: 1,
    plan: plan({}),
    request: {
      regionId: 'wuling',
      lockedSiteIds: [],
      goals: [{ ...goal, siteId }],
    },
  };
  const run = spawnSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/factory-proposal.ts', '-'],
    { input: JSON.stringify(input), encoding: 'utf8' },
  );
  expect(run.error).toBeUndefined();
  expect(run.stderr).toContain(siteId);
  expect(run.stderr).toMatch(/Ziel-Baufläche/);
  expect(run.status).toBe(1);
  expect(run.stdout).toBe('');
});

it('reserves a separate activation supply and route for a Wuling transmuter', () => {
  const acid = 'item_liquid_acid';
  const activation = 'item_liquid_xiranite';
  const acridgen = 'item_gas_acid';
  const request = {
    regionId: main.region.id,
    lockedSiteIds: [],
    goals: [
      {
        ...goal,
        kind: 'production',
        itemId: acridgen,
        recipeId: 'liquid_transmuter_1_gas_gas_acid_1',
      } as const,
    ],
  };
  const inactive = calculateFactory(plan({ [acid]: 30 }), fixtures, request);
  expect(inactive.goals[0]).toMatchObject({ status: 'limited', actual: 0 });
  const active = calculateFactory(
    plan({ [acid]: 30, [activation]: 6 }),
    fixtures,
    request,
  );
  expect(active.goals[0]).toMatchObject({ status: 'met', actual: 30 });
  expect(active.sites.find(({ id }) => id === main.site.id)?.paths).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        medium: 'pipe',
        itemId: activation,
        activation: true,
        actualPerMinute: 6,
      }),
    ]),
  );
});

it('does not propose a Pyrrolite line without a known gas environment', () => {
  const result = calculateFactory(
    plan({ item_gas_copper_bright_clear: 60, item_gas_xiranite: 30 }),
    fixtures,
    {
      regionId: main.region.id,
      lockedSiteIds: [],
      goals: [
        {
          ...goal,
          itemId: 'item_gas_copper_enr2',
          recipeId: 'gas_reactor_gas_copper_enr2_1',
        },
      ],
    },
  );
  expect(result.goals[0]).toMatchObject({ status: 'limited', actual: 0 });
  expect(result.goals[0]?.reasons.join(' ')).toMatch(/Gasumgebung/);
});

const noImprovement = 'Der Vorschlag verbessert das Ziel im Messfenster nicht.';

it('does not describe a measured improvement as no improvement when a further line fails', () => {
  const result = calculateFactory(plan({ [ore]: 45 }), fixtures, {
    regionId: main.region.id,
    lockedSiteIds: [],
    goals: [{ ...goal, kind: 'production', amount: 60 }],
  });

  expect(result.goals[0]).toMatchObject({
    status: 'limited',
    actual: 45,
    withoutStartStock: 45,
    lines: 2,
  });
  expect(result.goals[0]?.reasons).not.toContain(noImprovement);
  expect(result.goals[0]?.reasons).toEqual(
    expect.arrayContaining([
      expect.stringMatching(/15\.00 von 30\.00 pro Minute verfügbar/),
    ]),
  );
});

it('still reports no improvement when a proposed line cannot deliver to a full depot', () => {
  const source = updatePlanDepot(plan({ [ore]: 30 }), main.region.id, {
    initialStock: { [ferrium]: 1000 },
    inflowPerMinute: { [ore]: 30 },
    cap: 1000,
  });
  const result = calculateFactory(source, fixtures, {
    regionId: main.region.id,
    lockedSiteIds: [],
    goals: [{ ...goal, kind: 'production' }],
  });

  expect(result.goals[0]).toMatchObject({ status: 'limited', actual: 0 });
  expect(result.goals[0]?.reasons).toContain(noImprovement);
  expect(result.plan).toEqual(source);
});

it('feeds two Wuling refineries through short inlets without losing 60 Ferrium/min', () => {
  const source = plan({ [ore]: 60 });
  const before = structuredClone(source);
  const result = calculateFactory(source, fixtures, {
    regionId: main.region.id,
    lockedSiteIds: [],
    goals: [{ ...goal, kind: 'production', amount: 60 }],
  });
  expect(result.goals[0]).toMatchObject({
    status: 'met',
    actual: 60,
    withoutStartStock: 60,
    lines: 2,
  });
  const site = result.sites.find(({ id }) => id === main.site.id)!;
  expect(site.issues).toEqual({});
  expect(source).toEqual(before);
  expect(site.paths).toHaveLength(4);
  expect(site.paths.map(({ actualPerMinute }) => actualPerMinute)).toEqual([
    30, 30, 30, 30,
  ]);
  expect(site.paths.flatMap(({ crossings }) => crossings)).toHaveLength(0);
  expect(
    new Set(site.paths.flatMap(({ ids }) => ids)).size,
  ).toBeLessThanOrEqual(11);
});
