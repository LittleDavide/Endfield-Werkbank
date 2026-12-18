import { expect, it } from 'vitest';
import pack from '../../../data/packs/wuling.json';
import { fromPackSites } from '../data/fromPack';
import type { PlacedEntity } from '../domain/placement';
import { createSimulation, step } from './simulation';

const [model] = fromPackSites(pack);
const acridgen = 'item_gas_acid';
const inergen = 'item_gas_inert';
const pyrrolite = 'item_gas_copper_enr2';
const reactor: PlacedEntity = {
  id: 'reactor',
  typeId: 'gas_reactor_1',
  x: 30,
  y: 30,
  rotation: 0,
  config: {
    recipeId: 'gas_reactor_gas_copper_enr2_1',
    prefillInputsOnStart: true,
  },
};
const mast: PlacedEntity = {
  id: 'mast',
  typeId: 'power_diffuser_1',
  x: 38,
  y: 30,
  rotation: 0,
};

function line(x: number, gas = acridgen): PlacedEntity[] {
  return [
    {
      id: 'disperser',
      typeId: 'vaporizer_1',
      x,
      y: 32,
      rotation: 0,
      config: {
        recipeId:
          gas === acridgen
            ? 'r_gas_diffuser_acid_gas_environment_basic'
            : 'r_gas_diffuser_inert_gas_environment_basic',
      },
    },
    {
      id: 'pipe',
      typeId: 'pipe_straight_1x1',
      x: x - 1,
      y: 33,
      rotation: 0,
      lanes: [{ from: 'W', to: 'E' }],
    },
    {
      id: 'feed',
      typeId: 'udpipe_unloader_1',
      x: x - 4,
      y: 32,
      rotation: 0,
      config: { portItems: { 'E:1': gas } },
    },
  ];
}

function simulate(entities: PlacedEntity[], depot: Record<string, number>) {
  return createSimulation(
    [{ model: model!, entities: [reactor, mast, ...entities] }],
    { depot },
  );
}

it('requires the matching live gas field across the entire reactor', () => {
  for (const [entities, depot] of [
    [[], {}],
    [line(27), {}],
    [line(27, inergen), { [inergen]: 10 }],
    [line(26), { [acridgen]: 10 }],
  ] as const) {
    const state = step(simulate([...entities], depot), 30_000);
    expect(state.sites[0]!.machines.reactor!.completedCycles).toBe(0);
    expect(state.sites[0]!.machines.reactor!.status).toBe('no-fluid');
  }
  const state = step(simulate(line(27), { [acridgen]: 10 }), 30_000);
  expect(state.sites[0]!.machines.reactor!.produced[pyrrolite]).toBeGreaterThan(
    0,
  );
});

it('stops starting new batches when the disperser runs out of gas', () => {
  const active = step(simulate(line(27), { [acridgen]: 1 }), 15_000);
  const before = active.sites[0]!.machines.reactor!.completedCycles;
  expect(before).toBeGreaterThan(0);
  const empty = step(active, 20_000);
  expect(empty.sites[0]!.machines.reactor!.completedCycles).toBe(before);
  expect(empty.sites[0]!.machines.reactor!.status).toBe('no-fluid');
});

it('loads exactly the verified Wuling recipes with their required gas type', () => {
  const configured = Object.fromEntries(
    model!.buildings.flatMap((building) =>
      (building.recipes ?? [])
        .filter((recipe) => recipe.environmentItemId)
        .map((recipe) => [recipe.id, recipe.environmentItemId]),
    ),
  );
  expect(configured).toEqual({
    gas_reactor_gas_copper_enr2_1: acridgen,
    gas_reactor_activity_copper_poly_gas_1: inergen,
    liquid_purifier_gas_copper_enr_2: inergen,
    liquid_purifier_gas_xiranite_enr_2: inergen,
    xiranite_oven_xiranite_powder_2: inergen,
  });
});
