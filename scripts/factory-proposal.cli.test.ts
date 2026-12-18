import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pack from '../data/packs/wuling.json';
import { fromPackSites } from '../packages/engine/data/fromPack';
import { createPlan, planSite, updatePlanDepot } from '../packages/engine/data/plan';
import type { FactoryProposal } from '../packages/engine/sim/calculator';
import {
  createPlanSimulation,
  stepPlanSimulation,
} from '../packages/engine/sim/simulation';

const cli = fileURLToPath(new URL('./factory-proposal.ts', import.meta.url));

function run(input: string, ...args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    input,
    timeout: 20_000,
  });
}

test('returns the same usable JSON from stdin and a file without modifying the input', () => {
  const [main, ...sites] = fromPackSites(pack);
  const locked = sites[0]!;
  const plan = updatePlanDepot(createPlan(main, sites), main.region.id, {
    initialStock: {},
    inflowPerMinute: { item_iron_ore: 30 },
    cap: 100_000,
  });
  const input = JSON.stringify({
    version: 1,
    plan,
    request: {
      regionId: main.region.id,
      lockedSiteIds: [locked.site.id],
      goals: [
        {
          id: 'ferrium',
          kind: 'sale',
          itemId: 'item_iron_nugget',
          siteId: main.site.id,
          amount: 30,
          priority: 1,
        },
      ],
    },
  });
  const folder = mkdtempSync(join(tmpdir(), 'endfield-cli-'));
  try {
    const filename = join(folder, 'input.json');
    writeFileSync(filename, input);
    const stdin = run(input, '-');
    const file = run('', filename);
    for (const result of [stdin, file]) {
      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
    }
    const response = JSON.parse(stdin.stdout);
    expect(response).toEqual(JSON.parse(file.stdout));
    expect(response).toMatchObject({
      version: 1,
      proposal: {
        goals: [{ id: 'ferrium', status: 'met', actual: 30 }],
        sites: expect.arrayContaining([
          expect.objectContaining({ id: locked.site.id, locked: true }),
        ]),
      },
    });
    expect(planSite(response.proposal.plan, locked)).toEqual(
      planSite(plan, locked),
    );
    expect(readFileSync(filename, 'utf8')).toBe(input);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test.each([
  {
    args: ['-'],
    input: '{"version":2}',
    message: /Invalid request \(version\)/,
  },
  { args: ['--invalid'], input: '', message: /Usage:/ },
])(
  'reports invalid CLI input on stderr and exits unsuccessfully: $message',
  ({ args, input, message }) => {
    const result = run(input, ...args);
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(message);
  },
);

test.each([
  { lockOtherSites: true, otherSites: 'locked' },
  { lockOtherSites: false, otherSites: 'unlocked' },
])('proposes sustainable Jincao Tea at Tianwangping with other sites $otherSites', ({ lockOtherSites }) => {
  const [main, ...sites] = fromPackSites(pack);
  const models = [main, ...sites];
  const siteId = 'wuling_tianwangping_aid';
  const depot = {
    initialStock: {},
    inflowPerMinute: {
      item_copper_ore: 40,
      item_liquid_water: 50,
      item_plant_grass_1: 5,
    },
    cap: 100_000,
  };
  const plan = updatePlanDepot(createPlan(main, sites), main.region.id, depot);
  const otherModels = models.filter(({ site }) => site.id !== siteId);
  const result = run(
    JSON.stringify({
      version: 1,
      plan,
      request: {
        regionId: main.region.id,
        lockedSiteIds: lockOtherSites ? otherModels.map(({ site }) => site.id) : [],
        goals: [
          {
            id: 'tea',
            kind: 'production',
            siteId,
            itemId: 'item_bottled_food_5',
            amount: 2,
            priority: 1,
          },
        ],
      },
    }),
    '-',
  );
  expect(result.error).toBeUndefined();
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  const { proposal }: { proposal: FactoryProposal } = JSON.parse(result.stdout);
  expect(proposal.goals).toMatchObject([
    { id: 'tea', status: 'met', actual: 2, withoutStartStock: 2 },
  ]);
  const targetProposal = proposal.sites.find(({ id }) => id === siteId)!;
  expect(targetProposal.issues).toEqual({});
  expect(
    targetProposal.entities.filter(
      ({ typeId }) => typeId === 'belt_straight_1x1',
    ).length,
  ).toBeLessThanOrEqual(194);

  for (const [medium, limit] of [
    ['belt', 6],
    ['pipe', 0],
  ] as const) {
    const bridges = new Set(
      main.buildings
        .filter(
          ({ transport, transportMedium }) =>
            transport === 'bridge' && (transportMedium ?? 'belt') === medium,
        )
        .map(({ id }) => id),
    );
    expect(
      targetProposal.entities.filter(({ typeId }) => bridges.has(typeId))
        .length,
    ).toBeLessThanOrEqual(limit);
  }
  const cupriumReturns = targetProposal.paths.filter(
    ({ kind, itemId }) => kind === 'out' && itemId === 'item_copper_nugget',
  );
  expect(cupriumReturns).toHaveLength(2);
  expect(Math.max(...cupriumReturns.map(({ ids }) => ids.length))).toBeLessThan(
    65,
  );
  const bottles = targetProposal.paths.filter(
    ({ itemId }) => itemId === 'item_copper_bottle',
  );
  expect(bottles).toHaveLength(1);
  expect(bottles[0]!.actualPerMinute).toBe(10);
  expect(bottles[0]!.ids.length).toBeLessThan(45);
  expect(
    targetProposal.entities.filter(
      ({ typeId }) => typeId === 'pipe_straight_1x1',
    ),
  ).toHaveLength(9);
  for (const path of targetProposal.paths) {
    for (const { id, lane } of path.crossings)
      expect(
        targetProposal.entities.find((entity) => entity.id === id)?.lanes,
      ).toContainEqual(lane);
  }
  const pipeDeliveries = targetProposal.paths
    .filter(({ medium }) => medium === 'pipe')
    .map(({ kind, itemId, actualPerMinute }) => [
      kind,
      itemId,
      actualPerMinute,
    ]);
  expect(pipeDeliveries).toEqual([
    ['in', 'item_liquid_water', 10],
    ['out', 'item_liquid_plant_grass_1', 10],
    ['in', 'item_liquid_water', 20],
    ['out', 'item_liquid_sewage', 20],
    ['in', 'item_liquid_plant_grass_1', 10],
    ['in', 'item_liquid_water', 20],
    ['out', 'item_liquid_sewage', 20],
  ]);
  const teaRoute = targetProposal.paths.find(
    ({ kind, itemId }) => kind === 'out' && itemId === 'item_bottled_food_5',
  )!;
  // Budget the two routes together when they compete for nearby depot ports.
  expect(bottles[0]!.ids.length + teaRoute.ids.length).toBeLessThan(45 + 8);
  expect(
    proposal.plan.regions.find(({ id }) => id === main.region.id)?.depot,
  ).toEqual(depot);
  for (const model of otherModels)
    expect(planSite(proposal.plan, model)).toEqual(planSite(plan, model));

  const layouts = models.map((model) => ({
    model,
    entities: planSite(proposal.plan, model).entities,
  }));
  const target = layouts.find(({ model }) => model.site.id === siteId)!;
  for (const { config } of target.entities)
    if (config?.recipeId)
      expect(
        pack.recipes.find(({ id }) => id === config.recipeId)!.inputs.length,
      ).toBeGreaterThan(0);

  let simulation = createPlanSimulation(layouts, {
    regions: {
      wuling: {
        depot: {},
        inflowPerMinute: depot.inflowPerMinute,
        depotCap: depot.cap,
        withoutInitialInputs: true,
      },
    },
  });
  simulation = stepPlanSimulation(simulation, 600_000);
  let previous = simulation.regions[0]!.depot;
  for (let window = 0; window < 3; window++) {
    simulation = stepPlanSimulation(simulation, 600_000);
    const current = simulation.regions[0]!.depot;
    expect(
      (current.item_bottled_food_5 ?? 0) - (previous.item_bottled_food_5 ?? 0),
    ).toBe(20);
    expect(
      (current.item_liquid_sewage ?? 0) - (previous.item_liquid_sewage ?? 0),
    ).toBe(400);
    previous = current;
  }
}, 15_000);

test.each([
  { eventTags: undefined, kind: 'production', actual: [0, 0] },
  { eventTags: [], kind: 'production', actual: [0, 0] },
  {
    eventTags: ['activity:activity-limited-formula-1'],
    kind: 'production',
    actual: [30, 0],
  },
  {
    eventTags: ['activity:activity-limited-formula-2'],
    kind: 'production',
    actual: [0, 30],
  },
  { eventTags: [], kind: 'event', actual: [30, 30] },
  {
    planEventTags: [],
    eventTags: ['activity:activity-limited-formula-1'],
    kind: 'event',
    actual: [0, 0],
  },
  {
    planEventTags: ['activity:activity-limited-formula-1'],
    eventTags: ['activity:activity-limited-formula-2'],
    kind: 'event',
    actual: [30, 0],
  },
  {
    planEventTags: ['activity:activity-limited-formula-2'],
    eventTags: undefined,
    kind: 'production',
    actual: [0, 30],
  },
])(
  'honors plan $planEventTags and request $eventTags for $kind goals',
  ({ planEventTags, eventTags, kind, actual }) => {
    const [main, ...sites] = fromPackSites(pack);
    const plan = updatePlanDepot(createPlan(main, sites), main.region.id, {
      initialStock: {},
      inflowPerMinute: { item_xiranite_powder: 60 },
      cap: 100_000,
    });
    const result = run(
      JSON.stringify({
        version: 1,
        plan: { ...plan, eventTags: planEventTags },
        request: {
          regionId: main.region.id,
          lockedSiteIds: sites.map(({ site }) => site.id),
          eventTags,
          goals: [
            { id: 'formula-1', itemId: 'item_activity_xiranite_cmpt' },
            { id: 'formula-2', itemId: 'item_activity_xiranite_nugget' },
          ].map((goal) => ({
            ...goal,
            kind,
            amount: 30,
            priority: 1,
            siteId: main.site.id,
          })),
        },
      }),
      '-',
    );
    expect(result.error).toBeUndefined();
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const { proposal } = JSON.parse(result.stdout);
    expect(proposal.plan.eventTags).toEqual(planEventTags);
    expect(
      proposal.goals.map((goal: { actual: number }) => goal.actual),
    ).toEqual(actual);
  },
);

test('plans raw-feed Hetonite with a depot acid return and no extraction', () => {
  const [main, ...sites] = fromPackSites(pack);
  const models = [main, ...sites];
  const siteId = 'wuling_tianwangping_aid';
  const locked = models.filter(({ site }) => site.id !== siteId);
  const depot = {
    initialStock: {},
    inflowPerMinute: {
      item_copper_ore: 24,
      item_liquid_water: 24,
      item_liquid_acid: 18,
      item_iron_ore: 3,
    },
    cap: 100_000,
  };
  const plan = updatePlanDepot(createPlan(main, sites), main.region.id, depot);
  const result = run(
    JSON.stringify({
      version: 1,
      plan,
      request: {
        regionId: 'wuling',
        lockedSiteIds: locked.map(({ site }) => site.id),
        goals: [
          {
            id: 'hetonite',
            kind: 'production',
            siteId,
            itemId: 'item_copper_enr_cmpt',
            amount: 0.6,
            priority: 1,
          },
        ],
      },
    }),
    '-',
  );
  expect(result.error).toBeUndefined();
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  const { proposal }: { proposal: FactoryProposal } = JSON.parse(result.stdout);
  expect(proposal.goals).toMatchObject([
    { id: 'hetonite', status: 'met', actual: 0.6, withoutStartStock: 0.6 },
  ]);
  expect(
    proposal.plan.regions.find(({ id }) => id === 'wuling')?.depot,
  ).toEqual(depot);
  for (const model of locked)
    expect(planSite(proposal.plan, model)).toEqual(planSite(plan, model));
  const target = proposal.sites.find(({ id }) => id === siteId)!;
  expect(target.issues).toEqual({});
  expect(
    target.entities.filter(({ typeId }) => typeId === 'belt_straight_1x1')
      .length,
  ).toBeLessThanOrEqual(40);
  expect(
    target.entities.filter(({ typeId }) => typeId === 'log_connector'),
  ).toHaveLength(0);
  expect(target.paths.flatMap(({ crossings }) => crossings)).toEqual([]);
  expect(
    target.entities.filter(({ typeId }) => typeId === 'pipe_straight_1x1'),
  ).toHaveLength(19);
  expect(
    target.entities
      .flatMap(({ config }) => Object.values(config?.portLimits ?? {}))
      .sort((a, b) => a - b),
  ).toEqual([3, 24]);
  const intermediates = {
    item_iron_nugget: 3,
    item_iron_powder: 3,
    item_copper_nugget: 24,
    item_copper_powder: 24,
    item_copper_enr: 3,
  };
  for (const [item, rate] of Object.entries(intermediates)) {
    const direct = target.paths.filter(({ itemId }) => itemId === item);
    expect(direct).toHaveLength(1);
    expect(direct[0]!.actualPerMinute).toBe(rate);
  }

  const recipes = new Map(pack.recipes.map((recipe) => [recipe.id, recipe]));
  for (const { config } of target.entities)
    if (config?.recipeId)
      expect(recipes.get(config.recipeId)!.inputs.length).toBeGreaterThan(0);
  const layouts = models.map((model) => ({
    model,
    entities: planSite(proposal.plan, model).entities,
  }));
  let sim = createPlanSimulation(layouts, {
    regions: {
      wuling: {
        depot: {},
        inflowPerMinute: depot.inflowPerMinute,
        depotCap: depot.cap,
        withoutInitialInputs: true,
      },
    },
  });
  sim = stepPlanSimulation(sim, 600_000);
  // The fourth window catches a near-integer controller rate losing a tick.
  for (let i = 0; i < 4; i++) {
    const previous = sim.regions[0]!.sites.find(({ id }) => id === siteId)!;
    sim = stepPlanSimulation(sim, 600_000);
    const current = sim.regions[0]!.sites.find(({ id }) => id === siteId)!;
    expect(
      (current.depotStored.item_copper_enr_cmpt ?? 0) -
        (previous.depotStored.item_copper_enr_cmpt ?? 0),
    ).toBeGreaterThanOrEqual(6);
    const acidReturned =
      current.depotStored.item_liquid_acid! -
      previous.depotStored.item_liquid_acid!;
    const acidWithdrawn =
      current.depotWithdrawn.item_liquid_acid! -
      previous.depotWithdrawn.item_liquid_acid!;
    expect(acidReturned).toBe(60);
    expect(acidWithdrawn - acidReturned).toBe(180);
    for (const item of Object.keys(intermediates)) {
      expect(current.depotStored[item] ?? 0).toBe(0);
      expect(current.depotWithdrawn[item] ?? 0).toBe(0);
    }
  }
}, 15_000);
