import pack from '../../../data/packs/wuling.json' with { type: 'json' };
import { fromPackSites } from '../data/fromPack';
import {
  createPlan,
  planSite,
  updatePlanDepot,
  updatePlanSite,
} from '../data/plan';
import type { PlacedEntity } from '../domain/placement';
import type { FactoryRequest } from './calculator';

export const gasFixtures = fromPackSites(pack);
const main = gasFixtures[0]!;
const acridgen = 'item_gas_acid';
const inergen = 'item_gas_inert';

export const pyrroliteRequest: FactoryRequest = {
  regionId: main.region.id,
  lockedSiteIds: [],
  goals: [
    {
      id: 'pyrrolite',
      kind: 'production',
      itemId: 'item_gas_copper_enr2',
      recipeId: 'gas_reactor_gas_copper_enr2_1',
      siteId: main.site.id,
      amount: 30,
      priority: 1,
    },
  ],
};

export function gasPlan(
  field:
    | 'acid'
    | 'inert'
    | 'dry'
    | 'absent'
    | 'absent-dry'
    | 'cramped'
    | 'startup' = 'acid',
  inflow = 6,
) {
  const gas = field === 'inert' ? inergen : acridgen;
  const source = updatePlanDepot(
    createPlan(main, gasFixtures.slice(1)),
    main.region.id,
    {
      cap: 100_000,
      initialStock: field === 'startup' ? { [gas]: 90 } : {},
      inflowPerMinute: {
        item_gas_copper_enr: 60,
        item_gas_xiranite: 30,
        ...(field === 'dry' || field === 'startup' || field === 'absent-dry'
          ? {}
          : { [gas]: inflow }),
      },
    },
  );
  const entities = planSite(source, main).entities;
  if (field === 'absent' || field === 'absent-dry') return source;
  const x = 27;
  const line: PlacedEntity[] = [
    {
      id: 'existing-dispenser',
      typeId: 'vaporizer_1',
      x,
      y: 32,
      rotation: 0,
      config: {
        recipeId:
          field === 'inert'
            ? 'r_gas_diffuser_inert_gas_environment_basic'
            : 'r_gas_diffuser_acid_gas_environment_basic',
      },
    },
    {
      id: 'existing-pipe',
      typeId: 'pipe_straight_1x1',
      x: x - 1,
      y: 33,
      rotation: 0,
      lanes: [{ from: 'W', to: 'E' }],
    },
    {
      id: 'existing-feed',
      typeId: 'udpipe_unloader_1',
      x: x - 4,
      y: 32,
      rotation: 0,
      config: { portItems: { 'E:1': gas } },
    },
    {
      id: 'existing-power',
      typeId: 'power_diffuser_1',
      x: 38,
      y: 30,
      rotation: 0,
    },
  ];
  if (field === 'cramped') {
    // Every 5×5 reactor footprint inside this field crosses a blocker.
    for (const x of [26, 31]) {
      for (const y of [30, 35]) {
        line.push({
          id: `blocker-${x}-${y}`,
          typeId: 'belt_straight_1x1',
          x,
          y,
          rotation: 0,
          lanes: [{ from: 'N', to: 'S' }],
        });
      }
    }
  }
  return updatePlanSite(source, main, [...entities, ...line]);
}
