import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import pack from '../../../data/packs/wuling.json';
import { fromPackSites } from '../data/fromPack';
import { exportPlan, importPlan, planSite } from '../data/plan';
import { createPlanSimulation, stepPlanSimulation } from './simulation';

it('produces sustained Wuling Jincao Tea from raw depot inflow after a native v2 round trip', () => {
  const [main, ...others] = fromPackSites(pack);
  const models = [main!, ...others];
  const baseline = importPlan(
    readFileSync(
      new URL('./fixtures/wuling-jincao-tea.v2.json', import.meta.url),
      'utf8',
    ),
    main!,
    others,
  );
  const plan = importPlan(exportPlan(baseline), main!, others);
  expect(plan).toEqual(baseline);
  const depot = plan.regions.find(({ id }) => id === 'wuling')!.depot!;
  expect(depot.initialStock).toEqual({});
  expect(depot.inflowPerMinute).toEqual({
    item_copper_ore: 40,
    item_liquid_water: 50,
    item_plant_grass_1: 5,
  });

  const layouts = models.map((model) => ({
    model,
    entities: planSite(plan, model).entities,
  }));
  const siteId = 'wuling_tianwangping_aid';
  for (const { model, entities } of layouts)
    if (model.site.id !== siteId) expect(entities).toEqual(model.fixedEntities);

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
  let previous = sim.regions[0]!.depot;
  for (let window = 0; window < 3; window++) {
    sim = stepPlanSimulation(sim, 600_000);
    const current = sim.regions[0]!.depot;
    for (const [id, amount] of [
      ['item_bottled_food_5', 20],
      ['item_liquid_sewage', 400],
    ] as const)
      expect((current[id] ?? 0) - (previous[id] ?? 0)).toBe(amount);
    previous = current;
  }
});
