import { expect, it } from 'vitest';
import talIv from '../../../data/packs/tal-iv.json';
import data from '../../../data/packs/wuling.json';
import { fromPackSites } from '../data/fromPack';
import { createPlan, exportPlan, importPlan, planSite } from '../data/plan';
import { updatePlanSite } from '../data/plan';
import type { PlannerFixture } from '../data/schema';
import type { PlacedEntity } from '../domain/placement';
import { createPlanSimulation, stepPlanSimulation } from './simulation';
import { inspectSite, inspectSites } from './siteInspection';
import { compileTopology } from './topology';

const sites = fromPackSites(data);
const [main] = sites;
const site = (id: string) => sites.find((model) => model.site.id === id)!;
const farm = site('wuling_agricultural_land');
const dam = site('wuling_old_dam_construction_site');

function place(id: string, typeId: string, x: number, y: number): PlacedEntity {
  return { id, typeId, x, y, rotation: 0 };
}

// What a user gets back after saving a plan and opening it again.
function reopened(
  models: readonly PlannerFixture[],
  layouts: readonly (readonly [PlannerFixture, readonly PlacedEntity[]])[],
) {
  const [first, ...others] = models as [PlannerFixture, ...PlannerFixture[]];
  const plan = layouts.reduce(
    (draft, [model, entities]) =>
      updatePlanSite(draft, model, [...model.fixedEntities, ...entities]),
    createPlan(first, others),
  );
  const imported = importPlan(exportPlan(plan), first, others);
  return layouts.map(([model]) => ({
    model,
    entities: planSite(imported, model).entities,
  }));
}

function machines(
  layouts: Parameters<typeof createPlanSimulation>[0],
  ms: number,
) {
  return Object.assign(
    {},
    ...stepPlanSimulation(createPlanSimulation(layouts), ms)
      .regions.flatMap(({ sites }) => sites)
      .map((entry) => entry.machines),
  ) as Record<string, { completedCycles: number }>;
}

it('keeps the first of two overlapping machines in plan order, not by ID', () => {
  const entities = ['forge-b', 'forge-a'].map((id, i) =>
    place(id, 'xiranite_oven_1', 25 + i, 25 + i),
  );
  expect([...inspectSite(main, entities).issues.keys()]).toEqual(['forge-a']);
  expect(compileTopology(entities, main).nodes.map(({ id }) => id)).toEqual([
    'forge-b',
  ]);
});

it('keeps an imported mining rig, which cannot be placed, out of production', () => {
  const tal = fromPackSites(talIv);
  const [layout] = reopened(tal, [
    [
      tal[0]!,
      [
        {
          ...place('miner', 'miner_3', 25, 25),
          config: { recipeId: 'r_miner_iron_ore_basic' },
        },
        place('pole', 'power_diffuser_1', 25, 23),
      ],
    ],
  ]);
  const inspection = inspectSite(layout!.model, layout!.entities);
  expect(layout!.entities.map(({ id }) => id)).toContain('miner');
  expect([...inspection.issues]).toEqual([
    ['miner', { kind: 'unavailable', reason: 'Nicht platzierbar' }],
  ]);
  expect(machines([layout!], 30_000).miner).toBeUndefined();
});

it('accepts the fixed hub as often as the site has one, wherever it stands', () => {
  const [hub] = main.fixedEntities;
  const moved = { ...hub!, x: hub!.x + 1 };
  expect(inspectSite(main, [moved]).issues.size).toBe(0);
});

const forge = (id: string, x: number, y: number): PlacedEntity => ({
  ...place(id, 'xiranite_oven_1', x, y),
  config: {
    recipeId: 'xiranite_oven_xiranite_powder_1',
    prefillInputsOnStart: true,
  },
});

