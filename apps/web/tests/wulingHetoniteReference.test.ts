import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import pack from '../../../data/packs/wuling.json';
import { fromPackSites } from '../../../packages/engine/data/fromPack';
import {
  exportPlan,
  importPlan,
  planSite,
} from '../../../packages/engine/data/plan';
import { createEditor } from '../editor/editor';
import {
  createPlanSimulation,
  stepPlanSimulation,
} from '../../../packages/engine/sim/simulation';

it('sustains Jingyu Hetonite parts from raw depot inflow after a native v2 round trip', () => {
  const [main, ...others] = fromPackSites(pack);
  const models = [main, ...others];
  const baseline = importPlan(
    readFileSync(
      new URL(
        '../../../packages/engine/sim/fixtures/wuling-jingyu-hetonite.v2.json',
        import.meta.url,
      ),
      'utf8',
    ),
    main,
    others,
  );
  const plan = importPlan(exportPlan(baseline), main, others);
  expect(plan).toEqual(baseline);

  const depot = plan.regions.find(({ id }) => id === 'wuling')!.depot!;
  expect(depot.initialStock).toEqual({});
  expect(depot.inflowPerMinute).toEqual({
    item_copper_ore: 24,
    item_liquid_water: 24,
    item_liquid_acid: 18,
    item_iron_ore: 3,
  });

  const layouts = models.map((model) => ({
    model,
    entities: planSite(plan, model).entities,
  }));
  const siteId = 'wuling_tianwangping_aid';
  const target = layouts.find(({ model }) => model.site.id === siteId)!;
  for (const { model, entities } of layouts)
    if (model.site.id !== siteId) expect(entities).toEqual(model.fixedEntities);

  const editor = createEditor(target.model).getState;
  editor().replaceLayout(target.entities);
  expect(editor().getIssues().size).toBe(0);
  for (const [id, inputs, outputs] of [
    ['cu-smelt', 2, 2],
    ['cu-grind', 1, 1],
    ['dissolve', 2, 1],
    ['purify', 1, 2],
    ['fe-smelt', 1, 1],
    ['fe-grind', 1, 1],
    ['solidify', 2, 2],
    ['parts', 1, 1],
  ] as const) {
    const entity = target.entities.find((candidate) => candidate.id === id)!;
    const connected = editor()
      .inspectPorts(entity)
      .filter(({ connected }) => connected);
    expect(connected.filter(({ kind }) => kind === 'in')).toHaveLength(inputs);
    expect(connected.filter(({ kind }) => kind === 'out')).toHaveLength(
      outputs,
    );
  }
  expect(
    target.entities.filter(({ typeId }) => typeId === 'belt_straight_1x1'),
  ).toHaveLength(18);
  expect(
    target.entities.filter(({ typeId }) => typeId === 'pipe_straight_1x1'),
  ).toHaveLength(23);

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
  for (let window = 0; window < 3; window++) {
    const previous = sim.regions[0]!.sites.find(({ id }) => id === siteId)!;
    sim = stepPlanSimulation(sim, 600_000);
    const current = sim.regions[0]!.sites.find(({ id }) => id === siteId)!;
    for (const [id, amount] of [
      ['item_copper_enr_cmpt', 6],
      ['item_liquid_sewage', 270],
      ['item_liquid_acid', 60],
    ] as const)
      expect(
        (current.depotStored[id] ?? 0) - (previous.depotStored[id] ?? 0),
      ).toBe(amount);
    expect(
      current.depotWithdrawn.item_liquid_acid! -
        previous.depotWithdrawn.item_liquid_acid!,
    ).toBe(240);
  }
});
