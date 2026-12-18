import { expect, it } from 'vitest';
import overrides from '../../../data/overrides/wuling.json';
import pack from '../../../data/packs/wuling.json';
import { applyOverrides } from './pack-import';
import { packSchema } from '../../../packages/engine/data/pack';
import { fromPack } from '../../../packages/engine/data/fromPack';
import { portContact } from '../../../packages/engine/domain/belts';
import type { Rotation } from '../../../packages/engine/domain/geometry';
import type { PlacedEntity } from '../../../packages/engine/domain/placement';
import { portKey, type Port } from '../../../packages/engine/domain/ports';
import { createReport } from '../../../packages/engine/sim/report';
import {
  createSimulation,
  step,
} from '../../../packages/engine/sim/simulation';

const model = fromPack(pack);
const liquid = 'item_liquid_xiranite';
const gas = 'item_gas_xiranite';
const water = 'item_liquid_water';
const sides = ['N', 'E', 'S', 'W'] as const;
const facing = { N: 270, E: 0, S: 90, W: 180 } as const;
const feeder = model.buildings.find(({ id }) => id === 'udpipe_unloader_1')!;
const outlet = feeder.ports.find(({ kind }) => kind === 'out')!;

it('imports activation metadata from the actual Wuling consumption channels', () => {
  const original = packSchema.parse(pack);
  const regenerated = applyOverrides(
    {
      ...original,
      buildings: original.buildings.map((building) => ({
        ...building,
        ports: building.ports.map((port) => ({
          ...port,
          activation: undefined,
        })),
      })),
    },
    { buildings: overrides.buildings },
  );
  const activators = regenerated.buildings.flatMap(({ id, ports }) =>
    ports.flatMap((port) =>
      port.activation ? [[id, portKey(port), port.activation]] : [],
    ),
  );
  expect(activators).toEqual([
    ['transmuter_1_gastrans', 'N:2', { itemId: liquid, perMinute: 6 }],
    ['transmuter_1_liquidtrans', 'N:2', { itemId: liquid, perMinute: 6 }],
    ['transmuter_2_gastrans', 'N:2', { itemId: gas, perMinute: 6 }],
    ['transmuter_2_solidtrans', 'N:2', { itemId: gas, perMinute: 6 }],
  ]);
});

function pipeFeed(
  machine: PlacedEntity,
  port: Port,
  item: string,
  id: string,
): PlacedEntity[] {
  const building = model.buildings.find(({ id }) => id === machine.typeId)!;
  const { adjacent, side } = portContact(machine, building, port);
  const inward = sides[(sides.indexOf(side) + 2) % 4]!;
  const rotation = facing[inward];
  const offset = portContact({ x: 0, y: 0, rotation }, feeder, outlet).adjacent;
  return [
    {
      id: `pipe-${id}`,
      typeId: 'pipe_straight_1x1',
      ...adjacent,
      rotation: 0,
      lanes: [{ from: side, to: inward }],
    },
    {
      id: `depot-${id}`,
      typeId: feeder.id,
      x: adjacent.x - offset.x,
      y: adjacent.y - offset.y,
      rotation,
      config: { portItems: { [portKey(outlet)]: item } },
    },
  ];
}

const cases = [
  [
    'transmuter_1_gastrans',
    'liquid_transmuter_1_gas_gas_xiranite_1',
    liquid,
    0,
  ],
  [
    'transmuter_1_liquidtrans',
    'liquid_transmuter_1_liquid_liquid_xiranite_1',
    liquid,
    90,
  ],
  ['transmuter_2_gastrans', 'liquid_transmuter_2_gas_gas_xiranite_1', gas, 0],
  [
    'transmuter_2_solidtrans',
    'liquid_transmuter_2_solid_xiranite_powder_1',
    gas,
    90,
  ],
] as const;

it.each(cases)(
  '%s uses only the designated activation inlet',
  (typeId, recipeId, fuel, rotation: Rotation) => {
    const building = model.buildings.find(({ id }) => id === typeId)!;
    const activation = building.ports.find((port) => port.activation)!;
    const recipe = building.recipes!.find(({ id }) => id === recipeId)!;
    const [material] = recipe.inputs;
    const inputPort = building.ports.find(
      (port) => port.kind === 'in' && port.medium && !port.activation,
    );
    const machine: PlacedEntity = {
      id: 'unit',
      typeId,
      x: 30,
      y: 30,
      rotation,
      config: { recipeId, prefillInputsOnStart: !inputPort },
    };
    const mast = {
      id: 'mast',
      typeId: 'power_diffuser_1',
      x: 36,
      y: 36,
      rotation: 0,
    } as const;
    const ordinary = inputPort
      ? pipeFeed(machine, inputPort, material!.itemId, 'recipe')
      : [];
    const run = (supplied?: string) =>
      createSimulation(
        [
          {
            model,
            entities: [
              machine,
              mast,
              ...ordinary,
              ...(supplied
                ? pipeFeed(machine, activation, supplied, 'activation')
                : []),
            ],
          },
        ],
        { depot: { [material!.itemId]: 120, [fuel]: 120, [water]: 120 } },
      );
    const inactive = step(run(), 60_000);
    expect(inactive.sites[0]!.machines.unit).toMatchObject({
      completedCycles: 0,
      status: 'no-fluid',
    });
    expect(inactive.sites[0]!.portItems.unit?.['N:2']).toBe(0);
    const wrong = step(run(water), 60_000);
    expect(wrong.sites[0]!.machines.unit?.completedCycles).toBe(0);
    expect(wrong.sites[0]!.portItems.unit?.['N:2']).toBe(0);

    const initial = step(run(fuel), 10_000);
    const active = step(initial, 60_000);
    const activeSite = active.sites[0]!;
    expect(activeSite.machines.unit?.completedCycles).toBeGreaterThan(20);
    expect(
      activeSite.portItems.unit!['N:2']! -
        initial.sites[0]!.portItems.unit!['N:2']!,
    ).toBe(6);
    const cycles =
      activeSite.machines.unit!.completedCycles -
      initial.sites[0]!.machines.unit!.completedCycles;
    const report = createReport(initial, active);
    const recipeFuel =
      recipe.inputs.find(({ itemId }) => itemId === fuel)?.quantity ?? 0;
    expect(
      report.fluids.find(({ itemId }) => itemId === fuel)?.usedPerMinute,
    ).toBe(6 + cycles * recipeFuel);
    expect(
      building.recipes?.some(({ tags }) =>
        tags?.includes('ConsumptionChannelRecipe'),
      ),
    ).toBe(false);
  },
);