it('lets no entity of a non-factory site take up a regional limit', () => {
  const layouts = reopened(sites, [
    [
      main,
      [
        ...Array.from({ length: 15 }, (_, i) =>
          forge(`forge-${i + 1}`, 25 + (i % 8) * 5, 25 + Math.floor(i / 8) * 5),
        ),
        ...[23, 35].flatMap((y) =>
          [25, 35, 45, 55, 65].map((x) =>
            place(`pole-${x}-${y}`, 'power_diffuser_1', x, y),
          ),
        ),
      ],
    ],
    [
      farm,
      [forge('hidden', 35, 35), place('pole', 'power_diffuser_1', 35, 33)],
    ],
    [dam, [forge('valid', 35, 35), place('pole', 'power_diffuser_1', 35, 33)]],
  ]);
  const [, onFarm, onDam] = inspectSites(layouts);
  expect(onFarm!.issues.get('hidden')).toEqual({
    kind: 'unavailable',
    reason: 'Keine Fabrikfläche',
  });
  expect(onDam!.issues.size).toBe(0);
  const produced = machines(layouts, 20_000);
  expect(produced.hidden).toBeUndefined();
  expect(produced.valid?.completedCycles).toBe(10);
});

const bus = 'log_hongs_bus';
const port = 'log_hongs_bus_source';
const ports = [place('port-1', port, 25, 25), place('port-2', port, 65, 25)];
// Twenty-five segments that reach the first port only through `bridge`.
const branch = Array.from({ length: 25 }, (_, i) =>
  place(`early-${i + 1}`, bus, 33 + 4 * (i % 5), 25 + 8 * Math.floor(i / 5)),
);
const bridge = place('bridge', bus, 29, 25);
const independent = place('independent', bus, 69, 25);
// A depot unloader on the independent segment with a belt behind it.
const dock = [
  {
    ...place('dock', 'unloader_1', 69, 33),
    config: { portItems: { 'S:1': 'item_iron_ore' } },
  },
  ...Array.from({ length: 30 }, (_, i) => ({
    ...place(`belt-${i + 1}`, 'belt_straight_1x1', 70, 34 + i),
    lanes: [{ from: 'N' as const, to: 'S' as const }],
  })),
];

function busCase(segments: readonly PlacedEntity[]) {
  const [layout] = reopened(sites, [[main, [...ports, ...segments, ...dock]]]);
  const { issues } = inspectSite(main, layout!.entities);
  const before = stepPlanSimulation(
    createPlanSimulation([layout!], { depot: { item_iron_ore: 100 } }),
    10_000,
  );
  const after = stepPlanSimulation(before, 30_000);
  const taken = (state: typeof after) =>
    state.regions[0]!.depotWithdrawn.item_iron_ore ?? 0;
  return {
    valid: segments.filter(({ id }) => !issues.has(id)).map(({ id }) => id),
    rate: (taken(after) - taken(before)) * 2,
  };
}

it('gives the segment limit only to segments that stay connected', () => {
  // The branch is listed first, so it gets the slots together with its bridge.
  const late = busCase([...branch, bridge, independent]);
  expect(late.valid).toEqual([
    ...branch.slice(0, 24).map(({ id }) => id),
    'bridge',
  ]);
  expect(late.rate).toBe(0);
  // Listed before the bridge, the independent segment comes first.
  const early = busCase([...branch, independent, bridge]);
  expect(early.valid).toEqual([
    ...branch.slice(0, 23).map(({ id }) => id),
    'independent',
    'bridge',
  ]);
  expect(early.rate).toBe(30);
});

it('keeps crop plots working on the farm and rejects factory machines there', () => {
  const layouts = reopened(sites, [
    [
      farm,
      [
        {
          ...place('plot', 'soil_grass_1', 25, 25),
          config: { recipeId: 'r_soil_grass_1_harvest' },
        },
        forge('machine', 35, 35),
        place('pole', 'power_diffuser_1', 35, 33),
        place('belt', 'belt_straight_1x1', 45, 45),
      ],
    ],
  ]);
  const [inspection] = inspectSites(layouts);
  expect([...inspection!.issues]).toEqual([
    ['machine', { kind: 'unavailable', reason: 'Keine Fabrikfläche' }],
  ]);
  const produced = machines(layouts, 20_000);
  expect(produced.machine).toBeUndefined();
  expect(produced.plot?.completedCycles).toBeGreaterThan(0);
});
