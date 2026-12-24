import { expect, it } from 'vitest';
import data from '../../../data/packs/wuling.json';
import { fromPackSites } from '../data/fromPack';
import {
  createPlan,
  planSite,
  updatePlanDepot,
  updatePlanSite,
} from '../data/plan';
import { calculateFactory } from './calculator';

const [main, ...otherSites] = fromPackSites(data);
const dam = otherSites.find(
  ({ site }) => site.id === 'wuling_old_dam_construction_site',
)!;
const forge = 'xiranite_oven_1';

const farm = otherSites.find(
  ({ site }) => site.id === 'wuling_agricultural_land',
)!;

// Proposes powder from the Forge of the Sky at the main base, while the given
// number of forges already stands at Old Dam, and maybe one on the farm area,
// where it can never work.
function proposedForges(built: number, onFarm = false) {
  const base = updatePlanDepot(createPlan(main, otherSites), main.region.id, {
    initialStock: {},
    inflowPerMinute: { item_carbon_enr: 120, item_liquid_water: 120 },
    cap: 100_000,
  });
  const forges = Array.from({ length: built }, (_, i) => ({
    id: `forge-${i + 1}`,
    typeId: forge,
    x: 25 + (i % 8) * 5,
    y: 25 + Math.floor(i / 8) * 5,
    rotation: 0 as const,
  }));
  const atDam = updatePlanSite(base, dam, [...dam.fixedEntities, ...forges]);
  const source = updatePlanSite(
    atDam,
    farm,
    onFarm
      ? [{ id: 'illegal', typeId: forge, x: 35, y: 35, rotation: 0 as const }]
      : [],
  );
  const result = calculateFactory(source, [main, ...otherSites], {
    regionId: main.region.id,
    lockedSiteIds: [],
    goals: [
      {
        id: 'powder',
        kind: 'production',
        itemId: 'item_xiranite_powder',
        recipeId: 'xiranite_oven_xiranite_powder_1',
        siteId: main.site.id,
        amount: 30,
        priority: 1,
      },
    ],
  });
  return {
    added: planSite(result.plan, main).entities.filter(
      ({ typeId }) => typeId === forge,
    ).length,
    reasons: result.goals[0]!.reasons.join(' '),
  };
}

it('proposes the sixteenth Forge of the Sky but no seventeenth', () => {
  expect(proposedForges(15).added).toBe(1);
  const full = proposedForges(16);
  expect(full.added).toBe(0);
  expect(full.reasons).toContain('Baulimit von 16');
}, 30_000);

it('does not count a forge on the farm area against a new one', () => {
  expect(proposedForges(15, true)).toEqual(proposedForges(15));
  expect(proposedForges(15, true).added).toBe(1);
}, 30_000);

// Proposes Ferrium at a main base whose third bus port, and the unloader on it,
// are over the limit. `first` puts that unloader ahead of everything else.
function addedBesideExcludedDock(first: boolean) {
  const base = updatePlanDepot(createPlan(main, otherSites), main.region.id, {
    initialStock: {},
    inflowPerMinute: { item_iron_ore: 30 },
    cap: 100_000,
  });
  const ports = [
    [25, 25],
    [35, 25],
    [70, 65],
  ].map(([x, y], i) => ({
    id: `port-${i + 1}`,
    typeId: 'log_hongs_bus_source',
    x: x!,
    y: y!,
    rotation: 0 as const,
  }));
  const dock = {
    id: 'excluded-dock',
    typeId: 'unloader_1',
    x: 70,
    y: 69,
    rotation: 0 as const,
    config: { portItems: { 'S:1': 'item_iron_ore' } },
  };
  const built = [...main.fixedEntities, ...ports];
  const source = updatePlanSite(
    base,
    main,
    first ? [dock, ...built] : [...built, dock],
  );
  const result = calculateFactory(source, [main, ...otherSites], {
    regionId: main.region.id,
    lockedSiteIds: otherSites.map(({ site }) => site.id),
    goals: [
      {
        id: 'ferrium',
        kind: 'production',
        itemId: 'item_iron_nugget',
        siteId: main.site.id,
        amount: 30,
        priority: 1,
      },
    ],
  });
  return {
    status: result.goals[0]!.status,
    added:
      planSite(result.plan, main).entities.length -
      planSite(source, main).entities.length,
  };
}

it('does not build around a depot dock that the limits exclude', () => {
  const last = addedBesideExcludedDock(false);
  expect(addedBesideExcludedDock(true)).toEqual(last);
  expect(last.status).toBe('met');
}, 60_000);
