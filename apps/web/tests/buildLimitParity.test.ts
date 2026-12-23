import { expect, it } from 'vitest';
import wuling from '../../../data/packs/wuling.json';
import { fromPackSites } from '../../../packages/engine/data/fromPack';
import type { PlacedEntity } from '../../../packages/engine/domain/placement';
import { createPlanSimulation } from '../../../packages/engine/sim/simulation';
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

// Which other forge gets marked is an open product question and not asserted.
it('marks the seventeenth forge across connected sites and accepts a repaired copy', () => {
  const region = loadRegion();
  const [first, second] = region;
  expect(second.editor.getState().getIssues().get('forge-17')).toMatchObject({
    kind: 'build-limit',
    scope: 'region',
    limit: 16,
  });
  expect(compiledIds(region, core)).toEqual(
    expect.arrayContaining(coreForges.slice(0, 15).map(({ id }) => id)),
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

// Known gap from #66: the simulation compiles what the editor rejects because of
// a build limit. The inputs are built outside the expected failures, so a broken
// setup fails the whole file. Turn each `it.fails` into `it` with its fix.
const compiledBusPlan = compiledIds([load(core, busPlan)], core);
const compiledRegion = compiledIds(loadRegion(), dam);

it.fails(
  'does not compile the dock behind the third core bus port (#66)',
  () => {
    expect(compiledBusPlan).not.toContain('dock-3');
  },
);

it.fails('does not compile the forge above the regional limit (#66)', () => {
  expect(compiledRegion).not.toContain('forge-17');
});
