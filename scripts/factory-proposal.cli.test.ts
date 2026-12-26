import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import talIv from '../data/packs/tal-iv.json';
import pack from '../data/packs/wuling.json';
import cases from '../packages/engine/data/fixtures/factory-cli/cases.json';
import { fromPackSites } from '../packages/engine/data/fromPack';
import {
  createPlan,
  importPlan,
  planSite,
  updatePlanDepot,
  type Plan,
} from '../packages/engine/data/plan';
import type {
  FactoryProposal,
  FactoryRequest,
} from '../packages/engine/sim/calculator';
import {
  createPlanSimulation,
  stepPlanSimulation,
} from '../packages/engine/sim/simulation';

const cli = fileURLToPath(new URL('./factory-proposal.ts', import.meta.url));

function run(input: string, ...args: string[]) {
  // The public call: Node runs the TypeScript entry point through tsx.
  return spawnSync(process.execPath, ['--import', 'tsx', cli, ...args], {
    encoding: 'utf8',
    input,
    timeout: 20_000,
  });
}

// Requests and hand-checked expectations are runner-independent data.
const contract = new URL(
  '../packages/engine/data/fixtures/factory-cli/',
  import.meta.url,
);
const readContract = (name: string) =>
  readFileSync(new URL(name, contract), 'utf8');

