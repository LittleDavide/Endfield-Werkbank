import { expect, it } from 'vitest';
import data from '../../../data/packs/wuling.json';
import { fromPackSites } from '../data/fromPack';
import { createPlan, updatePlanDepot } from '../data/plan';
import { calculateFactory } from './calculator';

it.each([true, false])(
  'finds both Tianwangping lines with tea first = %s',
  (teaFirst) => {
    const [main, ...otherSites] = fromPackSites(data);
    const fixtures = [main, ...otherSites];
    const siteId = 'wuling_tianwangping_aid';
    const source = updatePlanDepot(
      createPlan(main, otherSites),
      main.region.id,
      {
        initialStock: {},
        inflowPerMinute: {
          item_copper_cmpt: 20,
          item_copper_bottle_filled_liquid_plant_grass_1: 10,
          item_copper_enr: 15,
        },
        cap: 100_000,
      },
    );
    const result = calculateFactory(source, fixtures, {
      regionId: main.region.id,
      lockedSiteIds: [],
      goals: [
        {
          id: 'tea',
          kind: 'production',
          itemId: 'item_bottled_food_5',
          siteId,
          amount: 1,
          priority: teaFirst ? 1 : 2,
        },
        {
          id: 'hetonite',
          kind: 'production',
          itemId: 'item_copper_enr_cmpt',
          siteId,
          amount: 1.5,
          priority: teaFirst ? 2 : 1,
        },
      ],
    });
    expect(result.goals).toHaveLength(2);
    expect(result.goals).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'tea',
          actual: 2,
          withoutStartStock: 2,
          status: 'met',
        }),
        expect.objectContaining({
          id: 'hetonite',
          actual: 3,
          withoutStartStock: 3,
          status: 'met',
        }),
      ]),
    );

    const site = result.sites.find(({ id }) => id === siteId)!;
    expect(site.issues).toEqual({});
    const tea = site.paths.find(
      ({ itemId, kind }) => itemId === 'item_bottled_food_5' && kind === 'out',
    )!;
    const teaInputs = site.paths.filter(
      ({ machineId, kind }) => machineId === tea.machineId && kind === 'in',
    );
    expect(teaInputs).toHaveLength(2);
    expect(teaInputs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ itemId: 'item_copper_cmpt', perMinute: 20 }),
        expect.objectContaining({
          itemId: 'item_copper_bottle_filled_liquid_plant_grass_1',
          perMinute: 10,
        }),
      ]),
    );
    expect(tea.actualPerMinute).toBe(2);
  },
);
