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

// Proposes powder from the Forge of the Sky at the main base, while the given
// number of forges already stands at Old Dam.
function proposedForges(built: number) {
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
  const source = updatePlanSite(base, dam, [...dam.fixedEntities, ...forges]);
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
