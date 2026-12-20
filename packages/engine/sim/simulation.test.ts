import { expect, it } from 'vitest';
import type { PlacedEntity } from '../domain/placement';
import {
  belt,
  benchmarkSimulation,
  catalog,
  feed,
  iron,
  model,
  ore,
  recipeId,
  simulateSite,
  sink,
} from './fixtures';
import { step } from './simulation';
import { createReport } from './report';

const column = (x: number, start: number, end: number) =>
  Array.from({ length: end - start + 1 }, (_, i) => belt(x, start + i));
function mast(x: number, y: number): PlacedEntity {
  return {
    id: `mast-${x}-${y}`,
    typeId: 'power_diffuser_1',
    x,
    y,
    rotation: 0,
  };
}

function refinery(id: string, centerX: number, y = 10): PlacedEntity {
  return {
    id,
    typeId: 'furnance_1',
    x: centerX - 1,
    y,
    rotation: 0,
    config: { recipeId },
  };
}
const line = [
  feed('feed', 10, 7),
  ...column(10, 8, 9),
  refinery('refinery', 10),
  ...column(10, 13, 15),
  sink('sink', 10, 16),
  mast(6, 10),
];

it('uses the actual PAC output and input geometry and respects the two-second transit per belt field', () => {
  const pac = {
    ...catalog.fixedEntities[0]!,
    config: { portItems: { 'E:1': ore } },
  };
  const entities = [
    pac,
    belt(14, 6, 'W', 'S'),
    ...column(14, 7, 13),
    belt(14, 14, 'N', 'W'),
    belt(13, 14, 'E', 'W'),
    belt(12, 14, 'E', 'N'),
  ];
  const start = simulateSite({ entities }, catalog, {
    depot: { [ore]: 1 },
  });
  const depart = step(start, 22_000);
  expect(depart.depot[ore]).toBeUndefined();
  expect(depart.sites[0]!.portItems[pac.id]!['E:1']).toBe(1);
  expect(depart.sites[0]!.portItems[pac.id]!['S:1']).toBe(0);
  const arrived = step(depart, 100);
  expect(arrived.depotDeposited[ore]).toBe(1);
  expect(arrived.sites[0]!.portItems[pac.id]!['S:1']).toBe(1);
});

it('delivers 30/min from a refinery after warmup and preserves the initial state', () => {
  const start = simulateSite({ entities: line }, model, {
    depot: { [ore]: 300 },
  });
  const warm = step(start, 30_000);
  const next = step(warm, 60_000);
  expect(next.depot[iron]! - warm.depot[iron]!).toBe(30);
  expect(
    next.sites[0]!.machines.refinery!.completedCycles -
      warm.sites[0]!.machines.refinery!.completedCycles,
  ).toBe(30);
  expect(
    next.sites[0]!.portItems.feed!['S:0']! -
      warm.sites[0]!.portItems.feed!['S:0']!,
  ).toBe(30);
  expect(next.depotWithdrawn[ore]).toBe(300 - next.depot[ore]!);
  expect(next.depotDeposited[iron]).toBe(next.depot[iron]);
  expect(start.depot).toEqual({ [ore]: 300 });
  expect(start.elapsedMs).toBe(0);
  expect(
    Object.values(next.sites[0]!.machines.refinery!.timeMs).reduce(
      (a, b) => a + b,
      0,
    ),
  ).toBe(90_000);
});

