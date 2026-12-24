import { expect, it } from 'vitest';
import wuling from '../../../data/packs/wuling.json';
import { fromPackSites } from '../../../packages/engine/data/fromPack';
import type { PlacedEntity } from '../../../packages/engine/domain/placement';
import {
  createPlanSimulation,
  stepPlanSimulation,
} from '../../../packages/engine/sim/simulation';
import { createEditor } from '../editor/editor';

const sites = fromPackSites(wuling);
const core = sites.find(({ site }) => site.id === 'wuling_protocol_core')!;
const dam = sites.find(
  ({ site }) => site.id === 'wuling_old_dam_construction_site',
)!;

function place(id: string, typeId: string, x: number, y: number): PlacedEntity {
  return { id, typeId, x, y, rotation: 0 };
}

// The three bus ports of the older plan in `editor/buildLimits.test.ts`, each
// with its own depot unloader. A bus port never gets a simulation node of its
// own, so the docks show which ports the simulation uses.
const portXs = [25, 35, 45];
const busPlan = [
  ...portXs.map((x, i) =>
    place(`port-${i + 1}`, 'log_hongs_bus_source', x, 25),
  ),
  ...portXs.map((x, i) => place(`dock-${i + 1}`, 'unloader_1', x, 29)),
];

// Sixteen Forges of the Sky fill the regional limit, one more stands elsewhere.
const coreForges = Array.from({ length: 16 }, (_, i) =>
  place(
    `forge-${i + 1}`,
    'xiranite_oven_1',
    25 + (i % 8) * 5,
    25 + Math.floor(i / 8) * 5,
  ),
);
const damForges = [place('forge-17', 'xiranite_oven_1', 35, 35)];

function load(model: typeof core, plan: readonly PlacedEntity[]) {
  const editor = createEditor(model);
  editor.getState().replaceLayout([...model.fixedEntities, ...plan]);
  return { model, editor };
}

function loadRegion() {
  const first = load(core, coreForges);
  const second = load(dam, damForges);
  first.editor.getState().setRegionPeers([second.editor]);
  second.editor.getState().setRegionPeers([first.editor]);
  return [first, second] as const;
}

// The simulation receives the editor's entities unfiltered, as
// `simulationSites` in `ui/simulationConnection.ts` hands them over.
function compiledIds(
  loaded: readonly ReturnType<typeof load>[],
  model: typeof core,
) {
  const simulated = createPlanSimulation(
    loaded.map((plan) => ({
      model: plan.model,
      entities: plan.editor.getState().layout.entities,
    })),
  )
    .regions.flatMap((region) => region.sites)
    .find(({ id }) => id === model.site.id)!;
  return simulated.topology.nodes.map(({ id }) => id).sort();
}

it('allows two bus ports at the core, marks the third and keeps the import repairable', () => {
  const plan = load(core, busPlan);
  const editor = plan.editor.getState();
  expect(editor.getIssues().size).toBe(2);
  expect(editor.getIssues().get('port-3')).toMatchObject({
    kind: 'build-limit',
    scope: 'site',
    limit: 2,
  });
  expect(editor.getIssues().get('dock-3')).toEqual({ kind: 'depot-bus' });
  expect(plan.editor.getState().layout.entities).toEqual([
    ...core.fixedEntities,
    ...busPlan,
  ]);
  expect(compiledIds([plan], core)).toEqual(
    expect.arrayContaining(['dock-1', 'dock-2']),
  );

  editor.selectEntity('port-3');
  expect(editor.execute({ kind: 'delete-selection' })).toBe(true);
  expect([...plan.editor.getState().getIssues().keys()]).toEqual(['dock-3']);
  expect(compiledIds([plan], core)).toEqual(['dock-1', 'dock-2', 'hub-pac']);

  editor.selectEntity('dock-3');
  expect(editor.execute({ kind: 'delete-selection' })).toBe(true);
  expect(plan.editor.getState().getIssues().size).toBe(0);
  expect(compiledIds([plan], core)).toEqual(['dock-1', 'dock-2', 'hub-pac']);
});

it('allows all three bus ports of the same plan at Old Dam', () => {
  const plan = load(dam, busPlan);
  expect(plan.editor.getState().getIssues().size).toBe(0);
  expect(compiledIds([plan], dam)).toEqual([
    'dock-1',
    'dock-2',
    'dock-3',
    'hub-pac',
  ]);
});