// Runs on a throwaway copy, so a write to the input file cannot go unnoticed.
function runFile(input: string) {
  const folder = mkdtempSync(join(tmpdir(), 'endfield-cli-'));
  try {
    const filename = join(folder, 'input.json');
    writeFileSync(filename, input);
    const result = run('', filename);
    expect(readFileSync(filename, 'utf8')).toBe(input);
    return result;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const models = [talIv, pack].flatMap((data) => fromPackSites(data));

// Judges a successful response against its request and the pinned expectations.
function expectProposal(
  response: { version: number; proposal: FactoryProposal },
  input: string,
  goals: (typeof cases.proposals)[number]['goals'],
) {
  const { plan, request }: { plan: Plan; request: FactoryRequest } =
    JSON.parse(input);
  const { proposal } = response;
  expect(response.version).toBe(cases.envelopeVersion);
  expect(proposal.plan.schemaVersion).toBe(cases.planSchemaVersion);
  expect(proposal.goals).toMatchObject([...request.goals]);
  expect(proposal.goals).toMatchObject(goals);

  // The returned plan must pass the native import without any change.
  const [main, ...others] = models;
  const imported = importPlan(JSON.stringify(proposal.plan), main!, others);
  expect(imported).toEqual(proposal.plan);
  const depot = (source: Plan) =>
    source.regions.find(({ id }) => id === request.regionId)!.depot!;
  expect(depot(imported)).toEqual(depot(plan));

  // One report per planned site, showing the same factory as the returned plan.
  const sites = models.filter(
    ({ region, site }) =>
      region.id === request.regionId && site.factoryPlanning !== false,
  );
  const siteIds = sites.map(({ site }) => site.id);
  expect(siteIds).toEqual(expect.arrayContaining([...request.lockedSiteIds]));
  expect(proposal.sites.map(({ id }) => id).sort()).toEqual(
    [...siteIds].sort(),
  );
  for (const model of sites) {
    const report = proposal.sites.find(({ id }) => id === model.site.id)!;
    const locked = request.lockedSiteIds.includes(model.site.id);
    expect(report.locked).toBe(locked);
    expect(report.entities).toEqual(planSite(imported, model).entities);
    if (locked)
      expect(planSite(imported, model)).toEqual(planSite(plan, model));
  }

  // Measure the returned factory, independently of the rates the CLI reports.
  const { inflowPerMinute, cap } = depot(plan);
  const warm = stepPlanSimulation(
    createPlanSimulation(
      sites.map((model) => ({
        model,
        entities: planSite(imported, model).entities,
      })),
      {
        regions: {
          [request.regionId]: {
            depot: {},
            inflowPerMinute,
            depotCap: cap,
            withoutInitialInputs: true,
          },
        },
      },
    ),
    600_000,
  );
  const measured = stepPlanSimulation(warm, 600_000);
  for (const [index, { itemId, siteId }] of request.goals.entries()) {
    const net = (state: typeof warm) => {
      const site = state.regions[0]!.sites.find(({ id }) => id === siteId)!;
      return (
        (site.depotStored[itemId] ?? 0) - (site.depotWithdrawn[itemId] ?? 0)
      );
    };
    expect((net(measured) - net(warm)) / 10).toBe(
      goals[index]!.withoutStartStock,
    );
  }
}

// The titles are written out because scripts/reference-cases.json names them,
// and `test.each` shortens long values.
for (const { request: fixture, goals } of cases.proposals)
  test(`returns the same usable JSON from stdin and a file without modifying the input: ${fixture}`, () => {
    const input = readContract(fixture);
    const results = [run(input, '-'), run(input), runFile(input)];
    for (const result of results) {
      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
    }
    const [response, ...repeats] = results.map(({ stdout }) =>
      JSON.parse(stdout),
    );
    for (const repeat of repeats) expect(repeat).toEqual(response);
    expectProposal(response, input, goals);
  }, 15_000);

const siteReport = ({ sites }: FactoryProposal, siteId: string) =>
  sites.find(({ id }) => id === siteId)!;

// Negative probes: the checks above must refuse each of these alterations.
const faults: {
  fault: string;
  alter: (proposal: FactoryProposal) => void;
}[] = [
  {
    fault: 'no production in plan and report',
    alter: (proposal) => {
      const site = proposal.plan.regions
        .find(({ id }) => id === 'wuling')!
        .sites.find(({ id }) => id === 'wuling_protocol_core')!;
      site.entities = site.entities.filter(({ id }) => id === 'hub-pac');
      siteReport(proposal, site.id).entities = site.entities;
    },
  },
  {
    fault: 'another depot inflow',
    alter: ({ plan }) => {
      plan.regions.find(({ id }) => id === 'wuling')!.depot!.inflowPerMinute =
        {};
    },
  },
  {
    fault: 'an emptied locked site report',
    alter: (proposal) => {
      siteReport(proposal, 'stm_hongs_3').entities = [];
    },
  },
  {
    fault: 'another goal item',
    alter: ({ goals }) => {
      goals[0]!.itemId = 'item_copper_nugget';
    },
  },
  {
    fault: 'another goal site',
    alter: ({ goals }) => {
      goals[0]!.siteId = 'stm_hongs_3';
    },
  },
  {
    fault: 'another requested amount',
    alter: ({ goals }) => {
      goals[0]!.amount = 999;
    },
  },
  {
    fault: 'another hourly rate',
    alter: ({ goals }) => {
      goals[0]!.perHour = 0;
    },
  },
];

for (const { fault, alter } of faults)
  test(`refuses a response with ${fault}`, () => {
    const { request: fixture, goals } = cases.proposals[0]!;
    const input = readContract(fixture);
    const response = JSON.parse(run(input, '-').stdout);
    expectProposal(response, input, goals);
    alter(response.proposal);
    expect(() => expectProposal(response, input, goals)).toThrow();
  }, 15_000);

for (const { request, args, stderr } of cases.rejections)
  test(`reports invalid CLI input on stderr and exits unsuccessfully: ${stderr}`, () => {
    const input = request ? readContract(request) : '';
    const results = request
      ? [run(input, '-'), runFile(input)]
      : [run(input, ...args!)];
    for (const result of results) {
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain(stderr);
    }
  });

for (const { lockOtherSites, otherSites } of [
  { lockOtherSites: true, otherSites: 'locked' },
  { lockOtherSites: false, otherSites: 'unlocked' },
])
  test(`proposes sustainable Jincao Tea at Tianwangping with other sites ${otherSites}`, () => {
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
    const plan = updatePlanDepot(
      createPlan(main, sites),
      main.region.id,
      depot,
    );
    const otherModels = models.filter(({ site }) => site.id !== siteId);
    const result = run(
      JSON.stringify({
        version: 1,
        plan,
        request: {
          regionId: main.region.id,
          lockedSiteIds: lockOtherSites
            ? otherModels.map(({ site }) => site.id)
            : [],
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
    const { proposal }: { proposal: FactoryProposal } = JSON.parse(
      result.stdout,
    );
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
    expect(
      Math.max(...cupriumReturns.map(({ ids }) => ids.length)),
    ).toBeLessThan(65);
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
        (current.item_bottled_food_5 ?? 0) -
          (previous.item_bottled_food_5 ?? 0),
      ).toBe(20);
      expect(
        (current.item_liquid_sewage ?? 0) - (previous.item_liquid_sewage ?? 0),
      ).toBe(400);
      previous = current;
    }
  }, 15_000);

// These names keep the spelling the previous runner printed, including
// "$eventTagsfor", so the reference list stays unchanged.
for (const { title, planEventTags, eventTags, kind, actual } of [
  {
    title: 'plan $planEventTagsand request $eventTagsfor production goals',
    eventTags: undefined,
    kind: 'production',
    actual: [0, 0],
  },
  {
    title: 'plan $planEventTagsand request [] for production goals',
    eventTags: [],
    kind: 'production',
    actual: [0, 0],
  },
  {
    title:
      'plan $planEventTagsand request [ "activity:activity-limited-formula-1" ] for production goals',
    eventTags: ['activity:activity-limited-formula-1'],
    kind: 'production',
    actual: [30, 0],
  },
  {
    title:
      'plan $planEventTagsand request [ "activity:activity-limited-formula-2" ] for production goals',
    eventTags: ['activity:activity-limited-formula-2'],
    kind: 'production',
    actual: [0, 30],
  },
  {
    title: 'plan $planEventTagsand request [] for event goals',
    eventTags: [],
    kind: 'event',
    actual: [30, 30],
  },
  {
    title:
      'plan [] and request [ "activity:activity-limited-formula-1" ] for event goals',
    planEventTags: [],
    eventTags: ['activity:activity-limited-formula-1'],
    kind: 'event',
    actual: [0, 0],
  },
  {
    title:
      'plan [ "activity:activity-limited-formula-1" ] and request [ "activity:activity-limited-formula-2" ] for event goals',
    planEventTags: ['activity:activity-limited-formula-1'],
    eventTags: ['activity:activity-limited-formula-2'],
    kind: 'event',
    actual: [30, 0],
  },
  {
    title:
      'plan [ "activity:activity-limited-formula-2" ] and request $eventTagsfor production goals',
    planEventTags: ['activity:activity-limited-formula-2'],
    eventTags: undefined,
    kind: 'production',
    actual: [0, 30],
  },
])
  test(`honors ${title}`, () => {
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
  });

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
