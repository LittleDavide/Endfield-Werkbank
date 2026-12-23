import { isDeepStrictEqual } from 'node:util';
import type { DataPack } from '../pack';

// Hand-checked values of the committed packs. Never derive them from a pack
// under test. Keys read "region kind id property", as the test reports them.
export const reference: Record<string, unknown> = {
  regions: ['tal-iv', 'wuling'],

  'tal-iv items count': 251,
  'tal-iv buildings count': 33,
  'tal-iv recipes count': 231,
  'tal-iv sites count': 4,
  'tal-iv sites ids': [
    'valley4_infra_outpost',
    'valley4_protocol_core',
    'valley4_rebuilt_command',
    'valley4_refugee_shelter',
  ],
  'tal-iv sites valley4_infra_outpost kind': 'sub',
  'tal-iv sites valley4_protocol_core kind': 'main',
  'tal-iv sites valley4_rebuilt_command kind': 'sub',
  'tal-iv sites valley4_refugee_shelter kind': 'sub',
  'tal-iv buildings grinder_1 ports': [
    { side: 'N', index: 0, kind: 'in' },
    { side: 'N', index: 1, kind: 'in' },
    { side: 'N', index: 2, kind: 'in' },
    { side: 'S', index: 0, kind: 'out' },
    { side: 'S', index: 1, kind: 'out' },
    { side: 'S', index: 2, kind: 'out' },
  ],
  'tal-iv recipes r_filling_bottled_food_1_from_glass_bottle_and_moss_powder_2_basic buildingId':
    'filling_pd_mc_1',
  'tal-iv recipes r_filling_bottled_food_1_from_glass_bottle_and_moss_powder_2_basic inputs':
    [
      { itemId: 'item_glass_bottle', quantity: 5 },
      { itemId: 'item_plant_moss_powder_2', quantity: 5 },
    ],
  'tal-iv recipes r_filling_bottled_food_1_from_glass_bottle_and_moss_powder_2_basic outputs':
    [{ itemId: 'item_bottled_food_1', quantity: 1 }],

  'wuling items count': 270,
  'wuling buildings count': 95,
  'wuling recipes count': 476,
  'wuling sites count': 7,
  'wuling sites ids': [
    'stm_hongs_3',
    'wuling_agricultural_land',
    'wuling_heart_repair_station',
    'wuling_old_dam_construction_site',
    'wuling_protocol_core',
    'wuling_tianwangping_aid',
    'wuling_yuanyuan_zhuang',
  ],
  'wuling sites stm_hongs_3 kind': 'sub',
  'wuling sites wuling_agricultural_land kind': 'sub',
  'wuling sites wuling_heart_repair_station kind': 'sub',
  'wuling sites wuling_old_dam_construction_site kind': 'sub',
  'wuling sites wuling_protocol_core kind': 'main',
  'wuling sites wuling_tianwangping_aid kind': 'sub',
  'wuling sites wuling_yuanyuan_zhuang kind': 'sub',
  'wuling buildings soil_bbflower_1 siteIds': [
    'wuling_agricultural_land',
    'wuling_yuanyuan_zhuang',
  ],
  'wuling buildings transmuter_1_gastrans ports': [
    {
      side: 'N',
      index: 2,
      kind: 'in',
      medium: 'pipe',
      activation: { itemId: 'item_liquid_xiranite', perMinute: 6 },
    },
    {
      side: 'E',
      index: 1,
      kind: 'out',
      medium: 'pipe',
      fluidDomain: 'gas',
    },
    {
      side: 'E',
      index: 3,
      kind: 'out',
      medium: 'pipe',
      fluidDomain: 'gas',
    },
    {
      side: 'W',
      index: 1,
      kind: 'in',
      medium: 'pipe',
      fluidDomain: 'liquid',
    },
    {
      side: 'W',
      index: 3,
      kind: 'in',
      medium: 'pipe',
      fluidDomain: 'liquid',
    },
  ],
  'wuling recipes gas_reactor_gas_copper_enr2_1 buildingId': 'gas_reactor_1',
  'wuling recipes gas_reactor_gas_copper_enr2_1 inputs': [
    { itemId: 'item_gas_copper_enr', quantity: 2 },
    { itemId: 'item_gas_xiranite', quantity: 1 },
  ],
  'wuling recipes gas_reactor_gas_copper_enr2_1 outputs': [
    { itemId: 'item_gas_copper_enr2', quantity: 1 },
  ],
};

/** One value per path. Lists of entries are keyed by ID, other lists stay whole. */
export function flatten(value: unknown, path: string): [string, unknown][] {
  if (Array.isArray(value) && value[0]?.id)
    return [
      // A repeated ID collapses into one key below, so the list is compared too.
      [`${path} ids`, value.map(({ id }) => id)],
      ...value.flatMap((entry) => flatten(entry, `${path} ${entry.id}`)),
    ];
  if (value && typeof value === 'object' && !Array.isArray(value))
    return Object.entries(value).flatMap(([key, entry]) =>
      flatten(entry, `${path} ${key}`),
    );
  return [[path, value]];
}

/** Names region, entry and property, so that a deviation shows all three. */
export function properties(packs: DataPack[]) {
  return Object.fromEntries<unknown>([
    ['regions', packs.map(({ region }) => region.id)],
    ...packs.flatMap((pack) =>
      (['sites', 'buildings', 'items', 'recipes'] as const).flatMap(
        (kind): [string, unknown][] => {
          const key = `${pack.region.id} ${kind}`;
          return [
            [`${key} count`, pack[kind].length],
            ...flatten(pack[kind], key),
          ];
        },
      ),
    ),
  ]);
}

export function differences(
  expected: Record<string, unknown>,
  actual: Record<string, unknown>,
  keys = Object.keys({ ...expected, ...actual }),
) {
  return keys.filter((key) => !isDeepStrictEqual(expected[key], actual[key]));
}

export const againstReference = (packs: DataPack[]) =>
  differences(reference, properties(packs), Object.keys(reference));