it('measures gross materials separately and reports an idle recipe at 0%', () => {
  const initial = simulateSite(
    { entities: [...line, refinery('idle', 22), mast(23, 8)] },
    model,
    { depot: { [ore]: 300 } },
  );
  const warm = step(initial, 30_000);
  const end = step(warm, 60_000);
  const report = createReport(warm, end);
  expect(report.materials).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        itemId: ore,
        madePerMinute: 0,
        usedPerMinute: 30,
      }),
      expect.objectContaining({
        itemId: iron,
        madePerMinute: 30,
        usedPerMinute: 0,
      }),
    ]),
  );
  expect(
    report.machines.find(({ entityIds }) => entityIds.includes('idle')),
  ).toMatchObject({ count: 2, cyclesPerMinute: 15, utilizationPercent: 50 });
  expect(
    report.machineUsage.find(({ entityIds }) => entityIds.includes('idle')),
  ).toMatchObject({ count: 1, utilizationPercent: 0 });
  expect(report.bottlenecks['no-input']).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: 'idle', minutes: 1 }),
    ]),
  );
  expect(initial.sites[0]!.machines.refinery!.consumed).toEqual({});
});
it('two refineries saturate one shared belt at 30/min through a fair converger', () => {
  const entities = [
    feed('feed-a', 10, 7),
    feed('feed-b', 16, 7),
    ...column(10, 8, 9),
    ...column(16, 8, 9),
    refinery('a', 10),
    refinery('b', 16),
    mast(12, 10),
    ...column(10, 13, 15),
    ...column(16, 13, 15),
    belt(10, 16, 'N', 'E'),
    belt(11, 16, 'W', 'E'),
    belt(12, 16, 'W', 'E'),
    belt(16, 16, 'N', 'W'),
    belt(15, 16, 'E', 'W'),
    belt(14, 16, 'E', 'W'),
    { id: 'join', typeId: 'log_converger', x: 13, y: 16, rotation: 0 as const },
    ...column(13, 17, 19),
    sink('sink', 13, 20),
  ];
  const warm = step(
    simulateSite({ entities }, model, { depot: { [ore]: 600 } }),
    70_000,
  );
  const next = step(warm, 60_000);
  expect(next.depot[iron]! - warm.depot[iron]!).toBe(30);
  expect(
    next.sites[0]!.portItems.join!['W:0']! -
      warm.sites[0]!.portItems.join!['W:0']!,
  ).toBe(15);
  expect(
    next.sites[0]!.portItems.join!['E:0']! -
      warm.sites[0]!.portItems.join!['E:0']!,
  ).toBe(15);
});

it('serves connected production outputs in round-robin order', () => {
  const entities = [
    ...line,
    ...column(9, 13, 15),
    sink('left', 9, 16),
    ...column(11, 13, 15),
    sink('right', 11, 16),
  ];
  const warm = step(
    simulateSite({ entities }, model, { depot: { [ore]: 300 } }),
    30_000,
  );
  const next = step(warm, 60_000);
  for (const port of ['S:0', 'S:1', 'S:2']) {
    expect(
      next.sites[0]!.portItems.refinery![port]! -
        warm.sites[0]!.portItems.refinery![port]!,
    ).toBe(10);
  }
});

it('splits 30/min evenly across three available outputs', () => {
  const entities: PlacedEntity[] = [
    feed('feed', 10, 7),
    ...column(10, 8, 9),
    { id: 'split', typeId: 'log_splitter', x: 10, y: 10, rotation: 0 },
    belt(9, 10, 'E', 'W'),
    belt(11, 10, 'W', 'E'),
    belt(10, 11),
    sink('w', 8, 10),
    sink('e', 12, 10),
    sink('s', 10, 12),
  ];
  const warm = step(
    simulateSite({ entities }, model, { depot: { [ore]: 300 } }),
    20_000,
  );
  const next = step(warm, 60_000);
  for (const key of ['E:0', 'S:0', 'W:0']) {
    expect(
      next.sites[0]!.portItems.split![key]! -
        warm.sites[0]!.portItems.split![key]!,
    ).toBe(10);
  }
});

