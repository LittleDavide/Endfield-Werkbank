import { expect, it } from 'vitest';
import type { PlacedEntity } from '../domain/placement';
import {
  belt,
  feed,
  iron,
  model,
  ore,
  recipeId,
  sink,
  simulateSite,
} from './fixtures';
import { step } from './simulation';

const refinery: PlacedEntity = {
  id: 'refinery',
  typeId: 'furnance_1',
  x: 10,
  y: 10,
  rotation: 0,
  config: { recipeId },
};
const mast: PlacedEntity = {
  id: 'mast',
  typeId: 'power_diffuser_1',
  x: 7,
  y: 10,
  rotation: 0,
};
const line = [
  feed('feed', 11, 8),
  belt(11, 9),
  refinery,
  belt(11, 13),
  sink('sink', 11, 14),
];

it('reports unpowered with no production, while a nearby mast supplies 30 items/min', () => {
  const options = { depot: { [ore]: 1000 } };
  const without = step(
    simulateSite({ entities: line }, model, options),
    90_000,
  );
  expect(without.sites[0]!.machines.refinery).toMatchObject({
    status: 'unpowered',
    completedCycles: 0,
    timeMs: { unpowered: 90_000 },
  });
  expect(without.depot[iron]).toBeUndefined();
  const warm = step(
    simulateSite({ entities: [...line, mast] }, model, options),
    30_000,
  );
  const next = step(warm, 60_000);
  expect(next.depot[iron]! - warm.depot[iron]!).toBe(30);
});

it('blocks the refinery when 100 items fill the depot and preserves the blocked cargo', () => {
  const start = simulateSite({ entities: [...line, mast] }, model, {
    depotCap: { [iron]: 100 },
    depot: { [ore]: 1000 },
  });
  const end = step(start, 400_000);
  expect(end.depot[iron]).toBe(100);
  expect(end.depotDeposited[iron]).toBe(100);
  expect(end.sites[0]!.machines.refinery?.status).toBe('output-blocked');
  expect(end.depotFullMs[iron]).toBeGreaterThan(100_000);
  expect(end.sites[0]!.portItems.sink!['N:0']).toBe(100);
  expect(end.sites[0]!.cargo.some((item) => item?.item === iron)).toBe(true);
  expect(end.depotDiscarded[iron]).toBeUndefined();
});

it('accumulates 25 and 2.5 items per minute exactly across periods and split calls', () => {
  const options = { inflowPerMinute: { [ore]: 25, [iron]: 2.5 } };
  const initial = simulateSite({ entities: [] }, model, options);
  expect(step(initial, 60_000).depot).toEqual({ [ore]: 25, [iron]: 2 });
  expect(step(initial, 120_000).depot).toEqual({ [ore]: 50, [iron]: 5 });
  const whole = step(initial, 3_600_000);
  expect(whole.depot).toEqual({ [ore]: 1500, [iron]: 150 });
  expect(whole.depotDeposited).toEqual(whole.depot);
  expect(step(step(initial, 123_456), 3_476_544)).toEqual(whole);
  expect(initial.depot).toEqual({});
});

it('counts rejected inflow separately and times a full depot at tick boundaries', () => {
  const start = simulateSite({ entities: [] }, model, {
    depotCap: 100,
    depot: { [ore]: 99 },
    inflowPerMinute: { [ore]: 60 },
  });
  const end = step(start, 3000);
  expect(end.depot[ore]).toBe(100);
  expect(end.depotDeposited[ore]).toBe(1);
  expect(end.depotDiscarded[ore]).toBe(2);
  expect(end.depotFullMs[ore]).toBe(2100);
});

it('preserves fuel on the belt in a saved Thermal Bank layout', () => {
  const fuel = 'item_originium_ore';
  const thermal: PlacedEntity = {
    id: 'thermal',
    typeId: 'power_sta_1',
    x: 11,
    y: 10,
    rotation: 0,
    config: { recipeId: 'r_power_gen_originium_ore' },
  };
  const initial = simulateSite(
    {
      entities: [feed('source', 11, 8, fuel), belt(11, 9), thermal],
    },
    model,
    { depot: { [fuel]: 20 } },
  );
  const end = step(initial, 60_000);
  expect(end.depotWithdrawn[fuel]).toBe(1);
  expect(
    end.sites[0]!.cargo.filter((entry) => entry?.item === fuel),
  ).toHaveLength(1);
  expect(end.sites[0]!.machines.thermal).toBeUndefined();
});

it('stops timing full stock when a PAC output makes room in the depot', () => {
  const start = simulateSite(
    { entities: [feed('source', 11, 8), belt(11, 9)] },
    model,
    {
      depotCap: 100,
      depot: { [ore]: 100 },
    },
  );
  const end = step(start, 100);
  expect(end.depot[ore]).toBe(99);
  expect(end.depotFullMs[ore]).toBeUndefined();
  expect(end.depotWithdrawn[ore]).toBe(1);
});