// The main base keeps its sixteen forges, so the one at Old Dam is left out.
it('marks the seventeenth forge across connected sites and accepts a repaired copy', () => {
  const region = loadRegion();
  const [first, second] = region;
  expect(second.editor.getState().getIssues().get('forge-17')).toMatchObject({
    kind: 'build-limit',
    scope: 'region',
    limit: 16,
  });
  expect(first.editor.getState().getIssues().size).toBe(0);
  expect(second.editor.getState().getIssues().size).toBe(1);
  expect(compiledIds(region, core)).toEqual(
    [...coreForges.map(({ id }) => id), 'hub-pac'].sort(),
  );

  first.editor.getState().selectEntity('forge-1');
  expect(first.editor.getState().execute({ kind: 'delete-selection' })).toBe(
    true,
  );
  expect(first.editor.getState().getIssues().size).toBe(0);
  expect(second.editor.getState().getIssues().size).toBe(0);
  expect(compiledIds(region, core)).toEqual(
    [...coreForges.slice(1).map(({ id }) => id), 'hub-pac'].sort(),
  );
  expect(compiledIds(region, dam)).toEqual(['forge-17', 'hub-pac']);
});

// A bus port never gets a node, and a node alone proves no throughput. Both
// cases below therefore measure what actually moves in a production window.

// Each dock unloads its own item onto a long belt, so the depot withdrawals
// name the dock that moved them.
const dockItems = ['item_iron_ore', 'item_copper_ore', 'item_originium_ore'];
const beltCells = 30;
const supplyPlan = [
  ...busPlan.map((entity) => {
    const dock = portXs.findIndex((_, i) => entity.id === `dock-${i + 1}`);
    return dock < 0
      ? entity
      : { ...entity, config: { portItems: { 'S:1': dockItems[dock]! } } };
  }),
  ...portXs.flatMap((x, i) =>
    Array.from({ length: beltCells }, (_, cell) => ({
      ...place(`belt-${i + 1}-${cell}`, 'belt_straight_1x1', x + 1, 30 + cell),
      lanes: [{ from: 'N' as const, to: 'S' as const }],
    })),
  ),
];

// Items per minute that each dock takes from the depot, once the belt runs.
function dockRates(model: typeof core) {
  const plan = load(model, supplyPlan);
  const before = stepPlanSimulation(
    createPlanSimulation(
      [{ model, entities: plan.editor.getState().layout.entities }],
      { depot: Object.fromEntries(dockItems.map((item) => [item, 100])) },
    ),
    10_000,
  );
  const after = stepPlanSimulation(before, 30_000);
  return dockItems.map((item) => {
    const taken = (state: typeof after) =>
      state.regions[0]!.depotWithdrawn[item] ?? 0;
    return (taken(after) - taken(before)) * 2;
  });
}

// The same forges with a recipe, prefilled inputs and power. Each holds 50
// carbon, two per two-second cycle: ten cycles in the window below.
const powered = (entity: PlacedEntity): PlacedEntity => ({
  ...entity,
  config: {
    recipeId: 'xiranite_oven_xiranite_powder_1',
    prefillInputsOnStart: true,
  },
});
const poles = (y: number) =>
  [25, 35, 45, 55, 65].map((x) =>
    place(`pole-${x}-${y}`, 'power_diffuser_1', x, y),
  );
const poweredCore = [...coreForges.map(powered), ...poles(23), ...poles(35)];
const poweredDam = [
  ...damForges.map(powered),
  place('pole', 'power_diffuser_1', 35, 33),
];

// Completed cycles of every forge in a 20 second window.
function forgeCycles(
  plans: readonly (readonly [typeof core, readonly PlacedEntity[]])[],
) {
  const state = stepPlanSimulation(
    createPlanSimulation(
      plans.map(([model, plan]) => ({
        model,
        entities: load(model, plan).editor.getState().layout.entities,
      })),
    ),
    20_000,
  );
  return Object.fromEntries(
    state.regions
      .flatMap(({ sites }) => sites)
      .flatMap(({ machines }) => Object.entries(machines))
      .filter(([id]) => id.startsWith('forge-'))
      .map(([id, { completedCycles }]) => [id, completedCycles]),
  );
}

const tenCycles = (forges: readonly PlacedEntity[]) =>
  Object.fromEntries(forges.map(({ id }) => [id, 10]));

it('does not compile the dock behind the third core bus port (#66)', () => {
  expect(dockRates(core)).toEqual([30, 30, 0]);
  expect(compiledIds([load(core, busPlan)], core)).not.toContain('dock-3');
  expect(dockRates(dam)).toEqual([30, 30, 30]);
});

it('does not compile the forge above the regional limit (#66)', () => {
  const main = [core, poweredCore] as const;
  const other = [dam, poweredDam] as const;
  // The order in which the sites are handed over does not change the selection.
  expect(forgeCycles([main, other])).toEqual(tenCycles(coreForges));
  expect(forgeCycles([other, main])).toEqual(tenCycles(coreForges));
  expect(compiledIds(loadRegion(), dam)).not.toContain('forge-17');
  // Without one of the sixteen, the forge at Old Dam takes its place.
  expect(
    forgeCycles([
      [core, poweredCore.filter(({ id }) => id !== 'forge-1')],
      other,
    ]),
  ).toEqual(tenCycles([...coreForges.slice(1), ...damForges]));
});