it('keeps cargo on two independent bridge lanes', () => {
  const entities: PlacedEntity[] = [
    feed('n', 10, 8),
    feed('w', 8, 10, iron, 270),
    belt(10, 9),
    belt(9, 10, 'W', 'E'),
    {
      ...belt(10, 10),
      typeId: 'log_connector',
      lanes: [
        { from: 'N', to: 'S' },
        { from: 'W', to: 'E' },
      ],
    },
    sink('s', 10, 11),
    sink('e', 11, 10),
  ];
  const next = step(
    simulateSite({ entities }, model, {
      depot: { [ore]: 100, [iron]: 100 },
    }),
    12_000,
  );
  expect(next.depotDeposited[ore]).toBe(4);
  expect(next.depotDeposited[iron]).toBe(4);
  expect(next.sites[0]!.portItems.s!['N:0']).toBe(4);
  expect(next.sites[0]!.portItems.e!['W:0']).toBe(4);
});

it('runs the actual two-input 10-second packaging recipe at six cycles/min when supplied', () => {
  const packaging = catalog.buildings.find(
    ({ id }) => id === 'tools_asm_mc_1',
  )!;
  const recipe = packaging.recipes!.find(
    ({ id }) =>
      id ===
      'r_packaging_activity_xiranite_enr_tool_from_activity_xiranite_enr_cmpt_and_copper_enr_basic',
  )!;
  const [first, second] = recipe.inputs;
  const product = recipe.outputs[0]!.itemId;
  const entities: PlacedEntity[] = [
    feed('feed-a', 10, 7, first!.itemId),
    feed('feed-b', 11, 7, second!.itemId),
    mast(6, 10),
    ...column(10, 8, 9),
    ...column(11, 8, 9),
    {
      id: 'pack',
      typeId: packaging.id,
      x: 10,
      y: 10,
      rotation: 0,
      config: { recipeId: recipe.id },
    },
    ...column(10, 14, 15),
    sink('sink', 10, 16),
  ];
  expect(recipe.duration).toBe(10);
  const warm = step(
    simulateSite({ entities }, model, {
      depot: { [first!.itemId]: 300, [second!.itemId]: 300 },
    }),
    30_000,
  );
  const next = step(warm, 60_000);
  expect(next.depot[product]! - warm.depot[product]!).toBe(6);
  const short = step(
    simulateSite({ entities }, model, {
      depot: { [first!.itemId]: 300, [second!.itemId]: 2 },
    }),
    100_000,
  );
  expect(short.depot[product]).toBe(2);
  expect(short.sites[0]!.machines.pack!.status).toBe('no-input');
});

it('reports no-recipe and reserves room before starting the next production batch', () => {
  const base = [
    ...line.slice(0, 4),
    { ...refinery('idle', 20), config: undefined },
    mast(14, 10),
  ];
  const state = step(
    simulateSite({ entities: base }, model, { depot: { [ore]: 1000 } }),
    250_000,
  );
  expect(state.sites[0]!.machines.idle!.status).toBe('no-recipe');
  expect(state.sites[0]!.machines.refinery!.status).toBe('output-blocked');
  expect(state.sites[0]!.machines.refinery!.completedCycles).toBe(
    catalog.buildings.find(({ id }) => id === 'furnance_1')!.buffers!.output,
  );
  expect(
    state.sites[0]!.machines.refinery!.timeMs['output-blocked'],
  ).toBeGreaterThan(0);
});

it('is deterministic over one hour, under reordering and split calls with fractional ticks', () => {
  const init = (entities: readonly PlacedEntity[]) =>
    simulateSite({ entities }, model, { depot: { [ore]: 3000 } });
  const one = step(init(line), 3_600_000);
  const two = step(step(init(line.toReversed()), 123_455), 3_476_545);
  expect(two).toEqual(one);
});

it('simulates one hour for 2000 active entities in under ten seconds', () => {
  const result = benchmarkSimulation();
  expect(result.entities).toBe(2000);
  expect(result.ticks).toBe(36_000);
  expect(result.delivered).toBeGreaterThan(40_000);
  expect(result.elapsedMs).toBeLessThan(10_000);
}, 12_000);
