import { expect, it } from 'vitest';
import { belt, feed, iron, model, ore, recipeId, sink } from './fixtures';
import { createSimulation, step } from './simulation';
import type { PlacedEntity } from '../domain/placement';
import { createReport } from './report';

const stash = {
  id: 'stash',
  typeId: 'storager_1',
  x: 12,
  y: 9,
  rotation: 0 as const,
};
const mast = {
  id: 'mast',
  typeId: 'power_diffuser_1',
  x: 9,
  y: 9,
  rotation: 0 as const,
};
const line = [feed('feed', 13, 7), belt(13, 8)];
const start = (layout: PlacedEntity[] = [stash]) =>
  createSimulation([{ model, entities: [...line, ...layout] }], {
    depot: { [ore]: 1000 },
  });

it('stores items without power up to the catalog capacity and never reports recipe cycles', () => {
  const initial = start([
    { ...stash, config: { recipeId: 'r_warehouse_submit' } },
  ]);
  const end = step(initial, 800_000);
  expect(initial.sites[0]!.stashes.stash).toEqual({});
  expect(end.sites[0]!.stashes.stash).toEqual({ [ore]: 300 });
  expect(end.sites[0]!.portItems.stash?.['N:1']).toBe(300);
  expect(end.sites[0]!.machines.stash).toBeUndefined();
  expect(
    createReport(initial, end).machines.flatMap((row) => row.entityIds),
  ).not.toContain('stash');
  expect(end.depotDeposited).toEqual({});
});

it('can send stored items out on a belt without power and cannot withdraw from the depot', () => {
  const end = step(start([stash, belt(13, 12), sink('sink', 13, 13)]), 60_000);
  const moved = end.sites[0]!.portItems.stash?.['S:1'] ?? 0;
  expect(moved).toBeGreaterThan(0);
  expect(end.sites[0]!.portItems.sink?.['N:0']).toBeGreaterThan(0);
  expect(end.depotWithdrawn[ore]).toBe(end.sites[0]!.portItems.feed?.['S:0']);
});

it('submits only buffered material on the catalog interval and only when powered', () => {
  const submit = {
    ...stash,
    config: { submitToDepot: true, portItems: { 'S:1': ore } },
  };
  const initial = start([submit, mast]);
  const before = step(initial, 9_900);
  expect(before.sites[0]!.stashes.stash?.[ore]).toBeGreaterThan(0);
  expect(before.depotDeposited).toEqual({});
  const after = step(before, 100);
  expect(after.depotDeposited[ore]).toBe(before.sites[0]!.stashes.stash?.[ore]);
  expect(after.sites[0]!.stashes.stash).toEqual({});
  expect(after.sites[0]!.depotStored).toEqual(after.depotDeposited);
  expect(step(initial, 60_000)).toEqual(step(after, 50_000));
  const unpowered = step(start([submit]), 60_000);
  expect(unpowered.sites[0]!.stashes.stash?.[ore]).toBeGreaterThan(0);
  expect(unpowered.depotDeposited).toEqual({});
});

it('retains blocked overflow locally rather than discarding it', () => {
  const submit = { ...stash, config: { submitToDepot: true } };
  const furnace: PlacedEntity = {
    id: 'furnace',
    typeId: 'furnance_1',
    x: 12,
    y: 6,
    rotation: 0,
    config: { recipeId, prefillInputsOnStart: true },
  };
  const initial = createSimulation(
    [{ model, entities: [furnace, submit, mast] }],
    { depot: { [iron]: 1 }, depotCap: { [iron]: 1 } },
  );
  const end = step(initial, 30_000);
  expect(end.sites[0]!.stashes.stash?.[iron]).toBe(15);
  expect(end.depot[iron]).toBe(1);
  expect(end.depotDeposited).toEqual({});
  expect(end.depotDiscarded).toEqual({});
});

it('preserves calculator reserve-only plans and their capacity', () => {
  const reserve = {
    ...stash,
    config: { reserve: { itemId: ore, capacity: 2 } },
  };
  const end = step(start([reserve]), 60_000);
  expect(end.sites[0]!.stashes.stash).toBeUndefined();
  expect(
    end.sites[0]!.topology.nodes.find(({ id }) => id === stash.id),
  ).toMatchObject({ kind: 'tank', reserveItem: ore, storage: 2 });
});
