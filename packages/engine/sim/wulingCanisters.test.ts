import { expect, it } from 'vitest';
import pack from '../../../data/packs/wuling.json';
import { fromPackSites } from '../data/fromPack';
import {
  createPlan,
  exportPlan,
  importPlan,
  planSite,
  updatePlanDepot,
} from '../data/plan';
import { calculateFactory } from './calculator';
import { createPlanSimulation, stepPlanSimulation } from './simulation';

const models = fromPackSites(pack, { eventTags: [] });
const main = models[0]!;
const others = models.slice(1);
const empty = 'item_copper_jar';

it.each([
  'copper_bright_clear',
  'copper_bright_turbid',
  'copper_enr_heng',
  'xiranite_enr_heng',
])(
  'fills and separates %s canisters at 30/min after a JSON round trip',
  (suffix) => {
    const gas = 'item_gas_' + suffix;
    const filled = 'item_gasjar_copper_gas_' + suffix;
    for (const filling of [true, false]) {
      const itemId = filling ? filled : gas;
      const inflowPerMinute = filling
        ? { [empty]: 30, [gas]: 30 }
        : { [filled]: 30 };
      const plan = updatePlanDepot(createPlan(main, others), main.region.id, {
        cap: 10000,
        initialStock: {},
        inflowPerMinute,
      });
      const result = calculateFactory(plan, models, {
        regionId: main.region.id,
        lockedSiteIds: others.map((m) => m.site.id),
        goals: [
          {
            id: 'canister',
            kind: 'production',
            itemId,
            siteId: main.site.id,
            amount: 30,
            priority: 1,
          },
        ],
      });
      expect(result.goals[0], itemId).toMatchObject({
        status: 'met',
        actual: 30,
        withoutStartStock: 30,
      });
      const restored = importPlan(exportPlan(result.plan), main, others);
      expect(restored).toEqual(result.plan);
      const entities = planSite(restored, main).entities;
      expect(
        entities.some(
          (e) =>
            e.typeId === (filling ? 'filling_pd_mc_1_liquid' : 'dismantler_1'),
        ),
      ).toBe(true);
      const sim = createPlanSimulation([{ model: main, entities }], {
        regions: {
          wuling: {
            depot: {},
            inflowPerMinute,
            depotCap: 10000,
            withoutInitialInputs: true,
          },
        },
      });
      const warm = stepPlanSimulation(sim, 300_000);
      const before = warm.regions[0]!.depot;
      const after = stepPlanSimulation(warm, 60_000).regions[0]!.depot;
      for (const id of filling ? [filled] : [gas, empty])
        expect((after[id] ?? 0) - (before[id] ?? 0), id).toBe(30);
    }
  },
  15000,
);
